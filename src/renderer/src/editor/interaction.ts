/**
 * Mouse/clipboard behaviour of the main editor: Ctrl/Cmd+click links (http/https via the shell, #bookmark
 * jumps), image paste/drop as data URLs, plain-text paste with tabs, double-click header/footer zones.
 */
import { Plugin, NodeSelection, TextSelection } from 'prosemirror-state'
import type { EditorView } from 'prosemirror-view'
import { Fragment, Slice, type ResolvedPos } from 'prosemirror-model'
import { schema } from '@core/model/schema'
import { textWithTabs, newId } from '@core/model/document'
import { insertImage } from '@core/commands'

export const MAX_IMAGE_BYTES = 20 * 1024 * 1024

/** Handlers set by Editor.tsx (header/footer zone double-click). */
export const interactionHooks: { onZoneDoubleClick: ((view: EditorView, e: MouseEvent) => boolean) | null } = { onZoneDoubleClick: null }

function linkAt($pos: ResolvedPos): string | null {
  const marks = [...$pos.marks(), ...($pos.nodeAfter?.marks ?? [])]
  const link = marks.find(m => m.type.name === 'link')
  return link ? String(link.attrs.href) : null
}

export function followLink(view: EditorView, href: string): boolean {
  if (/^https?:\/\//i.test(href)) {
    const api = (window as unknown as { api?: { claude?: { openLink?(u: string): Promise<void> } } }).api
    void api?.claude?.openLink?.(href)?.catch?.(() => undefined)
    return true
  }
  if (href.startsWith('#')) {
    const name = decodeURIComponent(href.slice(1))
    let target: number | null = null
    view.state.doc.descendants((n, pos) => {
      if (target !== null) return false
      if (n.type.name === 'bookmark' && n.attrs.name === name) { target = pos; return false }
      if (n.type.name === 'paragraph' && n.attrs.id === name) { target = pos + 1; return false }
      return true
    })
    if (target === null) return false
    view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(target))).scrollIntoView())
    view.focus()
    return true
  }
  return false
}

async function readImage(file: File): Promise<{ src: string; width: number; height: number } | null> {
  if (!file.type.startsWith('image/') || file.size > MAX_IMAGE_BYTES) return null
  const src = await new Promise<string>((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.onerror = () => reject(r.error); r.readAsDataURL(file) })
  const size = await new Promise<{ width: number; height: number }>(resolve => {
    const img = new Image()
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight })
    img.onerror = () => resolve({ width: 0, height: 0 })
    img.src = src
  })
  return { src, width: size.width * 0.75, height: size.height * 0.75 }
}

async function insertFiles(view: EditorView, files: File[], pos?: number): Promise<void> {
  for (const f of files) {
    const img = await readImage(f)
    if (!img || view.isDestroyed) continue
    if (pos !== undefined) {
      const $p = view.state.doc.resolve(Math.min(pos, view.state.doc.content.size))
      view.dispatch(view.state.tr.setSelection(TextSelection.near($p)))
    }
    try { insertImage({ src: img.src, width: img.width || undefined, height: img.height || undefined, alt: f.name })(view.state, view.dispatch) } catch (err) { console.warn('Image insert failed', err) }
  }
}

export function interactionPlugin(): Plugin {
  return new Plugin({
    props: {
      handleClick(view, pos, event) {
        if (!(event.ctrlKey || event.metaKey)) return false
        const href = linkAt(view.state.doc.resolve(pos))
        return href ? followLink(view, href) : false
      },
      handleDoubleClick(view, _pos, event) {
        return interactionHooks.onZoneDoubleClick?.(view, event) ?? false
      },
      handlePaste(view, event) {
        const files = Array.from(event.clipboardData?.files ?? []).filter(f => f.type.startsWith('image/'))
        const html = event.clipboardData?.getData('text/html')
        if (files.length && !html) { event.preventDefault(); void insertFiles(view, files); return true }
        return false
      },
      handleDrop(view, event) {
        const files = Array.from(event.dataTransfer?.files ?? []).filter(f => f.type.startsWith('image/'))
        if (!files.length) return false
        event.preventDefault()
        const at = view.posAtCoords({ left: event.clientX, top: event.clientY })
        void insertFiles(view, files, at?.pos)
        return true
      },
      clipboardTextParser(text, $context) {
        const lines = text.replace(/\r\n?/g, '\n').split('\n')
        const marks = $context.marks()
        const inline = (line: string) => textWithTabs(line).map(n => n.isText ? n.mark(marks) : n)
        if (lines.length === 1) return new Slice(Fragment.from(inline(lines[0])), 0, 0)
        const attrs = $context.parent.type.name === 'paragraph' ? { ...$context.parent.attrs, id: null } : {}
        return new Slice(Fragment.from(lines.map(l => schema.nodes.paragraph.create({ ...attrs, id: newId('p') }, inline(l)))), 1, 1)
      },
      transformPastedHTML(html) {
        // Drop Word's conditional comments / XML islands which confuse parsing.
        return html.replace(/<!--\[if[\s\S]*?<!\[endif\]-->/gi, '').replace(/<xml>[\s\S]*?<\/xml>/gi, '').replace(/<o:p>\s*<\/o:p>/gi, '')
      }
    }
  })
}

export { NodeSelection }
