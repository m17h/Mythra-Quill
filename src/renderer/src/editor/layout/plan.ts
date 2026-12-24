/**
 * Page-break planning. PURE: given measured block geometry (in "flow" px — layout positions at zoom 1
 * with every page-break widget removed) it decides where pages and columns end and how tall each
 * page-break widget must be. The DOM side (pagination.ts) measures, calls `planPages`, and renders.
 *
 * Coordinates
 * - flow y: section-local layout position with all widgets removed (and column shifts undone).
 * - local y: offset from the top of the current page's content area.
 * - visual y: section-local position on screen at zoom 1 (= flow + K, K = sum of widget heights above).
 *   Every page's content top `V` follows the page stride (content + bottom zone + gap + top zone).
 *
 * Multi-column sections are laid out in the DOM as ONE flow at the column width; each column region
 * after the first on a page is shown in place by a relative shift (see `PlanSegment.shiftX/shiftY`),
 * so columns cost no extra DOM. Breaks happen between blocks, between lines of a paragraph (widow /
 * orphan control, keepLines), between table rows (repeating header rows) and inside table rows
 * (Word "allow row to break across pages"). keepNext pulls a paragraph to the next region with its
 * successor; pageBreakBefore, page_break nodes and column breaks force breaks; section breakType controls
 * how sections start; columns before a continuous section break are balanced like Word.
 */
export interface PageGeometry {
  width: number; height: number
  marginTop: number; marginBottom: number; marginLeft: number; marginRight: number
  headerDist: number; footerDist: number
}
export type Variant = 'default' | 'first' | 'even'
export type BreakType = 'nextPage' | 'continuous' | 'evenPage' | 'oddPage'

/**
 * A line box. `cut` (optional) = flow y where a widget inserted at `pos` would start (defaults to top).
 * `columnBreakBefore`: a column break (hard_break type 'column') ends the previous line.
 */
export interface PlanLine { top: number; bottom: number; pos: number; cut?: number; columnBreakBefore?: boolean }
/** One table cell of a row (for splitting rows across pages). `bottom` = content bottom incl. padding. */
export interface PlanCell { lines: PlanLine[]; bottom: number }
export interface PlanRow { top: number; bottom: number; pos: number; header: boolean; cantSplit?: boolean; cells?: () => PlanCell[] }
/** A footnote reference: `y` = flow y of the bottom of the line containing it. */
export interface PlanNote { y: number; height: number; id: string }

export interface PlanBlock {
  pos: number
  kind: 'paragraph' | 'table' | 'pageBreak' | 'other'
  top: number; bottom: number
  marginTop: number; marginBottom: number
  pageBreakBefore?: boolean; keepNext?: boolean; keepLines?: boolean; widowControl?: boolean
  /** Lazy: line boxes of a paragraph (only called for paragraphs that cross a region boundary). */
  lines?: () => PlanLine[]
  /** Lazy: rows of a table. */
  rows?: () => PlanRow[]
  notes?: PlanNote[]
  /** The paragraph contains a column break inside its text (see PlanLine.columnBreakBefore). */
  hasColumnBreak?: boolean
  /** A column break ends the paragraph: the next block starts a new column. */
  columnBreakAfter?: boolean
  /** Space a page break before this block adds besides its own height: the margins on both sides stop collapsing. */
  breakGap?: () => number
}

/** Column box relative to the left edge of the text area (px). */
export interface PlanColumn { x: number; width: number }

export interface PlanTrailing { items: { id: string; height: number }[]; separator: number }

export interface PlanSection {
  pos: number
  /** nodeSize of the section node (the section-end widget sits at pos + size - 1). */
  size: number
  geometry: PageGeometry
  breakType: BreakType
  titlePage: boolean
  pageNumberStart: number | null
  blocks: PlanBlock[]
  headerHeight(variant: Variant): number
  footerHeight(variant: Variant): number
  /** Height of the separator line drawn above footnotes. */
  noteSeparator?: number
  /** Text columns (2+ entries = multi-column). */
  columns?: PlanColumn[]
  vAlign?: 'top' | 'center' | 'bottom' | 'both'
  /** Content rendered after the last block (endnotes), split between items across pages. */
  trailing?: PlanTrailing | null
}
export interface PlanInput { sections: PlanSection[]; evenAndOddHeaders: boolean; gap: number }

export interface NoteArea { column: number; ids: string[]; height: number }
export interface PlannedPage {
  index: number
  section: number
  pageInSection: number
  number: number
  variant: Variant
  startPos: number
  topZone: number
  bottomZone: number
  contentHeight: number
  notes: string[]
  notesHeight: number
  /** Notes grouped by column (-1 = full width); present when the page has notes. */
  noteAreas?: NoteArea[]
  /** Endnote ids rendered on this page (last pages of the document). */
  endnotes?: string[]
  /** Visual y of the content-area top, in the coordinates of section `section`. */
  vTop: number
  blank?: boolean
}
export interface PlannedCellBreak { pos: number; height: number; fill: number; primary: boolean }
export interface PlannedBreak {
  kind: 'block' | 'line' | 'row' | 'cell' | 'vspace' | 'sectionStart' | 'sectionEnd'
  pos: number
  section: number
  /** Page index ending at this widget (null for sectionStart). */
  pageBefore: number | null
  /** Page index starting at this widget (null for the last sectionEnd / continuous). */
  pageAfter: number | null
  /** Unused content space left on pageBefore (may be negative when content overflows / columns are stacked). */
  fill: number
  /** Blank pages inserted (odd/even section starts). */
  blankPages: number[]
  /** Repeated table header rows on the new page. */
  repeatHeader: { tablePos: number; rowPositions: number[]; height: number } | null
  /** Net vertical space the widget adds to the flow. */
  height: number
  /** Gap rendered at the end of a sectionEnd widget (0 for the last section / continuous). */
  gapAfter: number
  /** Space before suppressed at the top of the new page (natural break). */
  skip?: number
  /** Extra blank space after the header zone (vertical alignment center/bottom). */
  vOffset?: number
  /** Row split inside cells: one widget per broken cell (the primary one draws footer/header). */
  cells?: PlannedCellBreak[]
  /** sectionEnd: extra pages holding trailing content (endnotes). */
  trailingPages?: number[]
  /** sectionEnd: offset of the trailing content from the widget's visual top. */
  trailingOffset?: number
}
/** A page/column region of a section: content from `startPos` (until the next segment) shown at an offset. */
export interface PlanSegment {
  section: number
  page: number
  column: number
  startPos: number
  /** Flow y where the region starts. */
  from: number
  /** Column box (relative to the text-area left edge). */
  x: number
  width: number
  /** Relative shift applied to content of this region (0 for the first column). */
  shiftX: number
  shiftY: number
  /** visual y = flow y + dy for content in this region. */
  dy: number
  /** Visual y of the page content top (section coordinates). */
  pageTop: number
  /** Local y (from the page content top) where this section's columns start on the page. */
  base: number
  /** Height of the content placed in this region (set when the region closes). */
  extent?: number
}
export interface PagePlan { pages: PlannedPage[]; breaks: PlannedBreak[]; segments: PlanSegment[] }

const EPS = 0.5

export function pageVariant(pageInSection: number, number: number, titlePage: boolean, evenAndOdd: boolean): Variant {
  if (pageInSection === 0 && titlePage) return 'first'
  if (evenAndOdd && number % 2 === 0) return 'even'
  return 'default'
}

interface NoteRef { note: PlanNote; block: number; col: number }
interface State {
  bi: number; lineStart: number; rowStart: number
  /** Split-row continuation: index of the first remaining line per cell, and the local y where it resumes. */
  cellStart: number[] | null; cellLocal: number; rowK0: number; lastCellBreak: number
  col: number; colTop: number; colTop0: number; base: number
  pageTop: number; V: number; K: number
  notes: NoteRef[]
  placed: Map<number, boolean>
  colEnd: number[]; colEndM: number[]
  pageStartBreak: number; pageSegStart: number; pageBlocks: number[]; owner: boolean
}
const cloneState = (s: State): State => ({ ...s, cellStart: s.cellStart ? [...s.cellStart] : null, notes: [...s.notes], placed: new Map(s.placed), colEnd: [...s.colEnd], colEndM: [...s.colEndM], pageBlocks: [...s.pageBlocks] })

export function planPages(input: PlanInput): PagePlan {
  const pages: PlannedPage[] = []
  const breaks: PlannedBreak[] = []
  const segments: PlanSegment[] = []
  const gap = input.gap
  let lastNumber = 0
  let page: PlannedPage | null = null
  // Carried between sections (continuous breaks share the page).
  let carry: { used: number; notes: NoteRef[]; vEnd: number } | null = null

  const sectionsGeomEqual = (a: PageGeometry, b: PageGeometry) => Math.abs(a.width - b.width) < 1 && Math.abs(a.height - b.height) < 1

  for (let si = 0; si < input.sections.length; si++) {
    const sec = input.sections[si]
    const g = sec.geometry
    const textW = g.width - g.marginLeft - g.marginRight
    const cols: PlanColumn[] = sec.columns && sec.columns.length > 1 ? sec.columns : [{ x: 0, width: textW }]
    const n = cols.length
    const multi = n > 1
    const sep = sec.noteSeparator ?? 12
    const blocks = sec.blocks
    const zones = (variant: Variant) => {
      const top = Math.max(g.marginTop, g.headerDist + sec.headerHeight(variant))
      const bottom = Math.max(g.marginBottom, g.footerDist + sec.footerHeight(variant))
      return { top, bottom, content: Math.max(20, g.height - top - bottom) }
    }
    let pageInSection = 0
    const newPage = (startPos: number, vTop: number, blank = false): PlannedPage => {
      const number = (pageInSection === 0 && sec.pageNumberStart != null && !blank) ? sec.pageNumberStart : lastNumber + 1
      lastNumber = number
      const variant = pageVariant(pageInSection, number, sec.titlePage, input.evenAndOddHeaders)
      const z = zones(variant)
      const p: PlannedPage = { index: pages.length, section: si, pageInSection, number, variant, startPos, topZone: z.top, bottomZone: z.bottom, contentHeight: z.content, notes: [], notesHeight: 0, vTop, ...(blank ? { blank: true } : {}) }
      pages.push(p)
      if (!blank) pageInSection++
      return p
    }

    const s: State = {
      bi: 0, lineStart: 0, rowStart: 0, cellStart: null, cellLocal: 0, rowK0: 0, lastCellBreak: -1,
      col: 0, colTop: 0, colTop0: 0, base: 0, pageTop: 0, V: 0, K: 0, notes: [], placed: new Map(),
      colEnd: [], colEndM: [], pageStartBreak: -1, pageSegStart: segments.length, pageBlocks: [], owner: true
    }

    // ----- section start -----
    const prev = si > 0 ? input.sections[si - 1] : null
    const continuous = !!prev && sec.breakType === 'continuous' && page !== null && carry !== null && sectionsGeomEqual(prev.geometry, g)
    const startBreak: PlannedBreak = { kind: 'sectionStart', pos: sec.pos + 1, section: si, pageBefore: null, pageAfter: null, fill: 0, blankPages: [], repeatHeader: null, height: 0, gapAfter: 0 }
    if (continuous && carry) {
      // Continue on the same page below the previous section.
      s.base = carry.used
      s.V = -carry.used
      s.pageTop = -carry.used
      s.colTop = 0; s.colTop0 = 0
      s.K = 0
      s.notes = carry.notes.map(nr => ({ ...nr, block: -1, col: -1 }))
      s.owner = false
    } else {
      if (prev && (sec.breakType === 'oddPage' || sec.breakType === 'evenPage')) {
        const nextNumber = sec.pageNumberStart ?? lastNumber + 1
        const wantOdd = sec.breakType === 'oddPage'
        if ((nextNumber % 2 === 1) !== wantOdd) {
          const prevEnd = breaks[breaks.length - 1]
          const saved = pageInSection
          const blank = newPage(sec.pos, 0, true)
          pageInSection = saved
          blank.section = si - 1
          if (prevEnd) { prevEnd.blankPages.push(blank.index); prevEnd.height += g.height + gap }
        }
      }
      page = newPage(sec.pos, 0)
      page.vTop = page.topZone
      s.V = page.topZone
      s.pageTop = 0; s.colTop = 0; s.colTop0 = 0; s.base = 0
      s.K = s.V - s.pageTop
      startBreak.pageAfter = page.index
      startBreak.height = page.topZone
    }
    breaks.push(startBreak)
    s.pageStartBreak = continuous ? -1 : breaks.length - 1
    carry = null

    const curPage = () => page!
    // ----- segments -----
    const openSegment = (pos: number) => {
      const c = cols[s.col]
      segments.push({ section: si, page: curPage().index, column: s.col, startPos: pos, from: s.colTop, x: c.x, width: c.width, shiftX: c.x - cols[0].x, shiftY: s.colTop0 - s.colTop, dy: s.K + (s.colTop0 - s.colTop), pageTop: s.V, base: s.base })
    }
    s.pageSegStart = segments.length
    openSegment(sec.pos + 1)
    const closeRegion = () => { const seg = segments[segments.length - 1]; if (seg && seg.section === si) seg.extent = Math.max(0, (s.colEnd[s.col] ?? s.base) - s.base) }

    // ----- notes -----
    const target = () => multi ? s.col : -1
    const notesHeightFor = (c: number, extra: PlanNote[] = []): number => {
      let wide = 0, wideN = 0, mine = 0, mineN = 0
      for (const nr of s.notes) { if (nr.col === -1) { wide += nr.note.height; wideN++ } else if (nr.col === c) { mine += nr.note.height; mineN++ } }
      for (const e of extra) { if (target() === -1) { wide += e.height; wideN++ } else { mine += e.height; mineN++ } }
      return (wideN ? wide + sep : 0) + (mineN ? mine + sep : 0)
    }
    const pageNotesHeight = (): number => {
      if (!multi) return notesHeightFor(-1)
      let m = 0
      for (let c = 0; c < n; c++) m = Math.max(m, notesHeightFor(c))
      return m
    }
    const addNotes = (list: PlanNote[], block: number) => { for (const nt of list) s.notes.push({ note: nt, block, col: target() }) }
    const dropNotesFrom = (block: number) => { s.notes = s.notes.filter(nr => nr.block < block || nr.col !== target()) }

    let limit: number | undefined
    const avail = (extra: PlanNote[] = []) => Math.min(limit ?? Infinity, curPage().contentHeight - notesHeightFor(s.col, extra))
    const local = (y: number) => s.base + (y - s.colTop)
    const fits = (y: number, extra: PlanNote[] = []) => local(y) <= avail(extra) + EPS
    const notesUpTo = (b: PlanBlock, from: number, to: number) => (b.notes ?? []).filter(nt => nt.y > from - EPS && nt.y <= to + EPS)
    const markEnd = (bottom: number, withMargin: number) => {
      s.colEnd[s.col] = Math.max(s.colEnd[s.col] ?? -Infinity, local(bottom))
      s.colEndM[s.col] = Math.max(s.colEndM[s.col] ?? -Infinity, local(withMargin))
    }
    const usedLocal = (m: boolean) => { const a = m ? s.colEndM : s.colEnd; let u = s.base; for (const v of a) if (v !== undefined && v > u) u = v; return u }

    /** Page bookkeeping before it ends: notes, vertical alignment. */
    const finishPage = (owned: boolean): void => {
      const p = curPage()
      p.notes = s.notes.map(nr => nr.note.id)
      p.notesHeight = pageNotesHeight()
      if (s.notes.length) {
        const areas: NoteArea[] = []
        const wide = s.notes.filter(nr => nr.col === -1)
        if (wide.length) areas.push({ column: -1, ids: wide.map(nr => nr.note.id), height: wide.reduce((a, nr) => a + nr.note.height, 0) + sep })
        for (let c = 0; c < n && multi; c++) {
          const mine = s.notes.filter(nr => nr.col === c)
          if (mine.length) areas.push({ column: c, ids: mine.map(nr => nr.note.id), height: mine.reduce((a, nr) => a + nr.note.height, 0) + sep })
        }
        p.noteAreas = areas
      } else delete p.noteAreas
      // Vertical alignment of the page (owned pages only: no continuous section shares it).
      const va = sec.vAlign ?? 'top'
      if (owned && s.owner && va !== 'top' && limit === undefined) {
        const extra = p.contentHeight - p.notesHeight - usedLocal(false)
        if (extra > EPS) {
          if (va === 'both' && !multi && s.pageBlocks.length > 1) {
            const gaps = s.pageBlocks.length - 1
            const each = extra / gaps
            for (const bi of s.pageBlocks.slice(1)) breaks.push({ kind: 'vspace', pos: blocks[bi].pos, section: si, pageBefore: null, pageAfter: null, fill: 0, blankPages: [], repeatHeader: null, height: each, gapAfter: 0 })
            s.K += extra
          } else if (va === 'center' || va === 'bottom') {
            const off = va === 'center' ? extra / 2 : extra
            const sb = breaks[s.pageStartBreak]
            if (sb) {
              sb.height += off
              sb.vOffset = (sb.vOffset ?? 0) + off
              s.K += off
              for (let i = s.pageSegStart; i < segments.length; i++) segments[i].dy += off
            }
          }
        }
      }
    }

    const resetPageState = () => {
      s.notes = []; s.col = 0; s.base = 0; s.colEnd = []; s.colEndM = []; s.owner = true; s.pageBlocks = []; s.placed.clear()
    }

    const blockAt = (pos: number): number => {
      let lo = 0, hi = blocks.length - 1
      while (lo < hi) { const mid = (lo + hi) >> 1; if (blocks[mid].pos < pos) lo = mid + 1; else hi = mid }
      return lo
    }
    /** End the page at flow y `widgetY` (natural position of the widget) and start the next one. */
    const pageBreak = (kind: PlannedBreak['kind'], pos: number, widgetY: number, repeat: PlannedBreak['repeatHeader'] = null, skip = 0): void => {
      closeRegion()
      const before = curPage()
      finishPage(true)
      const extra = kind === 'block' && blocks[blockAt(pos)]?.breakGap?.() || 0
      const fill = s.V + before.contentHeight - before.notesHeight - (widgetY + extra + s.K)
      const kOld = s.K
      const vNext = s.V + before.contentHeight + before.bottomZone + gap
      page = newPage(pos, 0)
      s.V = vNext + page.topZone
      page.vTop = s.V
      resetPageState()
      s.pageTop = widgetY + skip - (repeat?.height ?? 0)
      s.colTop = s.pageTop; s.colTop0 = s.pageTop
      s.K = s.V - s.pageTop
      breaks.push({ kind, pos, section: si, pageBefore: before.index, pageAfter: page.index, fill, blankPages: [], repeatHeader: repeat, height: s.K - extra - kOld, gapAfter: 0, ...(skip ? { skip } : {}) })
      s.pageStartBreak = breaks.length - 1
      s.pageSegStart = segments.length
      openSegment(pos)
      snapshot()
    }

    /**
     * Move on to the next region (column, or page when in the last column). `y` = flow y of the boundary,
     * `skip` = space before suppressed at the top of the new region. Returns false while balancing when a
     * new page would be needed.
     */
    const advance = (kind: PlannedBreak['kind'], pos: number, y: number, opts: { skip?: number; repeat?: PlannedBreak['repeatHeader']; forcePage?: boolean } = {}): boolean => {
      if (!opts.forcePage && s.col < n - 1) {
        closeRegion()
        s.col++
        s.colTop = y + (opts.skip ?? 0)
        s.placed.clear()
        openSegment(pos)
        return true
      }
      if (limit !== undefined) return false
      pageBreak(kind, pos, y, opts.repeat ?? null, opts.skip ?? 0)
      return true
    }

    // ----- snapshots (column balancing re-runs the last page) -----
    let snap: { s: State; seg: number; segCopy: PlanSegment | null; brk: number; pagesLen: number; lastNumber: number; pageInSection: number; page: PlannedPage | null } | null = null
    function snapshot(): void {
      snap = { s: cloneState(s), seg: segments.length, segCopy: segments.length ? { ...segments[segments.length - 1] } : null, brk: breaks.length, pagesLen: pages.length, lastNumber, pageInSection, page }
    }
    const restore = () => {
      if (!snap) return
      Object.assign(s, cloneState(snap.s))
      segments.length = snap.seg
      if (snap.segCopy && segments.length) segments[segments.length - 1] = { ...snap.segCopy }
      breaks.length = snap.brk
      pages.length = snap.pagesLen
      lastNumber = snap.lastNumber
      pageInSection = snap.pageInSection
      page = snap.page
    }
    snapshot()

    const atRegionTop = (b: PlanBlock) => b.top - b.marginTop <= s.colTop + EPS
    const fresh = () => s.base <= EPS

    function firstPart(nb: PlanBlock): number {
      if (nb.kind === 'paragraph' && nb.lines && !nb.keepLines) {
        const ls = nb.lines()
        if (ls.length > 2) return ls[Math.min(1, ls.length - 1)].bottom
      }
      if (nb.kind === 'table' && nb.rows) {
        const rs = nb.rows()
        if (rs.length > 1) return rs[Math.min(rs.length - 1, countHeader(rs))].bottom
      }
      return nb.bottom
    }
    /** Earliest block index to move to the next region so keepNext chains stay together (null = none). */
    function rewindKeepNext(i: number): number | null {
      let j = i
      while (j - 1 >= 0 && blocks[j - 1].keepNext && s.placed.get(j - 1) && blocks[j - 1].top - blocks[j - 1].marginTop > s.colTop + EPS) j--
      if (j === i) return blocks[i].top - blocks[i].marginTop > s.colTop + EPS || !fresh() ? i : null
      return j
    }
    /** Natural move of block j (and everything after it) to the next region. */
    const moveBlock = (j: number): boolean => {
      dropNotesFrom(j)
      s.pageBlocks = s.pageBlocks.filter(x => x < j)
      const b = blocks[j]
      if (j < s.bi) {
        const pb = j > 0 ? blocks[j - 1] : null
        s.colEnd[s.col] = pb && pb.bottom > s.colTop ? local(pb.bottom) : s.base
        s.colEndM[s.col] = pb && pb.bottom > s.colTop ? local(pb.bottom + pb.marginBottom) : s.base
      }
      const ok = advance('block', b.pos, b.top - b.marginTop, { skip: b.kind === 'paragraph' ? b.marginTop : 0 })
      s.bi = j; s.lineStart = 0; s.rowStart = 0; s.cellStart = null
      return ok
    }

    let guard = 0
    const guardMax = 200000
    /** Lay out blocks from the current state. Returns false when balancing needs a new page. */
    const runBlocks = (): boolean => {
      while (s.bi < blocks.length) {
        if (++guard > guardMax) break
        const bi = s.bi
        const b = blocks[bi]
        const blockTop = b.top - b.marginTop
        const first = atRegionTop(b)
        const top = first && fresh()
        const continuing = s.lineStart > 0 || s.rowStart > 0 || s.cellStart !== null
        const resetPart = () => { s.lineStart = 0; s.rowStart = 0; s.cellStart = null }
        if (!continuing && !s.pageBlocks.includes(bi)) s.pageBlocks.push(bi)

        if (b.pageBreakBefore && !(first && fresh()) && !continuing) {
          if (limit !== undefined) return false
          s.pageBlocks = s.pageBlocks.filter(x => x < bi)
          pageBreak('block', b.pos, blockTop)
          continue
        }
        if (b.kind === 'pageBreak') {
          s.placed.set(bi, true)
          s.bi++; resetPart()
          if (s.bi < blocks.length) {
            if (limit !== undefined) return false
            const nb = blocks[s.bi]
            pageBreak('block', nb.pos, nb.top - nb.marginTop)
          }
          continue
        }

        const allNotes = notesUpTo(b, continuing ? s.colTop : -Infinity, b.bottom)
        const forcedInside = b.kind === 'paragraph' && b.hasColumnBreak && !!b.lines && b.lines().some((l, i) => i > s.lineStart && l.columnBreakBefore)
        if (!forcedInside && s.cellStart === null && fits(b.bottom, allNotes)) {
          addNotes(allNotes, bi)
          s.placed.set(bi, !continuing)
          markEnd(b.bottom, b.bottom + b.marginBottom)
          // keepNext: the next block's first part must fit in this region too.
          if (b.keepNext && bi + 1 < blocks.length && !top) {
            const nb = blocks[bi + 1]
            const firstPartBottom = firstPart(nb)
            if (!fits(firstPartBottom, notesUpTo(nb, -Infinity, firstPartBottom))) {
              const j = rewindKeepNext(bi)
              if (j !== null) { if (!moveBlock(j)) return false; continue }
            }
          }
          s.bi++; resetPart()
          if (b.columnBreakAfter && s.bi < blocks.length) {
            const nb = blocks[s.bi]
            if (!advance('block', nb.pos, nb.top - nb.marginTop)) return false
          }
          continue
        }

        // ----- does not fit -----
        if (b.kind === 'paragraph' && b.lines && (!b.keepLines || forcedInside)) {
          const lines = b.lines()
          if (lines.length > 1) {
            const forcedAt = lines.findIndex((l, i) => i > s.lineStart && l.columnBreakBefore)
            const end = forcedAt > 0 ? forcedAt : lines.length
            const cnt = end - s.lineStart
            let k = 0
            while (k < cnt) {
              const ln = lines[s.lineStart + k]
              if (!fits(ln.bottom, notesUpTo(b, s.lineStart ? s.colTop : -Infinity, ln.bottom))) break
              k++
            }
            if (k >= cnt && end === lines.length) { // all lines fit but the block's padding/border doesn't: treat as fitting
              addNotes(notesUpTo(b, s.lineStart ? s.colTop : -Infinity, b.bottom), bi)
              markEnd(b.bottom, b.bottom + b.marginBottom)
              s.bi++; resetPart()
              if (b.columnBreakAfter && s.bi < blocks.length) {
                const nb = blocks[s.bi]
                if (!advance('block', nb.pos, nb.top - nb.marginTop)) return false
              }
              continue
            }
            if (k >= cnt) { // the group before a column break fits
              const last = lines[end - 1]
              addNotes(notesUpTo(b, s.lineStart ? s.colTop : -Infinity, last.bottom), bi)
              markEnd(last.bottom, last.bottom)
              const nl = lines[end]
              s.lineStart = end
              if (!advance('line', nl.pos, nl.cut ?? nl.top)) return false
              continue
            }
            if (b.widowControl !== false && !b.keepLines) {
              const total = lines.length - s.lineStart
              if (s.lineStart === 0 && k === 1 && total > 1) k = 0
              if (end === lines.length && total - k === 1 && total >= 2) { k = total - 2; if (k < 1 || (s.lineStart === 0 && k < 2)) k = 0 }
            }
            if (b.keepLines && s.lineStart === 0 && !top) k = 0
            const regionTop = s.lineStart > 0 ? true : first
            if (k === 0 && regionTop && fresh()) k = 1 // a single line taller than the region: force progress
            if (k === 0) {
              if (s.lineStart > 0) {
                const nl = lines[s.lineStart]
                if (!advance('line', nl.pos, nl.cut ?? nl.top)) return false
                continue
              }
              const j = rewindKeepNext(bi) ?? bi
              if (!moveBlock(j)) return false
              continue
            }
            if (s.lineStart + k < lines.length) {
              const next = lines[s.lineStart + k]
              addNotes(notesUpTo(b, s.lineStart ? s.colTop : -Infinity, next.top), bi)
              markEnd(lines[s.lineStart + k - 1].bottom, lines[s.lineStart + k - 1].bottom)
              s.placed.set(bi, false)
              s.lineStart += k
              if (!advance('line', next.pos, next.cut ?? next.top)) return false
              continue
            }
          }
        }
        if (b.kind === 'table' && b.rows) {
          const rows = b.rows()
          if (rows.length >= 1) {
            const r = tableStep(b, bi, rows, top)
            if (r === 'fail') return false
            continue
          }
        }
        if (!(first && fresh()) && !continuing) {
          const j = rewindKeepNext(bi) ?? bi
          if (!moveBlock(j)) return false
          continue
        }
        // First in the region and unsplittable: let it overflow.
        addNotes(notesUpTo(b, -Infinity, b.bottom), bi)
        markEnd(b.bottom, b.bottom + b.marginBottom)
        s.bi++; resetPart()
      }
      return true
    }

    /** One step of table layout (rows that fit, a row break, or a row split). */
    function tableStep(b: PlanBlock, bi: number, rows: PlanRow[], top: boolean): 'ok' | 'fail' {
      const headerCount = countHeader(rows)
      const repeatFor = (rowIndex: number) => headerCount > 0 && rowIndex > headerCount - 1 && headerCount < rows.length
        ? { tablePos: b.pos, rowPositions: rows.slice(0, headerCount).map(r => r.pos), height: rows[headerCount - 1].bottom - rows[0].top }
        : null
      const done = () => { markEnd(b.bottom, b.bottom + b.marginBottom); s.bi++; s.lineStart = 0; s.rowStart = 0; s.cellStart = null }

      // Continuation of a row split across pages.
      if (s.cellStart) {
        const r = rows[s.rowStart]
        const cells = r.cells?.() ?? []
        const res = splitRow(b, r, cells, s.cellStart, s.cellLocal, repeatFor(s.rowStart), true)
        if (res === 'fail') return 'fail'
        if (res === 'fits') {
          let end = s.cellLocal
          cells.forEach((c, ci) => { const idx = s.cellStart![ci] ?? c.lines.length; if (idx < c.lines.length) end = Math.max(end, s.cellLocal + (c.bottom - lineCut(c.lines[idx]))) })
          s.pageTop = r.bottom - end
          s.colTop = s.pageTop; s.colTop0 = s.pageTop
          s.K = s.V - s.pageTop
          if (s.lastCellBreak >= 0 && breaks[s.lastCellBreak]) breaks[s.lastCellBreak].height = s.K - s.rowK0
          s.cellStart = null
          s.rowStart++
          s.colEnd[s.col] = Math.max(s.colEnd[s.col] ?? 0, end); s.colEndM[s.col] = s.colEnd[s.col]
          if (s.rowStart >= rows.length) { s.bi++; s.lineStart = 0; s.rowStart = 0 }
        }
        return 'ok'
      }

      const cnt = rows.length - s.rowStart
      // A table can also continue mid-page (after the tail of a split row), so "rowStart > 0" alone is not the top.
      const continuedAtTop = s.rowStart > 0 && fresh() && rows[s.rowStart].top <= s.colTop + (multi ? 0 : repeatFor(s.rowStart)?.height ?? 0) + EPS
      let k = 0
      while (k < cnt && fits(rows[s.rowStart + k].bottom, notesUpTo(b, s.rowStart ? s.colTop : -Infinity, rows[s.rowStart + k].bottom))) k++
      if (k >= cnt) { addNotes(notesUpTo(b, s.rowStart ? s.colTop : -Infinity, b.bottom), bi); done(); return 'ok' }
      // Never leave only the header rows at the bottom of a page — unless the next row can split here.
      const headerOnly = s.rowStart === 0 && k <= headerCount && headerCount < rows.length
      const ri = s.rowStart + k
      const row = rows[ri]
      // Split the row inside its cells (Word "allow row to break across pages"; single-column sections only).
      const splittable = !multi && !row.cantSplit && !row.header && !!row.cells && limit === undefined && (!headerOnly || k === headerCount)
      if (headerOnly && !splittable) k = 0
      if (splittable) {
        const cells = row.cells!()
        const startIdx = cells.map(() => 0)
        const atTop = k === 0 ? (s.rowStart > 0 ? continuedAtTop : top) : headerOnly && top
        const notesBefore = s.notes.length
        if (k > 0) addNotes(notesUpTo(b, s.rowStart ? s.colTop : -Infinity, rows[ri - 1].bottom), bi)
        const res = splitRow(b, row, cells, startIdx, local(row.top), repeatFor(ri), atTop, row.top)
        if (res === 'split') { s.rowStart = ri; return 'ok' }
        if (res === 'fits') { s.rowStart = ri + 1; markEnd(row.bottom, row.bottom); if (s.rowStart >= rows.length) done(); return 'ok' }
        if (res === 'fail') return 'fail'
        s.notes.length = notesBefore // 'none': fall through to the row break
        if (headerOnly) k = 0
      }
      const atTop = s.rowStart > 0 ? continuedAtTop : top
      if (k === 0 && atTop) k = 1
      if (k === 0) {
        if (s.rowStart > 0) {
          const next = rows[s.rowStart]
          if (!advance('row', next.pos, next.top, { repeat: multi ? null : repeatFor(s.rowStart) })) return 'fail'
          return 'ok'
        }
        const j = rewindKeepNext(bi) ?? bi
        return moveBlock(j) ? 'ok' : 'fail'
      }
      if (s.rowStart + k >= rows.length) { done(); return 'ok' }
      const next = rows[s.rowStart + k]
      addNotes(notesUpTo(b, s.rowStart ? s.colTop : -Infinity, next.top), bi)
      markEnd(rows[s.rowStart + k - 1].bottom, rows[s.rowStart + k - 1].bottom)
      s.placed.set(bi, false)
      s.rowStart += k
      return advance('row', next.pos, next.top, { repeat: multi ? null : repeatFor(s.rowStart) }) ? 'ok' : 'fail'
    }

    /**
     * Try to fit (the rest of) a row on this page, splitting inside its cells when needed.
     * `startLocal` = local y where the row's remaining content starts; `startIdx` = first remaining line per
     * cell. For a fresh row `rowTop` is its flow top (cell content positions are relative to it).
     */
    function splitRow(b: PlanBlock, row: PlanRow, cells: PlanCell[], startIdx: number[], startLocal: number, repeat: PlannedBreak['repeatHeader'], atTop: boolean, rowTop?: number): 'fits' | 'split' | 'none' | 'fail' {
      const lim = avail()
      const origin = (c: PlanCell, ci: number) => rowTop !== undefined ? rowTop : lineCut(c.lines[startIdx[ci]] ?? { top: c.bottom, bottom: c.bottom, pos: 0 })
      const loc = (c: PlanCell, ci: number, y: number) => startLocal + (y - origin(c, ci))
      // Fits entirely?
      let endLocal = startLocal
      cells.forEach((c, ci) => { if ((startIdx[ci] ?? 0) < c.lines.length || rowTop !== undefined) endLocal = Math.max(endLocal, loc(c, ci, c.bottom)) })
      if (rowTop !== undefined) endLocal = Math.max(endLocal, startLocal + (row.bottom - rowTop))
      if (endLocal <= lim + EPS) return 'fits'
      // Lines per cell that fit.
      const ks = cells.map((c, ci) => {
        let k = startIdx[ci] ?? 0
        while (k < c.lines.length && loc(c, ci, c.lines[k].bottom) <= lim + EPS) k++
        return k
      })
      const anyRemaining = cells.some((c, ci) => ks[ci] < c.lines.length)
      if (!anyRemaining) return 'fits' // only padding overflows
      const anyPlaced = ks.some((k, ci) => k > (startIdx[ci] ?? 0))
      if (!anyPlaced) {
        if (!atTop) return 'none'
        cells.forEach((c, ci) => { if ((startIdx[ci] ?? 0) < c.lines.length) ks[ci] = (startIdx[ci] ?? 0) + 1 })
      }
      if (cells.every((c, ci) => ks[ci] >= c.lines.length)) return 'fits' // one-line cells taller than the page: overflow
      if (limit !== undefined) return 'fail'
      // Emit the cell break.
      closeRegion()
      const before = curPage()
      if (s.cellStart === null) s.rowK0 = s.K
      finishPage(true)
      const vNext = s.V + before.contentHeight + before.bottomZone + gap
      const cellBreaks: { pos: number; fill: number }[] = []
      cells.forEach((c, ci) => {
        if (ks[ci] >= c.lines.length) return
        const ln = c.lines[ks[ci]]
        const p = loc(c, ci, lineCut(ln))
        cellBreaks.push({ pos: ln.pos, fill: before.contentHeight - before.notesHeight - p })
      })
      page = newPage(cellBreaks[0].pos, 0)
      s.V = vNext + page.topZone
      page.vTop = s.V
      const tail = before.notesHeight + before.bottomZone + gap + page.topZone + (repeat?.height ?? 0)
      const out: PlannedCellBreak[] = cellBreaks.map((cb, i) => ({ pos: cb.pos, fill: cb.fill, height: cb.fill + tail, primary: i === 0 }))
      breaks.push({ kind: 'cell', pos: out[0].pos, section: si, pageBefore: before.index, pageAfter: page.index, fill: out[0].fill, blankPages: [], repeatHeader: repeat, height: 0, gapAfter: 0, cells: out })
      s.lastCellBreak = breaks.length - 1
      s.pageStartBreak = breaks.length - 1
      resetPageState()
      s.cellStart = [...ks]
      s.cellLocal = repeat?.height ?? 0
      s.pageSegStart = segments.length
      openSegment(out[0].pos)
      void b
      return 'split'
    }

    let ok = runBlocks()
    void ok

    // ----- section end -----
    const last = blocks[blocks.length - 1]
    const endY = last ? last.bottom + last.marginBottom : 0
    const nextSec = input.sections[si + 1]
    const nextContinuous = !!nextSec && nextSec.breakType === 'continuous' && sectionsGeomEqual(nextSec.geometry, g)
    if (nextContinuous && multi && blocks.length) balance()

    function balance(): void {
      if (!snap) return
      const fullState = { s: cloneState(s), seg: segments.slice(), brk: breaks.slice(), pages: pages.slice(), lastNumber, pageInSection, page }
      const p = curPage()
      let lo = snap.s.base, hi = p.contentHeight, best: number | null = null
      for (let it = 0; it < 18 && hi - lo > 0.5; it++) {
        const mid = (lo + hi) / 2
        restore()
        limit = mid
        const success = runBlocks()
        limit = undefined
        if (success && s.bi >= blocks.length) { best = mid; hi = mid } else lo = mid
      }
      if (best === null) {
        // Keep the unbalanced layout.
        Object.assign(s, fullState.s)
        segments.length = 0; segments.push(...fullState.seg)
        breaks.length = 0; breaks.push(...fullState.brk)
        pages.length = 0; pages.push(...fullState.pages)
        lastNumber = fullState.lastNumber; pageInSection = fullState.pageInSection; page = fullState.page
        return
      }
      restore()
      limit = best
      runBlocks()
      limit = undefined
    }

    closeRegion()
    const trailing = sec.trailing && sec.trailing.items.length ? sec.trailing : null
    if (nextContinuous) {
      finishPage(false)
      const used = usedLocal(true)
      // Pull the next section up to the bottom of the tallest column (stacked columns in the flow).
      const height = s.V + used - (endY + s.K)
      breaks.push({ kind: 'sectionEnd', pos: sec.pos + sec.size - 1, section: si, pageBefore: null, pageAfter: null, fill: height, blankPages: [], repeatHeader: null, height, gapAfter: 0 })
      carry = { used, notes: s.notes, vEnd: s.V }
    } else {
      const isLast = si === input.sections.length - 1
      const gapAfter = isLast ? 0 : gap
      // Trailing content (endnotes): fill the rest of the page, then extra pages.
      const trailingPages: number[] = []
      let firstPageIds: string[] = []
      const startLocal = usedLocal(true)
      if (trailing) {
        let y = startLocal + trailing.separator
        let idx = 0
        const avail0 = curPage().contentHeight - pageNotesHeight()
        while (idx < trailing.items.length && (y + trailing.items[idx].height <= avail0 + EPS || (idx === 0 && startLocal <= EPS))) { y += trailing.items[idx].height; idx++ }
        firstPageIds = trailing.items.slice(0, idx).map(t => t.id)
        if (idx < trailing.items.length) {
          finishPage(true)
          let before = curPage()
          let v = s.V
          while (idx < trailing.items.length) {
            const pg = newPage(sec.pos + sec.size - 1, 0)
            v = v + before.contentHeight + before.bottomZone + gap + pg.topZone
            pg.vTop = v
            let yy = trailing.separator
            const ids: string[] = []
            while (idx < trailing.items.length && (yy + trailing.items[idx].height <= pg.contentHeight + EPS || !ids.length)) { yy += trailing.items[idx].height; ids.push(trailing.items[idx].id); idx++ }
            pg.endnotes = ids
            trailingPages.push(pg.index)
            before = pg
          }
        }
      }
      const contentPage = curPage()
      if (!trailingPages.length) finishPage(true)
      if (trailing) contentPage.endnotes = firstPageIds
      const fill = s.V + contentPage.contentHeight - contentPage.notesHeight - (endY + s.K)
      let height = fill + contentPage.notesHeight + contentPage.bottomZone
      for (const ti of trailingPages) height += gap + pages[ti].topZone + pages[ti].contentHeight + pages[ti].bottomZone
      height += gapAfter
      const trailingOffset = startLocal - (fill >= 0 ? (endY + s.K - s.V) : contentPage.contentHeight - contentPage.notesHeight)
      breaks.push({ kind: 'sectionEnd', pos: sec.pos + sec.size - 1, section: si, pageBefore: contentPage.index, pageAfter: null, fill, blankPages: [], repeatHeader: null, height, gapAfter, ...(trailingPages.length ? { trailingPages } : {}), ...(trailing ? { trailingOffset } : {}) })
      carry = { used: startLocal, notes: [], vEnd: s.V }
    }
  }
  return { pages, breaks, segments }
}

const lineCut = (l: PlanLine) => l.cut ?? l.top
function countHeader(rows: PlanRow[]): number { let c = 0; while (c < rows.length && rows[c].header) c++; return c }

/** 0-based physical page containing `pos` (binary search over page start positions). */
export function pageIndexOfPos(pages: PlannedPage[], pos: number): number | null {
  if (!pages.length) return null
  let lo = 0, hi = pages.length - 1, ans = 0
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (pages[mid].startPos <= pos) { ans = mid; lo = mid + 1 } else hi = mid - 1
  }
  // Blank pages share the start pos of the following section; skip them.
  while (ans > 0 && pages[ans].blank) ans--
  return ans
}

/** Segment (page/column region) containing `pos`, by binary search over segment start positions. */
export function segmentOfPos(segments: PlanSegment[], pos: number): PlanSegment | null {
  if (!segments.length) return null
  let lo = 0, hi = segments.length - 1, ans = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (segments[mid].startPos <= pos) { ans = mid; lo = mid + 1 } else hi = mid - 1
  }
  if (ans < 0) return segments[0]
  // Several segments can start at the same pos (empty regions); prefer the last one.
  return segments[ans]
}
