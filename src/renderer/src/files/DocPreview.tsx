/** A read-only picture of a document: version history and template thumbnails. Drawn in small steps so the window stays usable. */
import { useEffect, useRef, type JSX } from 'react'
import type { Node as PMNode } from 'prosemirror-model'
import { docAttrs } from '@core/model/document'
import type { BlockJSON, SectionAttrs } from '@core/model/schema'
import { layoutStaticTabs, renderBlocks, type StaticContext } from '@renderer/editor/staticRender'

const PX = 4 / 3, STEP = 60
/** `width`: on-screen width in pixels. `firstPage`: only what fits on the first page, for thumbnails. */
export function DocPreview({ doc, width, firstPage = false }: { doc: PMNode; width: number; firstPage?: boolean }): JSX.Element {
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = host.current; if (!el) return
    let stopped = false
    el.textContent = ''
    const attrs = docAttrs(doc), numbers = new Map<string, number>(), notes: { n: number; content: BlockJSON[] }[] = []
    doc.descendants(n => { if (n.type.name === 'footnote') { const n1 = notes.length + 1; numbers.set(n.attrs.id, n1); notes.push({ n: n1, content: n.attrs.content }) } })
    const ctx: StaticContext = { doc, sheet: attrs.styles, defaultTab: attrs.settings.defaultTabStop, noteNumber: id => numbers.get(id) }
    const first = doc.firstChild!.attrs as SectionAttrs, scale = width / (first.pageWidth * PX)
    const page = document.createElement('div')
    page.className = 'q-editor q-preview-page'
    Object.assign(page.style, { width: `${first.pageWidth}pt`, transform: `scale(${scale})`, transformOrigin: '0 0', ...(attrs.settings.pageColor ? { background: attrs.settings.pageColor } : {}) })
    el.append(page)
    const fit = () => { el.style.height = firstPage ? `${first.pageHeight * PX * scale}px` : `${page.offsetHeight * scale}px` }
    const block = (parent: HTMLElement, blocks: PMNode[] | BlockJSON[]) => { const d = document.createElement('div'); parent.append(d); renderBlocks(d, blocks, ctx); layoutStaticTabs(d, attrs.settings.defaultTabStop, scale); while (d.firstChild) parent.insertBefore(d.firstChild, d); d.remove() }
    void (async () => {
      for (let i = 0; i < doc.childCount; i++) {
        const section = doc.child(i), a = section.attrs as SectionAttrs, box = document.createElement('div')
        box.style.padding = `${a.margins.top}pt ${a.margins.right}pt ${i === doc.childCount - 1 ? a.margins.bottom : 12}pt ${a.margins.left}pt`
        if (i) box.className = 'q-preview-break'
        page.append(box)
        const nodes: PMNode[] = []; section.forEach(n => { nodes.push(n) })
        // Lists must be numbered as a whole, so a section is drawn at once unless it is long.
        if (nodes.length <= STEP * 4) block(box, firstPage ? nodes.slice(0, STEP) : nodes)
        else for (let at = 0; at < (firstPage ? STEP : nodes.length); at += STEP) { block(box, nodes.slice(at, at + STEP)); fit(); await new Promise(r => setTimeout(r, 0)); if (stopped) return }
        fit()
        if (firstPage && page.offsetHeight > first.pageHeight * PX) return
      }
      if (notes.length && !firstPage) {
        const box = document.createElement('div'); box.className = 'q-preview-notes'; box.style.margin = `0 ${first.margins.right}pt ${first.margins.bottom}pt ${first.margins.left}pt`; page.append(box)
        for (const note of notes) { const row = document.createElement('div'), sup = document.createElement('sup'); sup.textContent = `${note.n} `; row.append(sup); box.append(row); block(row, note.content) }
      }
      fit()
    })().catch(e => { console.warn('Preview:', e) })
    return () => { stopped = true }
  }, [doc, width, firstPage])
  return <div ref={host} className={`q-preview ${firstPage ? 'first' : ''}`} style={{ width }} inert aria-hidden="true" />
}
