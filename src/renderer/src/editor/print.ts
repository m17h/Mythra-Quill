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
  // Named pages per section so each section prints on its own paper size.
  const style = document.createElement('style')
  style.id = 'q-print-pages'
  const rules: string[] = []
  const sections = Array.from(document.querySelectorAll<HTMLElement>('.q-canvas section.q-section'))
  sections.forEach((sec, i) => {
    const w = parseFloat(sec.style.width) || 816
    const h = Number(sec.dataset.pageHeight) || 1056
    rules.push(`@page q-sec-${i} { size: ${PT(w * 0.75)} ${PT(h * 0.75)}; margin: 0; }`, `html.q-printing .q-canvas section.q-section[data-index="${i}"] { page: q-sec-${i}; }`)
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
