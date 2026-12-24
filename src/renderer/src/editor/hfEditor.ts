/**
 * Header/footer editing session: a nested EditorView laid over a page's header/footer area.
 * Commit writes the blocks into the section that owns the content (Link to Previous: the section the
 * effective header comes from; otherwise the page's own section) as ONE undoable transaction.
 */
import type { EditorView } from 'prosemirror-view'
import { docAttrs } from '@core/model/document'
import type { BlockJSON, SectionAttrs } from '@core/model/schema'
import { createNestedEditor, type NestedEditor } from './nestedEditor'
import { resolveHeaderFooter } from './layout/pure'
import { paginationKey, setHeaderFooterPreview } from './pagination'
import { onLayout } from './events'
import type { HeaderFooterTarget } from './viewState'

export interface HFSession { target: HeaderFooterTarget; end(commit?: boolean): void; reposition(): void }

export function startHeaderFooterSession(view: EditorView, target: HeaderFooterTarget, onEnded: () => void): HFSession | null {
  const doc = view.state.doc
  const sections: { attrs: SectionAttrs; pos: number }[] = []
  doc.forEach((n, pos) => { if (n.type.name === 'section') sections.push({ attrs: n.attrs as SectionAttrs, pos }) })
  const si = sections.findIndex(s => s.attrs.id === target.sectionId)
  if (si < 0) return null
  const pages = paginationKey.getState(view.state)?.pages ?? []
  const pageIndex = target.page ?? pages.find(p => p.section === si && !p.blank)?.index ?? 0
  const kindKey = target.kind === 'header' ? 'headers' : 'footers'
  const resolved = resolveHeaderFooter(sections.map(s => s.attrs), si, kindKey, target.variant)
  const ownerIndex = resolved.source >= 0 ? resolved.source : si
  const canvas = view.dom.parentElement
  if (!canvas) return null

  const overlay = document.createElement('div')
  overlay.className = `q-hf-overlay q-hf-overlay-${target.kind}`
  const tag = document.createElement('div')
  tag.className = 'q-hf-tag'
  const variantName = target.variant === 'first' ? 'First Page ' : target.variant === 'even' ? 'Even Page ' : docAttrs(doc).settings.evenAndOddHeaders ? 'Odd Page ' : ''
  tag.textContent = `${variantName}${target.kind === 'header' ? 'Header' : 'Footer'}${sections.length > 1 ? ` -Section ${si + 1}-` : ''}${resolved.source >= 0 && resolved.source !== si ? '  (Same as Previous)' : ''}`
  const mount = document.createElement('div')
  overlay.append(tag, mount)
  canvas.appendChild(overlay)
  const hideStyle = document.createElement('style')
  hideStyle.textContent = `.q-zone[data-page="${pageIndex}"] .q-hf-${target.kind} { visibility: hidden; }`
  document.head.appendChild(hideStyle)
  canvas.classList.add('q-hf-editing')

  let nested: NestedEditor | null = null
  let ended = false
  const session: HFSession = {
    target: { ...target, page: pageIndex },
    reposition() {
      const zone = view.dom.querySelector<HTMLElement>(`.q-zone[data-page="${pageIndex}"][data-kind="${target.kind}"]`)
      const box = zone?.querySelector<HTMLElement>(`.q-hf-${target.kind}`)
      if (!zone || !box) return
      const cr = canvas.getBoundingClientRect()
      const probe = canvas.querySelector<HTMLElement>('.q-probe')
      const s = probe ? probe.getBoundingClientRect().width / 100 || 1 : 1
      const br = box.getBoundingClientRect(), zr = zone.getBoundingClientRect(), page = zone.closest('section')?.getBoundingClientRect() ?? zr
      // From the page's edge: a new page-break widget is only moved to the page's edge after this runs.
      overlay.style.left = `${(page.left - cr.left) / s + (parseFloat(box.style.left) || 0)}px`
      overlay.style.width = `${br.width / s}px`
      if (target.kind === 'header') { overlay.style.top = `${(br.top - cr.top) / s}px`; overlay.style.bottom = '' }
      else { overlay.style.top = `${(Math.min(br.top, zr.bottom - 40 * s) - cr.top) / s}px` }
    },
    end(commit = true) {
      if (ended) return
      ended = true
      offLayout(); window.removeEventListener('resize', session.reposition)
      cancelAnimationFrame(previewRaf)
      if (commit && nested?.changed() && !view.isDestroyed) {
        const owner = sections[ownerIndex]
        const cur = view.state.doc.nodeAt(owner.pos)
        if (cur && cur.type.name === 'section' && cur.attrs.id === owner.attrs.id) {
          const blocks: BlockJSON[] = nested.blocks()
          const set = { ...(cur.attrs[kindKey] ?? {}), [target.variant]: blocks }
          view.dispatch(view.state.tr.setNodeAttribute(owner.pos, kindKey, set).scrollIntoView())
        }
      }
      setHeaderFooterPreview(null)
      nested?.destroy()
      overlay.remove(); hideStyle.remove()
      canvas.classList.remove('q-hf-editing')
      onEnded()
      if (!view.isDestroyed) view.focus()
    }
  }
  // Other pages sharing this header/footer update live while typing (committed once at the end).
  let previewRaf = 0
  const preview = () => {
    cancelAnimationFrame(previewRaf)
    previewRaf = requestAnimationFrame(() => { if (!ended && nested) setHeaderFooterPreview({ owner: ownerIndex, kind: kindKey, variant: target.variant, blocks: nested.blocks() }) })
  }
  nested = createNestedEditor(mount, resolved.blocks, doc, { defaultStyle: target.kind === 'header' ? 'Header' : 'Footer', onEscape: () => session.end(true), onChange: preview, className: 'q-hf-nested' })
  const offLayout = onLayout(() => session.reposition())
  window.addEventListener('resize', session.reposition)
  session.reposition()
  requestAnimationFrame(() => { session.reposition(); if (!ended) overlay.scrollIntoView({ block: 'nearest' }) })
  nested.view.focus()
  return session
}

/** Header/footer zone under a client point: { page, kind, sectionId } or null. */
export function zoneAt(view: EditorView, x: number, y: number): { page: number; kind: 'header' | 'footer'; sectionId: string } | null {
  for (const z of Array.from(view.dom.querySelectorAll<HTMLElement>('.q-zone'))) {
    const r = z.getBoundingClientRect()
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return { page: Number(z.dataset.page), kind: z.dataset.kind === 'footer' ? 'footer' : 'header', sectionId: z.dataset.section ?? '' }
  }
  return null
}
