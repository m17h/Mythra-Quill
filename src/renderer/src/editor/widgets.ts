/**
 * DOM for page-break widgets. Each widget occupies the vertical space between two pages' content:
 *   [footnotes of page N][bottom zone + footer N][grey gap][blank pages…][top zone + header N+1][repeated table header]
 * The last section-end widget also draws endnotes and any extra endnote pages.
 * The inner layer is aligned to the page's left edge by `alignWidgets` (pagination.ts) after mount.
 */
import type { BlockJSON } from '@core/model/schema'
import type { Watermark } from '@core/model/schema'
import type { PageBorders } from '@core/model/schema'
import { pageBordersSvg } from './layout/pageBorders'
import { layoutStaticTabs, renderBlocks, type StaticContext } from './staticRender'
import type { NoteArea, PageGeometry, PlanColumn, PlannedBreak, PlannedPage } from './layout/plan'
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
  /** Endnotes shown on this page. */
  endnotes: WidgetNote[]
  /** Column boxes when the page's section has several columns. */
  columns?: PlanColumn[] | null
  /** Page border shown on this page. */
  borders?: PageBorders | null
  ctx: StaticContext
}
export interface WidgetSpec {
  brk: PlannedBreak
  before: WidgetPage | null
  after: WidgetPage | null
  blanks: WidgetPage[]
  /** Extra pages holding endnotes (last section end). */
  trailing?: WidgetPage[]
  gap: number
  pageColor: string | null
  watermark: Watermark | null
  /** Draw `before.endnotes` at the top of the widget (section end). */
  endnotesFirst?: boolean
  /** Number of table columns for row widgets. */
  columns: number
  showMarks: boolean
  sectionLabel: string | null
  /** Inline-block variant inside justified paragraphs (keeps the previous line justified). */
  inline?: boolean
  /** Relative offset cancelling the shift of a column region the widget sits in. */
  counter?: { x: number; y: number }
  /** In-cell widget of a split table row: `net` = flow height it accounts for (primary only). */
  cell?: { net: number }
  /** Blank spacer (secondary cell of a split row): occupies the height, draws nothing. */
  blankSpacer?: boolean
  /**
   * Negative fill applied later by a pull widget after the block (see pagination.ts): this widget keeps its
   * drawn height in the flow and is moved up by the fill with a relative offset.
   */
  deferPull?: number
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

/** Border of a page, drawn from its top edge over the full page height. */
export function pageBordersEl(wp: WidgetPage): HTMLElement | null {
  if (!wp.borders) return null
  const g = wp.geom, header = !!wp.header?.length, footer = !!wp.footer?.length, m = el('div', 'q-page-borders', { position: 'absolute', left: '0', top: '0', width: px(g.width), height: px(g.height) })
  // Like Word, a border measured from the text surrounds the header and footer.
  m.innerHTML = pageBordersSvg(wp.borders, { width: g.width, height: g.height, marginLeft: g.marginLeft, marginRight: g.marginRight, textTop: header ? Math.min(g.headerDist, g.marginTop) : g.marginTop, textBottom: footer ? Math.min(g.footerDist, g.marginBottom) : g.marginBottom })
  return m
}

/** Border and watermark of a page from `down` px below its top edge, for a section that starts there and covers them. */
export function buildPageRest(wp: WidgetPage, watermark: Watermark | null, down: number): HTMLElement {
  const box = el('div', 'q-pbw q-page-rest'), g = wp.geom
  box.contentEditable = 'false'; box.dataset.h = '0'
  if (watermark?.text) {
    const part = el('div', 'q-page-rest-mark', { width: px(g.width), height: px(g.height - down) }), mark = watermarkEl(watermark, g)
    mark.style.top = px(g.height / 2 - down); part.appendChild(mark); box.appendChild(part)
  }
  const frame = pageBordersEl(wp)
  if (frame) { frame.style.top = px(-down); frame.style.clipPath = `inset(${px(down)} 0 0 0)`; box.appendChild(frame) }
  return box
}

/** The short rule above footnotes / endnotes (endnote variant has extra top padding). */
export function notesSeparatorEl(endnotes = false): HTMLElement {
  const box = el('div', endnotes ? 'q-endnotes-sep' : '')
  box.appendChild(el('div', 'q-notes-sep'))
  return box
}

/** Footnote areas of a page: full-width notes at the bottom, column notes above them in their column. */
function notesAreas(wp: WidgetPage, top: number): HTMLElement[] {
  const g = wp.geom
  const areas: NoteArea[] = wp.page.noteAreas ?? (wp.notes.length ? [{ column: -1, ids: wp.notes.map(n => n.id), height: wp.page.notesHeight }] : [])
  const byId = new Map(wp.notes.map(n => [n.id, n]))
  const wide = areas.find(a => a.column === -1)
  const total = wp.page.notesHeight
  const out: HTMLElement[] = []
  for (const a of areas) {
    const col = a.column >= 0 ? wp.columns?.[a.column] : null
    const bottom = top + total - (a.column >= 0 && wide ? wide.height : 0)
    const area = el('div', 'q-notes', { position: 'absolute', left: px(g.marginLeft + (col?.x ?? 0)), width: px(col?.width ?? g.width - g.marginLeft - g.marginRight), top: px(bottom - a.height), height: px(a.height) })
    area.appendChild(el('div', 'q-notes-sep'))
    for (const id of a.ids) { const n = byId.get(id); if (n) area.appendChild(noteBody(n, wp.ctx)) }
    out.push(area)
  }
  return out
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

function endnotesEl(wp: WidgetPage, top: string): HTMLElement {
  const g = wp.geom
  const en = el('div', 'q-endnotes', { position: 'absolute', top, left: px(g.marginLeft), width: px(g.width - g.marginLeft - g.marginRight) })
  en.appendChild(notesSeparatorEl(true))
  for (const n of wp.endnotes) en.appendChild(noteBody(n, wp.ctx))
  return en
}

/** Build the widget DOM. `tag` = 'div' between blocks, 'span' inside a paragraph, 'tr' between table rows. */
export function buildWidget(spec: WidgetSpec, tag: 'div' | 'span' | 'tr'): HTMLElement {
  const b = spec.brk
  const fill = b.fill
  const y0 = Math.max(0, fill)
  const height = b.height - Math.min(0, fill)
  const outer = document.createElement(tag)
  outer.className = `q-pbw q-pbw-${b.kind}${spec.inline ? ' q-pbw-inline' : ''}${spec.blankSpacer ? ' q-pbw-spacer' : ''}`
  outer.contentEditable = 'false'
  const defer = spec.deferPull !== undefined && fill < 0
  outer.dataset.h = String(defer ? b.height - fill : b.height)
  outer.dataset.pos = String(b.pos)
  if (spec.cell) { outer.dataset.cell = '1'; outer.dataset.net = String(spec.cell.net) }
  if (spec.counter || defer) {
    outer.style.left = px(spec.counter?.x ?? 0)
    outer.style.top = px((spec.counter?.y ?? 0) + (defer ? fill : 0))
    if (spec.counter) outer.dataset.shift = '1'
    if (defer) outer.style.position = 'relative'
  }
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
  const trailing = spec.trailing ?? []
  const totalGaps = spec.blankSpacer ? (b.pageAfter !== null ? 1 : 0) : spec.blanks.length + trailing.length + (b.pageAfter !== null && b.kind !== 'sectionStart' ? 1 : 0) + (b.pageAfter === null && b.gapAfter > 0 ? 1 : 0)
  const gy = (v: number, n = gaps) => n ? `calc(${px(v - n * spec.gap)} + ${n} * var(--q-gap, ${spec.gap}px))` : px(v)
  let gaps = 0
  host.style.height = gy(height, totalGaps)
  if (fill < 0 && !defer) host.style.marginTop = px(fill)
  if (spec.blankSpacer) return outer
  const geom = (spec.before ?? spec.after)?.geom
  const inner = el('div', 'q-pbw-inner', { width: px(geom?.width ?? 816), height: gy(height, totalGaps) })
  host.appendChild(inner)

  if (b.kind === 'sectionStart') {
    if (spec.after) {
      const top = el('div', 'q-zone q-zone-top', { top: '0', height: px(spec.after.page.topZone), width: '100%' })
      top.dataset.page = String(spec.after.page.index); top.dataset.kind = 'header'; top.dataset.section = spec.after.sectionId
      top.appendChild(hfBlock('header', spec.after))
      if (spec.watermark?.text) top.appendChild(watermarkEl(spec.watermark, spec.after.geom))
      const frame = pageBordersEl(spec.after); if (frame) top.appendChild(frame)
      inner.appendChild(top)
    }
    return outer
  }

  // ---- end of the previous page ----
  if (spec.endnotesFirst && spec.before && spec.before.endnotes.length) inner.appendChild(endnotesEl(spec.before, px(Math.max(0, b.trailingOffset ?? 0))))
  if (spec.showMarks && spec.sectionLabel) {
    const lab = el('div', 'q-section-mark', { position: 'absolute', top: '0', left: px(spec.before?.geom.marginLeft ?? 96), width: px((spec.before?.geom.width ?? 816) - (spec.before?.geom.marginLeft ?? 96) - (spec.before?.geom.marginRight ?? 96)) })
    lab.textContent = spec.sectionLabel
    inner.appendChild(lab)
  }
  let y = y0
  const pageEnd = (p: WidgetPage) => {
    if (p.notes.length) for (const a of notesAreas(p, y)) inner.appendChild(a)
    y += p.page.notesHeight
    const bottom = el('div', 'q-zone q-zone-bottom', { top: gy(y), height: px(p.page.bottomZone), width: '100%' })
    bottom.dataset.page = String(p.page.index); bottom.dataset.kind = 'footer'; bottom.dataset.section = p.sectionId
    bottom.appendChild(hfBlock('footer', p))
    // Inside tables this zone is opaque (it hides the table's lines), so it covers the frame drawn from the page's top: draw that part again.
    const frame = spec.cell || b.kind === 'row' ? pageBordersEl(p) : null, above = p.geom.height - p.page.bottomZone
    if (frame) { frame.style.top = px(-above); frame.style.clipPath = `inset(${px(above)} 0 0 0)`; bottom.appendChild(frame) }
    inner.appendChild(bottom)
    y += p.page.bottomZone
  }
  const gapEl = () => { const g = el('div', 'q-gap', { top: gy(y), height: 'var(--q-gap, 24px)' }); g.appendChild(el('div', 'q-gap-shadow-top')); g.appendChild(el('div', 'q-gap-shadow-bottom')); inner.appendChild(g); y += spec.gap; gaps++ }
  const pageStart = (a: WidgetPage) => {
    const top = el('div', 'q-zone q-zone-top', { top: gy(y), height: px(a.page.topZone), width: '100%' })
    top.dataset.page = String(a.page.index); top.dataset.kind = 'header'; top.dataset.section = a.sectionId
    top.appendChild(hfBlock('header', a))
    if (spec.watermark?.text) top.appendChild(watermarkEl(spec.watermark, a.geom))
    const frame = pageBordersEl(a); if (frame) top.appendChild(frame)
    inner.appendChild(top)
    y += a.page.topZone
  }
  if (spec.before) pageEnd(spec.before)
  // Extra endnote pages.
  for (const t of trailing) {
    gapEl()
    const sheet = el('div', 'q-endnote-page', { top: gy(y), height: px(t.geom.height), width: '100%', ...(spec.pageColor ? { background: spec.pageColor } : {}) })
    sheet.dataset.page = String(t.page.index)
    inner.appendChild(sheet)
    pageStart(t)
    if (t.endnotes.length) inner.appendChild(endnotesEl(t, gy(y)))
    y += t.page.contentHeight
    pageEnd(t)
  }
  for (const blank of spec.blanks) {
    gapEl()
    const sheet = el('div', 'q-blank-page', { top: gy(y), height: px(blank.geom.height), width: '100%', ...(spec.pageColor ? { background: spec.pageColor } : {}) })
    sheet.dataset.page = String(blank.page.index)
    const frame = pageBordersEl(blank); if (frame) sheet.appendChild(frame)
    inner.appendChild(sheet)
    y += blank.geom.height
  }
  if (b.pageAfter !== null && spec.after) {
    gapEl()
    const a = spec.after
    pageStart(a)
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
