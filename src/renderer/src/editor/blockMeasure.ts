/**
 * Measures the rendered blocks of a section for the page planner, reusing what did not change.
 *
 * Everything is stored relative to the block (heights, line boxes, table rows, note positions) or to the block
 * before it (the gap between them), so an edit only needs the edited blocks measured again; positions further
 * down follow by addition. A stored measurement is used only while
 *   - the block's formatting token is the same (its content, neighbours, list label and note numbers, styles),
 *   - the section is as wide as before and nothing else asked for a relayout (`invalidate`: fonts, images, zoom).
 * After adding up, the last block's computed position is compared with the real one; if they differ the whole
 * section is measured. Blocks whose text depends on the pages (fields, contents tables) are always measured,
 * and so are whole sections with floating objects or columns of different widths.
 *
 * Page-break widgets add space that must not count: `widgetSpace` is what a widget really adds (data-h plus the
 * layout's rounding of its box), so the result is the same whatever breaks are currently shown.
 */
import type { EditorView } from 'prosemirror-view'
import type { Node as PMNode } from 'prosemirror-model'
import type { PlanBlock, PlanCell, PlanLine, PlanRow } from './layout/plan'
import { measureListLines } from './layout/listLines'
import { blockFacts } from './blockFacts'
import { blockFormattingToken } from './formatting'

// ---------------- page-break widgets ----------------
const widgetsByView = new WeakMap<EditorView, Set<HTMLElement>>()
const freshByView = new WeakMap<EditorView, Set<HTMLElement>>()
/** Register a page-break widget's element when the view creates it. */
export function trackWidget(view: EditorView, el: HTMLElement): HTMLElement {
  for (const map of [widgetsByView, freshByView]) {
    let set = map.get(view)
    if (!set) map.set(view, set = new Set())
    set.add(el)
  }
  return el
}
/** The widgets currently shown in a view. */
export function shownWidgets(view: EditorView): Set<HTMLElement> {
  const set = widgetsByView.get(view) ?? new Set<HTMLElement>()
  for (const w of set) if (!w.isConnected) set.delete(w)
  return set
}
/** Widgets created since the last call. */
export function takeFreshWidgets(view: EditorView): HTMLElement[] {
  const set = freshByView.get(view)
  if (!set?.size) return []
  const list = [...set].filter(w => w.isConnected)
  set.clear()
  return list
}

/** ProseMirror's view description of an element (internal; callers fall back to nodeDOM without it). */
const descNode = (el: Element): PMNode | null | undefined => (el as unknown as { pmViewDesc?: { node?: PMNode } }).pmViewDesc?.node
const isElementOf = (view: EditorView, el: Element, node: PMNode, pos: number): boolean => { const n = descNode(el); return n ? n === node : view.nodeDOM(pos) === el }

/** The top-level block element of `el` inside a section (or `el` itself when it is a child of the section). */
export function topBlock(el: HTMLElement): HTMLElement | null {
  let e: HTMLElement | null = el
  while (e && e.parentElement?.tagName !== 'SECTION') e = e.parentElement
  return e
}

export interface SectionBlock { el: HTMLElement; node: PMNode; pos: number; token: object; /** Section-level widgets directly before it / widgets inside it. */ before: HTMLElement[]; inside: HTMLElement[] }

/** Block elements of a section, matched with their nodes in one walk. */
export function sectionBlocks(view: EditorView, secEl: HTMLElement, section: PMNode, secPos: number, inside: Map<HTMLElement, HTMLElement[]>): SectionBlock[] {
  const out: SectionBlock[] = []
  let index = 0, pos = secPos + 1, before: HTMLElement[] = NONE
  for (let el = secEl.firstElementChild as HTMLElement | null; el && index < section.childCount; el = el.nextElementSibling as HTMLElement | null) {
    if (el.classList.contains('q-pbw')) { if (before === NONE) before = []; before.push(el); continue }
    const node = section.child(index)
    if (!isElementOf(view, el, node, pos)) continue // unexpected DOM (e.g. gap cursor)
    out.push({ el, node, pos, token: blockFormattingToken(node), before, inside: inside.get(el) ?? NONE })
    index++; pos += node.nodeSize; before = NONE
  }
  return out
}
const NONE: HTMLElement[] = []

/** Widgets inside blocks, by top-level block element and in document order. */
export function widgetsInside(view: EditorView): Map<HTMLElement, HTMLElement[]> {
  const map = new Map<HTMLElement, HTMLElement[]>()
  for (const w of shownWidgets(view)) {
    if (w.parentElement?.tagName === 'SECTION') continue
    const block = topBlock(w)
    if (!block) continue
    const list = map.get(block)
    if (list) list.push(w); else map.set(block, [w])
  }
  for (const list of map.values()) if (list.length > 1) list.sort((a, b) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1)
  return map
}

// ---------------- measurements ----------------
interface LineGroup { top: number; bottom: number; left: number; text: Text | null; el: HTMLElement | null; index: number }
/** Line boxes of a paragraph, relative to the top of its element. */
interface Lines {
  node: PMNode
  /** Paragraph position relative to the block. */
  off: number
  boxes: { top: number; bottom: number }[]
  /** Line start positions relative to the paragraph, resolved when the planner breaks there. */
  starts: (number | null)[]
  /** The rendered lines `starts` are resolved from; only valid during `pass`. */
  groups: LineGroup[]
  pass: number
}
interface CellLine { top: number; bottom: number; cut?: number; off: number; from?: { lines: Lines; index: number } }
interface Row { top: number; bottom: number; off: number; node: PMNode; cells: { lines: CellLine[]; bottom: number }[] | null }
interface Measured {
  token: object
  width: number
  epoch: number
  /** Height of the element without widgets (so it stays valid when a page break moves). */
  height: number
  /** Distance to the block before, and how much a page break between them adds (margins do not collapse across it). */
  prevToken: object | null
  gap: number | null
  /** What the gap was measured with, when that shapes it (widgets other than page breaks). */
  gapKind: string
  breakGap: number | null
  flags: Pick<PlanBlock, 'kind' | 'marginTop' | 'marginBottom' | 'pageBreakBefore' | 'keepNext' | 'keepLines' | 'widowControl'> & { padTop: number; padBottom: number }
  lines: Lines | null
  rows: Row[] | null
  /** Bottoms of the lines with footnote references, by index in blockFacts(node).notes. */
  notes: { fact: number; y: number }[] | null
}

export interface MeasuredBlock { block: SectionBlock; breakGap(): number; top: number; flags: Measured['flags']; bottom: number; lines(): PlanLine[]; rows(): PlanRow[]; notes(): { off: number; node: PMNode; y: number }[] }

const isBreak = (w: HTMLElement) => w.classList.contains('q-pbw-block')
const gapKind = (widgets: HTMLElement[]) => widgets.length ? widgets.filter(w => !isBreak(w)).map(w => w.className).join(',') : ''
/** The part of two adjoining margins that disappears when they collapse. */
function collapsed(above: HTMLElement, below: HTMLElement): number {
  return Math.max(0, Math.min(parseFloat(getComputedStyle(above).marginBottom) || 0, parseFloat(getComputedStyle(below).marginTop) || 0))
}

export class BlockMeasurer {
  private cache = new WeakMap<HTMLElement, Measured>()
  private spaces = new WeakMap<HTMLElement, number>()
  private epoch = 0
  private pass = 0
  private scale = 1
  /** Blocks measured in the last pass (for tests and the benchmark). */
  measured = 0
  constructor(private view: () => EditorView) {}

  /** Forget everything: something other than the document changed (fonts, images, zoom, view options). */
  invalidate(): void { this.epoch++; this.spaces = new WeakMap() }
  /** Start a pagination pass at `scale` client px per CSS px. */
  begin(scale: number): void { if (Math.abs(scale - this.scale) > 1e-6) this.invalidate(); this.scale = scale; this.pass++; this.measured = 0 }

  /** Flow height a widget adds. */
  private widgetSpace(w: HTMLElement): number {
    let v = this.spaces.get(w)
    if (v === undefined) {
      if (w.dataset.cell) this.rowSpace(w)
      else this.spaces.set(w, w.tagName === 'TR' ? w.getBoundingClientRect().height / this.scale : this.drawnHeight(w))
      v = this.spaces.get(w) ?? 0
    }
    return v
  }
  /** data-h, corrected by the layout's rounding of the widget's box. */
  private drawnHeight(w: HTMLElement): number {
    const h = Number(w.dataset.h) || 0
    const rounding = h ? w.getBoundingClientRect().height / this.scale + (parseFloat(w.style.marginTop) || 0) - h : 0
    return Math.abs(rounding) < 0.1 ? h + rounding : h
  }
  /**
   * What the widgets in the cells of a split row add to the row: the difference between its tallest cell with and
   * without them. (Not the height of one widget: that made the measured row grow a little with every pass.)
   */
  private rowSpace(w: HTMLElement): void {
    const tr = w.closest('tr')
    if (!tr) return
    const px = (v: string) => (parseFloat(v) || 0) * (v.endsWith('pt') ? 96 / 72 : 1)
    let tallest = px(tr.style.height), without = tallest
    for (const td of Array.from(tr.children) as HTMLTableCellElement[]) {
      const first = td.firstElementChild as HTMLElement | null, last = td.lastElementChild as HTMLElement | null
      if (!first || !last || td.rowSpan > 1) continue
      const cs = getComputedStyle(td)
      const margin = (e: HTMLElement, side: 'mt' | 'mb') => e.dataset.sp === 'pad' ? 0 : Number(e.dataset[side]) || 0
      const height = (last.getBoundingClientRect().bottom - first.getBoundingClientRect().top) / this.scale + px(cs.paddingTop) + px(cs.paddingBottom) + margin(first, 'mt') + margin(last, 'mb')
      const inside = Array.from(td.querySelectorAll<HTMLElement>('.q-pbw[data-cell]')).filter(x => x.closest('td') === td)
      tallest = Math.max(tallest, height)
      without = Math.max(without, height - inside.reduce((sum, x) => sum + this.cellSpace(x), 0))
    }
    // The row counts them together, on the first one.
    Array.from(tr.querySelectorAll<HTMLElement>('.q-pbw[data-cell]')).forEach((x, i) => this.spaces.set(x, i ? 0 : tallest - without))
  }
  /** Height of a widget among the lines around it (in a cell: its own height, not what the row grows by). */
  private cellSpace(w: HTMLElement): number { return w.dataset.cell ? this.drawnHeight(w) : this.widgetSpace(w) }

  /** Flow positions of the blocks of a section. `reuse` = false measures all of them. */
  measure(secEl: HTMLElement, blocks: SectionBlock[], width: number, reuse: boolean): MeasuredBlock[] {
    const s = this.scale
    const secTop = secEl.getBoundingClientRect().top
    const rects = new Map<HTMLElement, DOMRect>()
    const rect = (el: HTMLElement) => { let r = rects.get(el); if (!r) { r = el.getBoundingClientRect(); rects.set(el, r) } return r }
    const run = (useCache: boolean): MeasuredBlock[] | null => {
      const out: MeasuredBlock[] = []
      let bottom = 0, space = 0, reused = false
      for (let i = 0; i < blocks.length; i++) {
        const b = blocks[i], prev = i ? blocks[i - 1] : null
        let m = useCache ? this.cache.get(b.el) : undefined
        const facts = blockFacts(b.node)
        if (!m || m.token !== b.token || m.width !== width || m.epoch !== this.epoch || facts.fields.length || facts.tocs.length) {
          m = this.measureBlock(b, width, rect(b.el))
          this.cache.set(b.el, m)
          this.measured++
        } else reused = true
        const kind = gapKind(b.before)
        if (m.prevToken !== (prev?.token ?? null) || m.gapKind !== kind) { m.gap = null; m.breakGap = null; m.prevToken = prev?.token ?? null; m.gapKind = kind }
        let between = 0
        for (const w of b.before) between += this.widgetSpace(w)
        let gap = m.gap
        if (gap === null) {
          const above = prev ? rect(prev.el) : null
          gap = (rect(b.el).top - (above ? above.top + above.height : secTop)) / s - between
          // Always the gap without a page break, so the plan does not depend on the breaks shown now.
          if (prev && b.before.some(isBreak) && !kind) gap -= m.breakGap ??= collapsed(prev.el, b.el)
          m.gap = gap
        } else reused = true
        const top = bottom + gap
        space += between + (prev && !kind && b.before.some(isBreak) ? m.breakGap ??= collapsed(prev.el, b.el) : 0)
        // Computed and real position of the last block must agree when anything was reused.
        if (reused && i === blocks.length - 1 && Math.abs((rect(b.el).top - secTop) / s - (top + space)) > 0.3) return null
        for (const w of b.inside) space += this.widgetSpace(w)
        bottom = top + m.height
        out.push(this.planned(b, m, top, prev))
      }
      return out
    }
    return (reuse ? run(true) : null) ?? run(false)!
  }

  private measureBlock({ el, node, token, inside }: SectionBlock, width: number, r: DOMRect): Measured {
    const d = el.dataset
    const mt = Number(d.mt) || 0, mb = Number(d.mb) || 0, pad = d.sp === 'pad'
    const name = node.type.name
    let height = r.height / this.scale
    for (const w of inside) height -= this.widgetSpace(w)
    return {
      token, width, epoch: this.epoch, height, prevToken: null, gap: null, gapKind: '', breakGap: null, lines: null, rows: null, notes: null,
      flags: {
        kind: name === 'paragraph' || name === 'toc' ? 'paragraph' : name === 'table' ? 'table' : name === 'page_break' ? 'pageBreak' : 'other',
        marginTop: mt, marginBottom: mb, padTop: pad ? mt : 0, padBottom: pad ? mb : 0,
        pageBreakBefore: d.pbb === '1', keepNext: d.keepNext === '1', keepLines: d.keepLines === '1', widowControl: name !== 'toc' && d.noWidow !== '1'
      }
    }
  }

  private planned(b: SectionBlock, m: Measured, elTop: number, prev: SectionBlock | null): MeasuredBlock {
    const { padTop, padBottom } = m.flags
    return {
      block: b, flags: m.flags, top: elTop + padTop, bottom: elTop + m.height - padBottom,
      breakGap: () => prev && !m.gapKind ? m.breakGap ??= collapsed(prev.el, b.el) : 0,
      lines: () => {
        if (b.node.type.name === 'toc') return measureListLines(b.el, b.node, b.pos, this.scale, elTop + padTop, elTop + m.height - padBottom)
        const lines = m.lines ??= this.measureLines(b.el, b.node, 0, b.inside, padTop, m.height - padBottom)
        return lines.boxes.map((box, i) => this.line(lines, i, elTop, b))
      },
      rows: () => {
        const rows = m.rows ??= this.measureRows(b)
        return rows.map(row => ({
          top: elTop + row.top, bottom: elTop + row.bottom, pos: b.pos + row.off, header: !!row.node.attrs.header, cantSplit: !!row.node.attrs.cantSplit,
          cells: (): PlanCell[] => (row.cells ??= this.measureCells(b, row)).map(c => ({
            bottom: elTop + row.top + c.bottom,
            lines: c.lines.map((l): PlanLine => {
              const shift = elTop + row.top
              if (l.from) return this.line(l.from.lines, l.from.index, shift + l.top - l.from.lines.boxes[l.from.index].top, b)
              return { top: shift + l.top, bottom: shift + l.bottom, pos: b.pos + l.off, ...(l.cut !== undefined ? { cut: shift + l.cut } : {}) }
            })
          }))
        }))
      },
      notes: () => (m.notes ??= this.measureNotes(b)).map(n => { const f = blockFacts(b.node).notes[n.fact]; return { off: f.off, node: f.node, y: elTop + n.y } })
    }
  }

  // ---------------- lines ----------------
  private line(lines: Lines, i: number, top: number, b: SectionBlock): PlanLine {
    const box = lines.boxes[i], paraPos = b.pos + lines.off
    const line = { top: top + box.top, bottom: top + box.bottom } as PlanLine
    if (i === 0) line.pos = paraPos + 1
    else {
      let own: number | null = null
      Object.defineProperty(line, 'pos', { get: () => own ?? paraPos + this.lineStart(lines, i, b), set: (v: number) => { own = v }, enumerable: true, configurable: true })
    }
    return line
  }

  /**
   * Start of line `i` relative to its paragraph. Resolved only for lines the planner breaks before:
   * binary-searching every line of every split paragraph is the main cost.
   */
  private lineStart(lines: Lines, i: number, b: SectionBlock): number {
    if (i <= 0) return 1
    const known = lines.starts[i]
    if (known !== null) return known
    const view = this.view()
    if (lines.pass !== this.pass) {
      // The text has moved since the lines were measured: find them again.
      const p = lines.off ? view.nodeDOM(b.pos + lines.off) as HTMLElement | null : b.el
      if (p) lines.groups = lineGroups(p)
      lines.pass = this.pass
    }
    const g = lines.groups[i]
    const pos = b.pos + lines.off, end = pos + lines.node.nodeSize - 1
    let at: number | null = null
    if (g) {
      try {
        if (g.text) at = view.posAtDOM(g.text, lineStartOffset(g.text, g.index, g.top))
        else if (g.el) at = view.posAtDOM(g.el, 0)
      } catch { at = null }
      if (at === null || at <= pos || at >= end) at = view.posAtCoords({ left: g.left + 1, top: (g.top + g.bottom) / 2 })?.pos ?? null
    }
    const floor = pos + this.lineStart(lines, i - 1, b) + 1
    return lines.starts[i] = (at === null || at < floor ? Math.min(end - 1, floor) : Math.min(at, end - 1)) - pos
  }

  private measureLines(p: HTMLElement, node: PMNode, off: number, widgets: HTMLElement[], blockTop: number, blockBottom: number): Lines {
    const s = this.scale
    const origin = p.getBoundingClientRect().top
    const groups = lineGroups(p)
    // Widgets are matched to lines by DOM order (geometry is unreliable for widgets with a negative net
    // height, which pull later content up past them).
    const above = groups.map(g => {
      const n = g.text ?? g.el
      return n && widgets.length ? widgets.reduce((sum, w) => sum + (w.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING ? this.cellSpace(w) : 0), 0) : 0
    })
    const flow = (y: number, k: number) => (y - origin) / s - above[k]
    const between = (k: number) => (flow(groups[k].bottom, k) + flow(groups[k + 1].top, k + 1)) / 2
    const boxes = groups.map((_, k) => ({ top: k === 0 ? blockTop : between(k - 1), bottom: k === groups.length - 1 ? blockBottom : between(k) }))
    return { node, off, boxes, starts: groups.map((_, k) => k ? null : 1), groups, pass: this.pass }
  }

  // ---------------- tables ----------------
  private rowElements(b: SectionBlock): HTMLElement[] {
    const tbody = b.el.querySelector('tbody')
    return tbody ? Array.from(tbody.children) as HTMLElement[] : []
  }
  private measureRows(b: SectionBlock): Row[] {
    const s = this.scale
    const origin = b.el.getBoundingClientRect().top
    const rows: Row[] = []
    let space = 0, off = 1
    for (const tr of this.rowElements(b)) {
      if (tr.classList.contains('q-pbw')) { space += this.widgetSpace(tr); continue }
      if (rows.length >= b.node.childCount) break
      const node = b.node.child(rows.length)
      const r = tr.getBoundingClientRect()
      const net = b.inside.reduce((sum, w) => sum + (w.dataset.cell && tr.contains(w) ? this.widgetSpace(w) : 0), 0)
      const top = (r.top - origin) / s - space
      rows.push({ top, bottom: top + r.height / s - net, off, node, cells: null })
      space += net
      off += node.nodeSize
    }
    return rows
  }

  /** Line boxes of each cell, relative to the top of the row, without the widgets in the cells. */
  private measureCells(b: SectionBlock, row: Row): { lines: CellLine[]; bottom: number }[] {
    const view = this.view(), s = this.scale
    const index = this.rowIndex(b, row)
    const tr = this.rowElements(b).filter(e => !e.classList.contains('q-pbw'))[index]
    if (!tr) return []
    const origin = tr.getBoundingClientRect().top
    const out: { lines: CellLine[]; bottom: number }[] = []
    const cells = Array.from(tr.children) as HTMLElement[]
    let cellOff = row.off + 1, at = 0
    row.node.forEach(cellNode => {
      const thisOff = cellOff
      cellOff += cellNode.nodeSize
      while (at < cells.length && !isElementOf(view, cells[at], cellNode, b.pos + thisOff)) at++
      const td = cells[at++]
      if (!td) { at = 0; return }
      const widgets = b.inside.filter(w => w.dataset.cell && td.contains(w)).map(el => ({ el, bottom: el.getBoundingClientRect().bottom }))
      const lines: CellLine[] = []
      let bottom = 0, off = thisOff + 1, ci = 0
      for (const child of Array.from(td.children) as HTMLElement[]) {
        if (child.classList.contains('q-pbw')) continue
        if (ci >= cellNode.childCount) break
        const node = cellNode.child(ci), nodeOff = off
        if (!isElementOf(view, child, node, b.pos + nodeOff)) continue
        ci++
        off += node.nodeSize
        const r = child.getBoundingClientRect()
        const mt = Number(child.dataset.mt) || 0, mb = Number(child.dataset.mb) || 0, pad = child.dataset.sp === 'pad'
        const inner = widgets.filter(w => child.contains(w.el)).map(w => w.el)
        const above = widgets.reduce((sum, w) => sum + (!child.contains(w.el) && w.bottom <= r.top + 1 ? this.cellSpace(w.el) : 0), 0)
        const elTop = (r.top - origin) / s - above
        const height = r.height / s - inner.reduce((sum, w) => sum + this.cellSpace(w), 0)
        const top = elTop + (pad ? mt : 0), bot = elTop + height - (pad ? mb : 0)
        const cut = elTop - (pad ? 0 : mt)
        const first: CellLine = { top, bottom: bot, off: nodeOff, cut }
        if (node.type.name === 'paragraph') {
          const ls = this.measureLines(child, node, nodeOff, inner, pad ? mt : 0, height - (pad ? mb : 0))
          ls.boxes.forEach((box, i) => lines.push(i === 0 ? { ...first, top: elTop + box.top, bottom: elTop + box.bottom } : { top: elTop + box.top, bottom: elTop + box.bottom, off: nodeOff, from: { lines: ls, index: i } }))
          if (!ls.boxes.length) lines.push(first)
        } else lines.push(first)
        bottom = Math.max(bottom, bot + mb)
      }
      out.push({ lines, bottom: bottom + (parseFloat(getComputedStyle(td).paddingBottom) || 0) })
    })
    return out
  }
  private rowIndex(b: SectionBlock, row: Row): number {
    let off = 1
    for (let i = 0; i < b.node.childCount; i++) { if (off === row.off) return i; off += b.node.child(i).nodeSize }
    return -1
  }

  // ---------------- footnote references ----------------
  private measureNotes(b: SectionBlock): { fact: number; y: number }[] {
    const facts = blockFacts(b.node).notes
    if (!facts.length) return []
    const refs = Array.from(b.el.querySelectorAll<HTMLElement>('sup.q-note-ref')).filter(e => !e.closest('.q-pbw'))
    const origin = b.el.getBoundingClientRect().top
    const out: { fact: number; y: number }[] = []
    facts.forEach((f, fact) => {
      if (f.node.attrs.kind === 'endnote') return
      const ref = refs.length === facts.length ? refs[fact] : this.view().nodeDOM(b.pos + f.off) as HTMLElement | null
      if (!ref) return
      const above = b.inside.reduce((sum, w) => sum + (!w.dataset.cell && w.compareDocumentPosition(ref) & Node.DOCUMENT_POSITION_FOLLOWING ? this.widgetSpace(w) : 0), 0)
      const r = ref.getBoundingClientRect()
      out.push({ fact, y: (r.top + r.height - origin) / this.scale - above + 2 })
    })
    return out
  }
}

/** Rendered lines of a paragraph in DOM order (client coordinates), grouped by vertical overlap. */
function lineGroups(p: HTMLElement): LineGroup[] {
  const groups: LineGroup[] = []
  const range = document.createRange()
  const add = (r: DOMRect, text: Text | null, el: HTMLElement | null, index: number) => {
    if (!(r.height > 0)) return
    const g = groups[groups.length - 1]
    if (g && r.top < g.bottom - 1 && r.bottom > g.top + 1) {
      g.top = Math.min(g.top, r.top); g.bottom = Math.max(g.bottom, r.bottom)
      if (g.index < 0 && index >= 0) { g.text = text; g.el = el; g.index = index; g.left = r.left }
    } else groups.push({ top: r.top, bottom: r.bottom, left: r.left, text, el, index })
  }
  const walk = (n: Node) => {
    for (let c = n.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === 3) {
        const t = c as Text
        if (!t.data.length) continue
        range.selectNodeContents(t)
        Array.from(range.getClientRects()).forEach((r, i) => add(r, t, null, i))
      } else if (c.nodeType === 1) {
        const e = c as HTMLElement
        if (e.classList.contains('q-pbw') || e.classList.contains('q-float-left') || e.classList.contains('q-float-right') || e.dataset.positioned) continue
        if (e.contentEditable === 'false' || e.tagName === 'IMG' || e.tagName === 'BR') {
          const label = e.classList.contains('q-list-label')
          add(e.getBoundingClientRect(), null, label ? null : e, label ? -1 : 0)
        } else walk(e)
      }
    }
  }
  walk(p)
  return groups
}

/** Character offset in `text` where its `index`-th line fragment starts (binary search on client rects). */
function lineStartOffset(text: Text, index: number, lineTop: number): number {
  if (index <= 0) return 0
  const range = document.createRange()
  let lo = 0, hi = text.length - 1, ans = text.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    range.setStart(text, mid); range.setEnd(text, Math.min(text.length, mid + 1))
    const r = range.getClientRects()[0] ?? range.getBoundingClientRect()
    if (r.top >= lineTop - 1 && r.height > 0) { ans = mid; hi = mid - 1 } else lo = mid + 1
  }
  return ans
}
