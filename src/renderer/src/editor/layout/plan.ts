/**
 * Page-break planning. PURE: given measured block geometry (in "flow" px — layout positions at zoom 1
 * with every page-break widget removed) it decides where pages end and how tall each page-break widget
 * must be. The DOM side (pagination.ts) measures, calls `planPages`, and renders the widgets.
 *
 * Model: each section is a vertical flow. A page holds content from `pageTop` (flow y) for
 * `contentHeight` px (page height minus the top/bottom zones, which grow when the header/footer is taller
 * than the margin, minus footnotes referenced on the page). Breaks happen between blocks, between lines
 * of a paragraph (honouring widow/orphan control and keepLines) and between table rows (repeating
 * header rows). keepNext pulls a paragraph to the next page with its successor; pageBreakBefore and
 * page_break nodes force breaks; section breakType controls how sections start.
 */
export interface PageGeometry {
  width: number; height: number
  marginTop: number; marginBottom: number; marginLeft: number; marginRight: number
  headerDist: number; footerDist: number
}
export type Variant = 'default' | 'first' | 'even'
export type BreakType = 'nextPage' | 'continuous' | 'evenPage' | 'oddPage'

export interface PlanLine { top: number; bottom: number; pos: number }
export interface PlanRow { top: number; bottom: number; pos: number; header: boolean }
/** A footnote reference: `y` = flow y of the bottom of the line containing it. */
export interface PlanNote { y: number; height: number; id: string }

export interface PlanBlock {
  pos: number
  kind: 'paragraph' | 'table' | 'pageBreak' | 'other'
  top: number; bottom: number
  marginTop: number; marginBottom: number
  pageBreakBefore?: boolean; keepNext?: boolean; keepLines?: boolean; widowControl?: boolean
  /** Lazy: line boxes of a paragraph (only called for paragraphs that cross a page boundary). */
  lines?: () => PlanLine[]
  /** Lazy: rows of a table. */
  rows?: () => PlanRow[]
  notes?: PlanNote[]
}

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
  /** Extra content rendered after the last block (endnotes); not split. */
  trailingHeight?: number
}
export interface PlanInput { sections: PlanSection[]; evenAndOddHeaders: boolean; gap: number }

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
  blank?: boolean
}
export interface PlannedBreak {
  kind: 'block' | 'line' | 'row' | 'sectionStart' | 'sectionEnd'
  pos: number
  section: number
  /** Page index ending at this widget (null for sectionStart). */
  pageBefore: number | null
  /** Page index starting at this widget (null for the last sectionEnd / continuous). */
  pageAfter: number | null
  /** Unused content space left on pageBefore (may be negative when content overflows). */
  fill: number
  /** Blank pages inserted (odd/even section starts). */
  blankPages: number[]
  /** Repeated table header rows on the new page. */
  repeatHeader: { tablePos: number; rowPositions: number[]; height: number } | null
  /** Total vertical space the widget adds to the flow (fill + zones + gaps + repeated header). */
  height: number
  /** Gap rendered at the end of a sectionEnd widget (0 for the last section / continuous). */
  gapAfter: number
}
export interface PagePlan { pages: PlannedPage[]; breaks: PlannedBreak[] }

const EPS = 0.5

export function pageVariant(pageInSection: number, number: number, titlePage: boolean, evenAndOdd: boolean): Variant {
  if (pageInSection === 0 && titlePage) return 'first'
  if (evenAndOdd && number % 2 === 0) return 'even'
  return 'default'
}

export function planPages(input: PlanInput): PagePlan {
  const pages: PlannedPage[] = []
  const breaks: PlannedBreak[] = []
  const gap = input.gap
  let lastNumber = 0

  // Current page state.
  let page: PlannedPage | null = null
  let pageTop = 0
  let pageNotes: { note: PlanNote; block: number }[] = []

  const sectionsGeomEqual = (a: PageGeometry, b: PageGeometry) => Math.abs(a.width - b.width) < 1 && Math.abs(a.height - b.height) < 1

  for (let si = 0; si < input.sections.length; si++) {
    const sec = input.sections[si]
    const g = sec.geometry
    const zones = (variant: Variant) => {
      const top = Math.max(g.marginTop, g.headerDist + sec.headerHeight(variant))
      const bottom = Math.max(g.marginBottom, g.footerDist + sec.footerHeight(variant))
      return { top, bottom, content: Math.max(20, g.height - top - bottom) }
    }
    let pageInSection = 0
    const newPage = (startPos: number, blank = false): PlannedPage => {
      const number = (pageInSection === 0 && sec.pageNumberStart != null && !blank) ? sec.pageNumberStart : lastNumber + 1
      lastNumber = number
      const variant = pageVariant(pageInSection, number, sec.titlePage, input.evenAndOddHeaders)
      const z = zones(variant)
      const p: PlannedPage = { index: pages.length, section: si, pageInSection, number, variant, startPos, topZone: z.top, bottomZone: z.bottom, contentHeight: z.content, notes: [], notesHeight: 0, ...(blank ? { blank: true } : {}) }
      pages.push(p)
      if (!blank) pageInSection++
      return p
    }

    // ----- section start -----
    const prev = si > 0 ? input.sections[si - 1] : null
    const continuous = !!prev && sec.breakType === 'continuous' && page !== null && sectionsGeomEqual(prev.geometry, g)
    const startBreak: PlannedBreak = { kind: 'sectionStart', pos: sec.pos + 1, section: si, pageBefore: null, pageAfter: null, fill: 0, blankPages: [], repeatHeader: null, height: 0, gapAfter: 0 }
    if (continuous) {
      // Continue on the same page: translate pageTop into this section's flow coordinates.
      const prevEnd = breaks[breaks.length - 1]
      const used = prevEnd ? (prevEnd as PlannedBreak & { usedHeight?: number }).usedHeight ?? 0 : 0
      pageTop = -used
      pageNotes = pageNotes.map(n => ({ ...n, block: -1 }))
    } else {
      if (prev && (sec.breakType === 'oddPage' || sec.breakType === 'evenPage')) {
        const nextNumber = sec.pageNumberStart ?? lastNumber + 1
        const wantOdd = sec.breakType === 'oddPage'
        if ((nextNumber % 2 === 1) !== wantOdd) {
          const prevEnd = breaks[breaks.length - 1]
          const saved = pageInSection
          const blank = newPage(sec.pos, true)
          pageInSection = saved
          blank.section = si - 1
          if (prevEnd) { prevEnd.blankPages.push(blank.index); prevEnd.height += g.height + gap }
        }
      }
      page = newPage(sec.pos)
      pageTop = 0
      pageNotes = []
      startBreak.pageAfter = page.index
      startBreak.height = page.topZone
    }
    breaks.push(startBreak)

    const notesHeight = (extra: PlanNote[] = []): number => {
      const all = [...pageNotes.map(n => n.note), ...extra]
      if (!all.length) return 0
      return all.reduce((s, n) => s + n.height, 0) + (sec.noteSeparator ?? 12)
    }
    const fits = (y: number, extra: PlanNote[] = []) => y - pageTop + notesHeight(extra) <= page!.contentHeight + EPS
    const notesUpTo = (b: PlanBlock, from: number, to: number) => (b.notes ?? []).filter(n => n.y > from - EPS && n.y <= to + EPS)

    const finishPage = (fillTo: number): number => {
      const p = page!
      p.notes = pageNotes.map(n => n.note.id)
      p.notesHeight = notesHeight()
      return pageTop + p.contentHeight - p.notesHeight - fillTo
    }
    const doBreak = (kind: PlannedBreak['kind'], pos: number, widgetY: number, repeat: PlannedBreak['repeatHeader'] = null): void => {
      const before = page!
      const fill = finishPage(widgetY)
      page = newPage(pos)
      pageNotes = []
      const height = fill + before.notesHeight + before.bottomZone + gap + page.topZone + (repeat?.height ?? 0)
      breaks.push({ kind, pos, section: si, pageBefore: before.index, pageAfter: page.index, fill, blankPages: [], repeatHeader: repeat, height, gapAfter: 0 })
      pageTop = widgetY - (repeat?.height ?? 0)
    }

    const blocks = sec.blocks
    const placedOnPage = new Map<number, boolean>() // block index -> fully placed on the current page
    let bi = 0
    let lineStart = 0, rowStart = 0
    let guard = 0
    while (bi < blocks.length) {
      if (++guard > blocks.length * 50 + 1000) break
      const b = blocks[bi]
      const blockTop = b.top - b.marginTop
      const first = blockTop <= pageTop + EPS
      const resetPart = () => { lineStart = 0; rowStart = 0 }

      if (b.pageBreakBefore && !first && lineStart === 0 && rowStart === 0) {
        doBreak('block', b.pos, blockTop); placedOnPage.clear(); continue
      }
      if (b.kind === 'pageBreak') {
        placedOnPage.set(bi, true)
        bi++; resetPart()
        if (bi < blocks.length) { const nb = blocks[bi]; doBreak('block', nb.pos, nb.top - nb.marginTop); placedOnPage.clear() }
        continue
      }

      const allNotes = notesUpTo(b, lineStart || rowStart ? pageTop : -Infinity, b.bottom)
      if (fits(b.bottom, allNotes)) {
        for (const n of allNotes) pageNotes.push({ note: n, block: bi })
        placedOnPage.set(bi, lineStart === 0 && rowStart === 0)
        // keepNext: the next block's first part must fit on this page too.
        if (b.keepNext && bi + 1 < blocks.length && !first) {
          const nb = blocks[bi + 1]
          const firstPartBottom = firstPart(nb)
          if (!fits(firstPartBottom, notesUpTo(nb, -Infinity, firstPartBottom))) {
            const j = rewindKeepNext(bi)
            if (j !== null) { pageNotes = pageNotes.filter(n => n.block < j); doBreak('block', blocks[j].pos, blocks[j].top - blocks[j].marginTop); placedOnPage.clear(); bi = j; resetPart(); continue }
          }
        }
        bi++; resetPart(); continue
      }

      // ----- does not fit -----
      if (b.kind === 'paragraph' && b.lines && !b.keepLines) {
        const lines = b.lines()
        if (lines.length > 1) {
          const n = lines.length - lineStart
          let k = 0
          while (k < n) {
            const ln = lines[lineStart + k]
            if (!fits(ln.bottom, notesUpTo(b, pageTop, ln.bottom))) break
            k++
          }
          if (k >= n) { // all lines fit but the block's padding/border doesn't: treat as fitting
            for (const nt of notesUpTo(b, pageTop, b.bottom)) pageNotes.push({ note: nt, block: bi })
            bi++; resetPart(); continue
          }
          if (b.widowControl !== false) {
            if (lineStart === 0 && k === 1 && n > 1) k = 0
            if (n - k === 1 && n >= 2) { k = n - 2; if (k < 1 || (lineStart === 0 && k < 2)) k = 0 }
          }
          const atTop = lineStart > 0 || first
          if (k === 0 && atTop) k = 1 // a single line taller than the page: force progress
          if (k === 0) {
            const j = rewindKeepNext(bi) ?? bi
            pageNotes = pageNotes.filter(nt => nt.block < j)
            doBreak('block', blocks[j].pos, blocks[j].top - blocks[j].marginTop); placedOnPage.clear(); bi = j; resetPart(); continue
          }
          if (lineStart + k < lines.length) {
            const next = lines[lineStart + k]
            for (const nt of notesUpTo(b, pageTop, next.top)) pageNotes.push({ note: nt, block: bi })
            doBreak('line', next.pos, next.top); placedOnPage.clear()
            lineStart += k
            continue
          }
        }
      }
      if (b.kind === 'table' && b.rows) {
        const rows = b.rows()
        if (rows.length > 1) {
          const headerCount = countHeader(rows)
          const n = rows.length - rowStart
          let k = 0
          while (k < n && fits(rows[rowStart + k].bottom, notesUpTo(b, pageTop, rows[rowStart + k].bottom))) k++
          if (rowStart === 0 && k <= headerCount && headerCount < rows.length) k = 0
          if (k >= n) { bi++; resetPart(); continue }
          const atTop = rowStart > 0 || first
          if (k === 0 && atTop) k = 1
          if (k === 0) {
            const j = rewindKeepNext(bi) ?? bi
            pageNotes = pageNotes.filter(nt => nt.block < j)
            doBreak('block', blocks[j].pos, blocks[j].top - blocks[j].marginTop); placedOnPage.clear(); bi = j; resetPart(); continue
          }
          const next = rows[rowStart + k]
          const repeat = headerCount > 0 && rowStart + k > headerCount - 1
            ? { tablePos: b.pos, rowPositions: rows.slice(0, headerCount).map(r => r.pos), height: rows[headerCount - 1].bottom - rows[0].top }
            : null
          for (const nt of notesUpTo(b, pageTop, next.top)) pageNotes.push({ note: nt, block: bi })
          doBreak('row', next.pos, next.top, repeat); placedOnPage.clear()
          rowStart += k
          continue
        }
      }
      if (!first && lineStart === 0 && rowStart === 0) {
        const j = rewindKeepNext(bi) ?? bi
        pageNotes = pageNotes.filter(nt => nt.block < j)
        doBreak('block', blocks[j].pos, blocks[j].top - blocks[j].marginTop); placedOnPage.clear(); bi = j; resetPart(); continue
      }
      // First on the page and unsplittable: let it overflow.
      for (const nt of notesUpTo(b, -Infinity, b.bottom)) pageNotes.push({ note: nt, block: bi })
      bi++; resetPart()
    }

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
    /** Earliest block index to move to the next page so keepNext chains stay together (null = none). */
    function rewindKeepNext(i: number): number | null {
      let j = i
      while (j - 1 >= 0 && blocks[j - 1].keepNext && placedOnPage.get(j - 1) && blocks[j - 1].top - blocks[j - 1].marginTop > pageTop + EPS) j--
      if (j === i) return blocks[i].top - blocks[i].marginTop > pageTop + EPS ? i : null
      return j
    }

    // ----- section end -----
    const last = blocks[blocks.length - 1]
    const endY = last.bottom + last.marginBottom + (sec.trailingHeight ?? 0)
    const nextSec = input.sections[si + 1]
    const nextContinuous = !!nextSec && nextSec.breakType === 'continuous' && sectionsGeomEqual(nextSec.geometry, g)
    if (nextContinuous) {
      const end: PlannedBreak & { usedHeight?: number } = { kind: 'sectionEnd', pos: sec.pos + sec.size - 1, section: si, pageBefore: null, pageAfter: null, fill: 0, blankPages: [], repeatHeader: null, height: 0, gapAfter: 0 }
      end.usedHeight = endY - pageTop
      breaks.push(end)
    } else {
      const before = page!
      const fill = finishPage(endY)
      const isLast = si === input.sections.length - 1
      const gapAfter = isLast ? 0 : gap
      breaks.push({ kind: 'sectionEnd', pos: sec.pos + sec.size - 1, section: si, pageBefore: before.index, pageAfter: null, fill: fill + (sec.trailingHeight ?? 0), blankPages: [], repeatHeader: null, height: fill + (sec.trailingHeight ?? 0) + before.notesHeight + before.bottomZone + gapAfter, gapAfter })
    }
  }
  return { pages, breaks }
}

function countHeader(rows: PlanRow[]): number { let c = 0; while (c < rows.length && rows[c].header) c++; return c }

/** 1-based physical page containing `pos` (binary search over page start positions). */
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
