/**
 * A still picture of one page, cloned from the laid-out document (page thumbnails, Multiple Pages). Only the
 * blocks on that page are copied, so drawing a page costs the same in a 4-page and a 400-page document.
 */
import type { EditorView } from 'prosemirror-view'
import { paginationKey } from '@renderer/editor/pagination'

export interface PageBox { index: number; width: number; height: number; /** Printed page number. */ number: number }

export function pageBoxes(view: EditorView): PageBox[] {
  const st = paginationKey.getState(view.state)
  return st?.pages.map((p, index) => { const g = st.geometry[p.section]; return { index, width: g?.width ?? 816, height: g?.height ?? 1056, number: p.number } }) ?? []
}

/** The section's child element that holds `pos`. */
function blockElement(view: EditorView, section: HTMLElement, pos: number): HTMLElement | null {
  let dom: Node | null
  try { const at = view.domAtPos(pos); dom = at.node === section ? section.childNodes[at.offset] ?? section.lastChild : at.node } catch { return null }
  while (dom && dom.parentNode !== section) dom = dom.parentNode
  return dom instanceof HTMLElement ? dom : null
}

/** Rows of a long table on this page only; a table with vertically merged cells is copied whole. */
function cloneBlock(el: HTMLElement, top: number, bottom: number): { node: HTMLElement; skipped: number } {
  const table = el.matches('table') ? el as HTMLTableElement : el.querySelector<HTMLTableElement>(':scope > table')
  if (!table || table.rows.length < 60 || table.querySelector('td[rowspan]:not([rowspan="1"])')) return { node: el.cloneNode(true) as HTMLElement, skipped: 0 }
  const rows = [...table.rows], first = rows.findIndex(r => r.getBoundingClientRect().bottom > top), start = Math.max(0, first)
  let end = start
  while (end < rows.length && rows[end].getBoundingClientRect().top < bottom) end++
  const outer = el.cloneNode(false) as HTMLElement, copy = outer === el || el === table ? outer : table.cloneNode(false) as HTMLElement
  for (const c of table.querySelectorAll(':scope > colgroup')) copy.append(c.cloneNode(true))
  const body = document.createElement('tbody')
  for (const r of rows.slice(start, end)) body.append(r.cloneNode(true))
  copy.append(body)
  if (copy !== outer) outer.append(copy)
  return { node: outer, skipped: rows[start].getBoundingClientRect().top - el.getBoundingClientRect().top }
}

/** Builds page `index` at `scale` (1 = 100%), or null when it is not laid out yet. */
export function clonePage(view: EditorView, index: number, scale: number): HTMLElement | null {
  const st = paginationKey.getState(view.state), page = st?.pages[index]
  if (!st || !page) return null
  const geometry = st.geometry[page.section]
  const section = view.dom.querySelectorAll<HTMLElement>(':scope > section.q-section')[page.section]
  if (!geometry || !section) return null
  const box = section.getBoundingClientRect(), z = box.width / geometry.width || 1
  const pageTop = page.vTop - page.topZone, top = box.top + pageTop * z, bottom = top + geometry.height * z

  const frame = document.createElement('div')
  frame.className = 'page-clone'
  frame.style.cssText = `width:${geometry.width * scale}px;height:${geometry.height * scale}px`
  const canvas = document.createElement('div')
  canvas.className = `${view.dom.parentElement?.className ?? ''} q-canvas mode-print page-clone-canvas`
  canvas.style.cssText = `zoom:${scale};width:${geometry.width}px;height:${geometry.height}px`
  const editor = document.createElement('div')
  editor.className = 'q-editor'
  editor.style.cssText = view.dom.style.cssText
  const copy = section.cloneNode(false) as HTMLElement
  copy.removeAttribute('id'); copy.style.position = 'relative'; copy.style.top = `${-pageTop}px`; copy.style.margin = '0'

  if (!page.blank) {
    let first = blockElement(view, section, Math.min(page.startPos + 1, view.state.doc.content.size)) ?? section.firstElementChild as HTMLElement | null
    // The page's header is drawn by the break before its first block.
    while (first?.previousElementSibling && (first.previousElementSibling.getBoundingClientRect().bottom > top + 1 || first.previousElementSibling.classList.contains('q-pbw'))) {
      const prev = first.previousElementSibling as HTMLElement
      if (prev.getBoundingClientRect().bottom <= top - 200) break
      first = prev
    }
    for (const overlay of section.querySelectorAll<HTMLElement>(':scope > .q-overlay')) copy.append(overlay.cloneNode(true))
    let placed = false
    for (let el = first; el; el = el.nextElementSibling as HTMLElement | null) {
      if (el.classList.contains('q-overlay')) continue
      const r = el.getBoundingClientRect()
      if (r.top >= bottom && r.height > 0) break
      const { node, skipped } = cloneBlock(el, top, bottom)
      if (!placed) {
        // Everything above this page collapses into one spacer of the same height.
        const spacer = document.createElement('div'), padding = parseFloat(getComputedStyle(section).paddingTop) || 0
        spacer.style.height = `${Math.max(0, (r.top + skipped - box.top) / z - padding)}px`
        copy.append(spacer); placed = true
      }
      copy.append(node)
    }
  }
  for (const el of copy.querySelectorAll('[id]')) el.removeAttribute('id')
  for (const el of copy.querySelectorAll('[contenteditable]')) el.removeAttribute('contenteditable')
  for (const el of copy.querySelectorAll('.ProseMirror-selectednode, .selectedCell, .q-search, .q-search-active')) el.classList.remove('ProseMirror-selectednode', 'selectedCell', 'q-search', 'q-search-active')
  editor.append(copy); canvas.append(editor); frame.append(canvas)
  frame.inert = true
  return frame
}
