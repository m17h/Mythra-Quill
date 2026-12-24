/** Drawing of generated lists (table of contents, figures, index, bibliography), live and static. */
import type { Node as PMNode } from 'prosemirror-model'
import type { StyleSheet } from '@core/model/styles'
import type { ListEntry } from '@core/refs/indexEntries'
import type { Run } from '@core/refs/text'
import type { ListKind } from '@core/refs/listCodes'
import { lineStyleId, listStyleDef } from '@core/refs/listStyles'
import { effectiveParagraph, paragraphRender } from './layout/props'

const EMPTY: Record<ListKind, string> = {
  toc: 'No table of contents entries found. Apply heading styles, then update the table.',
  figures: 'No table of figures entries found. Insert captions, then update the table.',
  index: 'No index entries found. Mark entries, then update the index.',
  bibliography: 'There are no sources in this document yet. Insert a citation, then update the bibliography.'
}
const el = (tag: string, className: string, text?: string): HTMLElement => { const e = document.createElement(tag); e.className = className; if (text !== undefined) e.textContent = text; return e }

/** Text pieces with their italics and bold; `tab` turns a leading "1.1<tab>" into a fixed-width number. */
function appendRuns(host: HTMLElement, runs: readonly Run[], numberWidth: string): void {
  let first = true
  for (const run of runs) {
    let text = run.text
    const tab = first ? text.indexOf('\t') : -1
    if (tab >= 0) { const n = el('span', 'q-list-num', text.slice(0, tab)); n.style.minWidth = numberWidth; host.appendChild(n); text = text.slice(tab + 1) }
    first = false
    if (!text) continue
    if (!run.bold && !run.italic) { host.appendChild(document.createTextNode(text)); continue }
    const s = document.createElement('span')
    s.textContent = text
    if (run.bold) s.style.fontWeight = 'bold'
    if (run.italic) s.style.fontStyle = 'italic'
    host.appendChild(s)
  }
}

export interface ListRenderOptions { pages?: Record<string, string | number>; linkTitle?: string; onLink?: (e: MouseEvent, target: string) => void }

export function renderGeneratedList(dom: HTMLElement, node: PMNode, sheet: StyleSheet, opts: ListRenderOptions = {}): void {
  const a = node.attrs
  const kind = (['figures', 'index', 'bibliography'].includes(a.kind) ? a.kind : 'toc') as ListKind
  dom.textContent = ''
  dom.dataset.kind = kind
  if (a.title) {
    const styleId = sheet.styles.some(s => s.id === 'TOCHeading') ? 'TOCHeading' : 'Heading1'
    const t = el('p', 'q-toc-title', a.title)
    t.setAttribute('style', paragraphRender(effectiveParagraph(sheet, { styleId }), styleId).style)
    t.dataset.keep = '1'
    dom.appendChild(t)
  }
  const entries = (a.entries ?? []) as ListEntry[]
  if (!entries.length) dom.appendChild(el('p', 'q-toc-empty', EMPTY[kind]))
  const styles = new Map<string, { css: string; hanging: number }>()
  const styleOf = (id: string) => {
    let s = styles.get(id)
    if (!s) {
      // A list from an older document may use a style the document does not have yet.
      const known = sheet.styles.some(x => x.id === id), styleId = known ? id : 'Normal'
      const eff = effectiveParagraph(sheet, { styleId, ...(known ? {} : listStyleDef(id)?.para ?? {}) })
      styles.set(id, (s = { css: paragraphRender(eff, styleId).style, hanging: Math.max(0, -(eff.para.indentFirstLine ?? 0)) }))
    }
    return s
  }
  for (const e of entries) {
    const style = styleOf(lineStyleId(kind, e))
    const p = el('p', 'q-toc-entry')
    p.setAttribute('style', style.css)
    if (e.heading) p.dataset.keep = '1'
    const runs: Run[] = e.runs?.length ? e.runs : [{ text: e.text }]
    const split = kind === 'index' ? runs.findIndex(r => r.text === '\t') : -1
    const live = (kind === 'toc' || kind === 'figures') && e.target ? opts.pages?.[e.target] : undefined
    const page: Run[] | null = kind === 'index' ? (split >= 0 ? runs.slice(split + 1) : e.pages ? [{ text: e.pages }] : null)
      : kind !== 'bibliography' && a.showPageNumbers !== false ? [{ text: String(live ?? e.page ?? '') }] : null
    const numberWidth = style.hanging ? `${style.hanging}pt` : '1.8em'
    if (page) {
      p.classList.add('q-toc-row')
      const text = el('span', 'q-toc-text'); appendRuns(text, split >= 0 ? runs.slice(0, split) : runs, numberWidth)
      const number = el('span', 'q-toc-page'); appendRuns(number, page, '0')
      p.append(text, el('span', `q-toc-leader q-leader-${a.leader ?? 'dot'}`), number)
    } else appendRuns(p, runs, numberWidth)
    if (e.target && kind !== 'bibliography') {
      const target = e.target
      p.dataset.target = target
      if (a.hyperlinks !== false) {
        if (opts.linkTitle) p.title = opts.linkTitle
        if (opts.onLink) p.addEventListener('mousedown', ev => opts.onLink!(ev, target))
      }
    }
    dom.appendChild(p)
  }
}
