/**
 * Print / PDF support. `preparePrint()` switches the editor to Print Layout at 100%, hides formatting
 * marks and the app chrome, injects @page rules per section (named pages, margin 0 — the page sheets
 * already contain the margins), waits for pagination to settle and returns a restore function.
 * Used by the IO agent before window.print() / webContents.printToPDF({ preferCSSPageSize: true }).
 */
import { useEditorView } from './viewState'
import { whenPaginated } from './pagination'
import { whenEquationsReady } from './render'

const PT = (n: number) => `${Math.round(n * 1000) / 1000}pt`

/**
 * Columns are drawn by shifting text up from one long flow, and Chromium would break that hidden flow at page
 * edges, opening gaps and adding pages. Size containment makes the document one box that is cut exactly where
 * the page sheets end. The height is whole pages: continuous sections add up to a hair more, which would print
 * as an empty page. Call it last, when nothing changes the layout any more. Needs one paper size throughout.
 */
export function lockPrintLayout(): void {
  const style = document.getElementById('q-print-pages'), editor = document.querySelector<HTMLElement>('.q-canvas .q-editor')
  if (!style || !editor?.querySelector('section.q-sec-columns, section.q-sec-continuous') || (style.textContent ?? '').includes('@page q-size-1 ')) return
  const root = document.documentElement
  root.style.setProperty('--q-gap', '0px') // as in print
  const page = Number(editor.querySelector<HTMLElement>('section.q-section')!.dataset.pageHeight) || 1056
  const height = Math.max(1, Math.round(editor.getBoundingClientRect().height / page)) * page
  root.style.removeProperty('--q-gap')
  style.textContent += `\n@media print { html.q-printing .q-canvas .q-editor { contain: size; height: ${height}px !important; overflow: clip; } }`
}

export async function preparePrint(): Promise<() => void> {
  const vs = useEditorView.getState()
  const saved = { mode: vs.mode, zoom: vs.zoom, showMarks: vs.showMarks }
  if (vs.headerFooter) vs.set({ headerFooter: null })
  vs.set({ mode: 'print', zoom: 1, showMarks: false })
  await new Promise(r => requestAnimationFrame(() => r(null)))
  await whenEquationsReady()
  await whenPaginated(4000)
  await whenPaginated(1500)

  const html = document.documentElement
  const root = document.querySelector<HTMLElement>('.q-canvas')
  const marked: HTMLElement[] = []
  const hidden: HTMLElement[] = []
  if (root) {
    // Hide everything that is not on the path from <body> to the editor canvas.
    for (let el: HTMLElement | null = root; el && el !== document.body; el = el.parentElement as HTMLElement | null) {
      el.classList.add('q-print-path'); marked.push(el)
      const parent: HTMLElement | null = el.parentElement
      if (!parent) break
      for (const sib of Array.from(parent.children) as HTMLElement[]) if (sib !== el && !sib.classList.contains('q-print-path') && sib.tagName !== 'STYLE' && sib.tagName !== 'SCRIPT') { sib.classList.add('q-print-hide'); hidden.push(sib) }
    }
  }
  // Named pages per paper size. Chromium starts a new page wherever the name changes, so sections of the
  // same size must share one, or a continuous section break would print as a next-page break.
  const style = document.createElement('style')
  style.id = 'q-print-pages'
  const rules: string[] = []
  const sections = Array.from(document.querySelectorAll<HTMLElement>('.q-canvas section.q-section'))
  const sizes = new Map<string, number>()
  sections.forEach((sec, i) => {
    const w = parseFloat(sec.style.width) || 816
    const h = Number(sec.dataset.pageHeight) || 1056
    const key = `${w}x${h}`
    if (!sizes.has(key)) { sizes.set(key, sizes.size); rules.push(`@page q-size-${sizes.get(key)} { size: ${PT(w * 0.75)} ${PT(h * 0.75)}; margin: 0; }`) }
    rules.push(`html.q-printing .q-canvas section.q-section[data-index="${i}"] { page: q-size-${sizes.get(key)}; }`)
    // Fractions of a pixel add up over many pages and would print as a blank sheet after the section: end it
    // just before its last sheet does. Not with columns, whose content is drawn away from its place in the flow.
    const gap = parseFloat(getComputedStyle(sec).getPropertyValue('--q-gap')) || 24, total = sec.offsetHeight
    const pages = Math.round(total / (h + gap)), sheets = pages * (h + gap), off = Math.min(Math.abs(sheets - total), Math.abs(sheets - gap - total)) // the last section has no gap below
    if (pages > 0 && off < 1 + pages * 0.1 && !sec.querySelector('[data-shift]')) rules.push(`@media print { html.q-printing .q-canvas section.q-section[data-index="${i}"] { height: ${pages * h - 1}px !important; min-height: 0 !important; overflow: clip; } }`)
    if (i === 0) rules.unshift(`@page { size: ${PT(w * 0.75)} ${PT(h * 0.75)}; margin: 0; }`)
  })
  style.textContent = rules.join('\n')
  document.head.appendChild(style)
  html.classList.add('q-printing')

  let restored = false
  return () => {
    if (restored) return
    restored = true
    html.classList.remove('q-printing')
    style.remove()
    for (const el of marked) el.classList.remove('q-print-path')
    for (const el of hidden) el.classList.remove('q-print-hide')
    useEditorView.getState().set(saved)
  }
}
