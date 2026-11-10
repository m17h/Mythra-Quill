/**
 * DOM for page-break widgets. Each widget occupies the vertical space between two pages' content:
 *   [footnotes of page N][bottom zone + footer N][grey gap][blank pages…][top zone + header N+1][repeated table header]
 * The inner layer is aligned to the page's left edge by `alignWidgets` (pagination.ts) after mount.
 */
import type { BlockJSON } from '@core/model/schema'
import type { Watermark } from '@core/model/schema'
import { layoutStaticTabs, renderBlocks, type StaticContext } from './staticRender'
import type { PageGeometry, PlannedBreak, PlannedPage } from './layout/plan'
import { noteLabel } from './layout/pure'

export interface WidgetNote { id: string; number: number; kind: 'footnote' | 'endnote'; content: BlockJSON[] }
export interface WidgetPage {
  page: PlannedPage
  geom: PageGeometry
  header: BlockJSON[] | null
  footer: BlockJSON[] | null
  headerSource: number
  footerSource: number
  sectionId: string
  notes: WidgetNote[]
  ctx: StaticContext
}
export interface WidgetSpec {
  brk: PlannedBreak
  before: WidgetPage | null
  after: WidgetPage | null
  blanks: WidgetPage[]
  gap: number
  pageColor: string | null
  watermark: Watermark | null
  endnotes: WidgetNote[] | null
  /** Number of table columns for row widgets. */
  columns: number
  showMarks: boolean
  sectionLabel: string | null
}

const px = (n: number) => `${Math.round(n * 1000) / 1000}px`

function el(tag: string, cls: string, style: Partial<CSSStyleDeclaration> = {}): HTMLElement {
  const e = document.createElement(tag)
  e.className = cls
  Object.assign(e.style, style)
  return e
}

function hfBlock(kind: 'header' | 'footer', wp: WidgetPage): HTMLElement {
  const g = wp.geom
  const blocks = kind === 'header' ? wp.header : wp.footer
  const box = el('div', `q-hf q-hf-${kind}`, { position: 'absolute', left: px(g.marginLeft), width: px(g.width - g.marginLeft - g.marginRight), ...(kind === 'header' ? { top: px(g.headerDist) } : { bottom: px(g.footerDist) }) })
  box.dataset.page = String(wp.page.index)
  if (blocks && blocks.length) { renderBlocks(box, blocks, wp.ctx); box.dataset.tabsPending = String(wp.ctx.defaultTab) }
  return box
}

export function watermarkEl(w: Watermark, g: PageGeometry): HTMLElement {
  const m = el('div', 'q-watermark', { position: 'absolute', left: '0', width: px(g.width), top: px(g.height / 2), height: '0' })
  const t = el('span', '', { color: w.color || '#c0c0c0', opacity: String(w.opacity ?? 0.5), fontFamily: w.font || 'Calibri, sans-serif', transform: `translate(-50%, -50%) rotate(${w.layout === 'horizontal' ? 0 : -45}deg)`, fontSize: px(Math.min(g.width, g.height) / Math.max(4, (w.text || '').length * 0.62) * (w.layout === 'horizontal' ? 1 : 1.3)) })
  t.textContent = w.text
  m.appendChild(t)
  return m
}

function notesArea(notes: WidgetNote[], wp: WidgetPage, bottomY: number, height: number): HTMLElement {
  const g = wp.geom
  const area = el('div', 'q-notes', { position: 'absolute', left: px(g.marginLeft), width: px(g.width - g.marginLeft - g.marginRight), top: px(bottomY - height), height: px(height) })
  area.appendChild(el('div', 'q-notes-sep'))
  for (const n of notes) area.appendChild(noteBody(n, wp.ctx))
  return area
}

export function noteBody(n: WidgetNote, ctx: StaticContext): HTMLElement {
  const box = el('div', 'q-note-body')
  box.dataset.noteId = n.id
  renderBlocks(box, n.content, ctx)
  const first = box.querySelector('p')
  const mark = el('sup', 'q-note-num')
  mark.textContent = noteLabel(n.number, n.kind)
  if (first) first.insertBefore(mark, first.firstChild); else box.prepend(mark)
  return box
}

/** Build the widget DOM. `tag` = 'div' between blocks, 'span' inside a paragraph, 'tr' between table rows. */
export function buildWidget(spec: WidgetSpec, tag: 'div' | 'span' | 'tr'): HTMLElement {
  const b = spec.brk
  const fill = b.fill
  const y0 = Math.max(0, fill)
  const height = b.height - Math.min(0, fill)
  const outer = document.createElement(tag)
  outer.className = `q-pbw q-pbw-${b.kind}`
  outer.contentEditable = 'false'
  outer.dataset.h = String(b.height)
  if (b.pageAfter !== null) outer.dataset.pageAfter = String(b.pageAfter)
  let host: HTMLElement = outer
  if (tag === 'tr') {
    const td = document.createElement('td')
    td.colSpan = Math.max(1, spec.columns)
    td.className = 'q-pbw-td'
    outer.appendChild(td)
    host = el('div', 'q-pbw-cell')
    td.appendChild(host)
  }
  const totalGaps = spec.blanks.length + (b.pageAfter !== null && b.kind !== 'sectionStart' ? 1 : 0) + (b.pageAfter === null && b.gapAfter > 0 ? 1 : 0)
  const gy = (v: number, n = gaps) => n ? `calc(${px(v - n * spec.gap)} + ${n} * var(--q-gap, ${spec.gap}px))` : px(v)
  let gaps = 0
  host.style.height = gy(height, totalGaps)
  if (fill < 0) host.style.marginTop = px(fill)
  const geom = (spec.before ?? spec.after)?.geom
  const inner = el('div', 'q-pbw-inner', { width: px(geom?.width ?? 816), height: gy(height, totalGaps) })
  host.appendChild(inner)

  if (b.kind === 'sectionStart') {
    if (spec.after) {
      const top = el('div', 'q-zone q-zone-top', { top: '0', height: px(spec.after.page.topZone), width: '100%' })
      top.dataset.page = String(spec.after.page.index); top.dataset.kind = 'header'; top.dataset.section = spec.after.sectionId
      top.appendChild(hfBlock('header', spec.after))
      if (spec.watermark?.text) top.appendChild(watermarkEl(spec.watermark, spec.after.geom))
      inner.appendChild(top)
    }
    return outer
  }

  // ---- end of the previous page ----
  if (spec.endnotes && spec.endnotes.length && spec.before) {
    const en = el('div', 'q-endnotes', { position: 'absolute', top: '0', left: px(spec.before.geom.marginLeft), width: px(spec.before.geom.width - spec.before.geom.marginLeft - spec.before.geom.marginRight) })
    en.appendChild(el('div', 'q-notes-sep'))
    for (const n of spec.endnotes) en.appendChild(noteBody(n, spec.before.ctx))
    inner.appendChild(en)
  }
  if (spec.showMarks && spec.sectionLabel) {
    const lab = el('div', 'q-section-mark', { position: 'absolute', top: '0', left: px(spec.before?.geom.marginLeft ?? 96), width: px((spec.before?.geom.width ?? 816) - (spec.before?.geom.marginLeft ?? 96) - (spec.before?.geom.marginRight ?? 96)) })
    lab.textContent = spec.sectionLabel
    inner.appendChild(lab)
  }
  let y = y0
  if (spec.before) {
    const p = spec.before
    if (spec.before.notes.length) { inner.appendChild(notesArea(spec.before.notes, p, y0 + p.page.notesHeight, p.page.notesHeight)) }
    y += p.page.notesHeight
    const bottom = el('div', 'q-zone q-zone-bottom', { top: gy(y), height: px(p.page.bottomZone), width: '100%' })
    bottom.dataset.page = String(p.page.index); bottom.dataset.kind = 'footer'; bottom.dataset.section = p.sectionId
    bottom.appendChild(hfBlock('footer', p))
    inner.appendChild(bottom)
    y += p.page.bottomZone
  }
  const gapEl = () => { const g = el('div', 'q-gap', { top: gy(y), height: 'var(--q-gap, 24px)' }); g.appendChild(el('div', 'q-gap-shadow-top')); g.appendChild(el('div', 'q-gap-shadow-bottom')); inner.appendChild(g); y += spec.gap; gaps++ }
  for (const blank of spec.blanks) {
    gapEl()
    const sheet = el('div', 'q-blank-page', { top: gy(y), height: px(blank.geom.height), width: '100%', ...(spec.pageColor ? { background: spec.pageColor } : {}) })
    sheet.dataset.page = String(blank.page.index)
    inner.appendChild(sheet)
    y += blank.geom.height
  }
  if (b.pageAfter !== null && spec.after) {
    gapEl()
    const a = spec.after
    const top = el('div', 'q-zone q-zone-top', { top: gy(y), height: px(a.page.topZone), width: '100%' })
    top.dataset.page = String(a.page.index); top.dataset.kind = 'header'; top.dataset.section = a.sectionId
    top.appendChild(hfBlock('header', a))
    if (spec.watermark?.text) top.appendChild(watermarkEl(spec.watermark, a.geom))
    inner.appendChild(top)
    y += a.page.topZone
    if (b.repeatHeader) {
      const rep = el('div', 'q-repeat-header', { top: gy(y), height: px(b.repeatHeader.height) })
      rep.dataset.tablePos = String(b.repeatHeader.tablePos)
      rep.dataset.rows = JSON.stringify(b.repeatHeader.rowPositions)
      rep.dataset.pending = '1'
      inner.appendChild(rep)
    }
  } else if (b.gapAfter > 0) {
    const g = el('div', 'q-gap', { top: gy(y), height: 'var(--q-gap, 24px)' })
    inner.appendChild(g)
  }
  return outer
}

/** Lay out tab stops of statically rendered header/footer/note content inside a widget. */
export function finishStaticContent(root: HTMLElement, scale: number): void {
  for (const box of Array.from(root.querySelectorAll<HTMLElement>('[data-tabs-pending]'))) {
    const tab = Number(box.dataset.tabsPending) || 36
    delete box.dataset.tabsPending
    layoutStaticTabs(box, tab, scale)
  }
}
