import { describe, expect, it } from 'vitest'
import { pageIndexOfPos, pageVariant, planPages, type PageGeometry, type PlanBlock, type PlanSection } from './plan'

const G: PageGeometry = { width: 816, height: 1056, marginTop: 96, marginBottom: 96, marginLeft: 96, marginRight: 96, headerDist: 48, footerDist: 48 }
const CONTENT = 1056 - 192 // 864

/** Paragraph blocks of `lines` lines each (lineH px), stacked with `gap` spacing after. */
function paras(count: number, lines: number, lineH = 20, after = 10, startPos = 1): PlanBlock[] {
  const out: PlanBlock[] = []
  let y = 0, pos = startPos
  for (let i = 0; i < count; i++) {
    const top = y, bottom = y + lines * lineH
    const ls = Array.from({ length: lines }, (_, k) => ({ top: top + k * lineH, bottom: top + (k + 1) * lineH, pos: pos + 1 + k * 10 }))
    out.push({ pos, kind: 'paragraph', top, bottom, marginTop: 0, marginBottom: after, lines: () => ls, widowControl: true })
    y = bottom + after
    pos += lines * 10 + 2
  }
  return out
}
function section(blocks: PlanBlock[], extra: Partial<PlanSection> = {}): PlanSection {
  return { pos: 0, size: 100000, geometry: G, breakType: 'nextPage', titlePage: false, pageNumberStart: null, blocks, headerHeight: () => 0, footerHeight: () => 0, ...extra }
}
const plan = (sections: PlanSection[], evenOdd = false) => planPages({ sections, evenAndOddHeaders: evenOdd, gap: 24 })
const breaksOf = (p: ReturnType<typeof plan>) => p.breaks.filter(b => b.kind !== 'sectionStart' && b.kind !== 'sectionEnd')

describe('planPages', () => {
  it('fits everything on one page when short', () => {
    const p = plan([section(paras(3, 2))])
    expect(p.pages).toHaveLength(1)
    expect(breaksOf(p)).toHaveLength(0)
    const end = p.breaks.find(b => b.kind === 'sectionEnd')!
    // last block bottom = 2*(40+10)+40 = 140, + after 10 -> fill = 864 - 150
    expect(end.fill).toBeCloseTo(CONTENT - 150)
    expect(end.height).toBeCloseTo(CONTENT - 150 + 96)
  })

  it('moves whole blocks to the next page when a paragraph cannot split', () => {
    const blocks = paras(30, 1, 40, 0) // 30 lines of 40px -> 21 per page (840 <= 864)
    const p = plan([section(blocks)])
    expect(p.pages).toHaveLength(2)
    const b = breaksOf(p)[0]
    expect(b.kind).toBe('block')
    expect(b.pos).toBe(blocks[21].pos)
    expect(b.fill).toBeCloseTo(CONTENT - 840)
    expect(b.height).toBeCloseTo(CONTENT - 840 + 96 + 24 + 96)
  })

  it('splits a long paragraph at a line boundary', () => {
    const blocks = paras(1, 60, 20, 0) // 1200px tall
    const p = plan([section(blocks)])
    const b = breaksOf(p)[0]
    expect(b.kind).toBe('line')
    // 864/20 = 43 lines fit
    expect(b.pos).toBe(blocks[0].lines!()[43].pos)
    expect(p.pages).toHaveLength(2)
  })

  it('applies widow control (never leaves one line at the top of a page)', () => {
    // first block takes 820px, second paragraph has 3 lines of 20 -> only 2 fit, 1 would be a widow
    const first: PlanBlock = { pos: 1, kind: 'other', top: 0, bottom: 820, marginTop: 0, marginBottom: 0 }
    const ls = [0, 1, 2].map(k => ({ top: 820 + k * 20, bottom: 840 + k * 20, pos: 100 + k }))
    const second: PlanBlock = { pos: 99, kind: 'paragraph', top: 820, bottom: 880, marginTop: 0, marginBottom: 0, lines: () => ls, widowControl: true }
    const p = plan([section([first, second])])
    const b = breaksOf(p)[0]
    // 2 lines fit (860 <= 864) but 1 would be a widow -> k = n-2 = 1 -> orphan (first line alone) -> move paragraph
    expect(b.kind).toBe('block')
    expect(b.pos).toBe(99)
  })

  it('keepLines moves the paragraph instead of splitting', () => {
    const first: PlanBlock = { pos: 1, kind: 'other', top: 0, bottom: 700, marginTop: 0, marginBottom: 0 }
    const ls = Array.from({ length: 10 }, (_, k) => ({ top: 700 + k * 20, bottom: 720 + k * 20, pos: 100 + k }))
    const second: PlanBlock = { pos: 99, kind: 'paragraph', top: 700, bottom: 900, marginTop: 0, marginBottom: 0, lines: () => ls, keepLines: true }
    const b = breaksOf(plan([section([first, second])]))[0]
    expect(b.kind).toBe('block')
    expect(b.pos).toBe(99)
  })

  it('keepNext pulls a heading to the next page with its paragraph', () => {
    const filler: PlanBlock = { pos: 1, kind: 'other', top: 0, bottom: 800, marginTop: 0, marginBottom: 0 }
    const heading: PlanBlock = { pos: 50, kind: 'paragraph', top: 800, bottom: 830, marginTop: 0, marginBottom: 0, keepNext: true, lines: () => [{ top: 800, bottom: 830, pos: 51 }] }
    const body: PlanBlock = { pos: 60, kind: 'other', top: 830, bottom: 900, marginTop: 0, marginBottom: 0 }
    const b = breaksOf(plan([section([filler, heading, body])]))[0]
    expect(b.pos).toBe(50)
  })

  it('honours pageBreakBefore and page_break nodes', () => {
    const a: PlanBlock = { pos: 1, kind: 'other', top: 0, bottom: 50, marginTop: 0, marginBottom: 0 }
    const b: PlanBlock = { pos: 10, kind: 'other', top: 50, bottom: 100, marginTop: 0, marginBottom: 0, pageBreakBefore: true }
    const pb: PlanBlock = { pos: 20, kind: 'pageBreak', top: 100, bottom: 100, marginTop: 0, marginBottom: 0 }
    const c: PlanBlock = { pos: 21, kind: 'other', top: 100, bottom: 150, marginTop: 0, marginBottom: 0 }
    const p = plan([section([a, b, pb, c])])
    expect(breaksOf(p).map(x => x.pos)).toEqual([10, 21])
    expect(p.pages).toHaveLength(3)
  })

  it('splits tables between rows and repeats header rows', () => {
    const rows = Array.from({ length: 50 }, (_, r) => ({ top: r * 30, bottom: (r + 1) * 30, pos: 2 + r * 5, header: r === 0 }))
    const table: PlanBlock = { pos: 1, kind: 'table', top: 0, bottom: 1500, marginTop: 0, marginBottom: 0, rows: () => rows }
    const p = plan([section([table])])
    const bs = breaksOf(p)
    expect(bs[0].kind).toBe('row')
    expect(bs[0].pos).toBe(rows[28].pos) // 28*30 = 840 fits, 870 does not
    expect(bs[0].repeatHeader).toEqual({ tablePos: 1, rowPositions: [2], height: 30 })
    expect(bs[0].height).toBeCloseTo(CONTENT - 840 + 96 + 24 + 96 + 30)
    // the repeated header consumes space on page 2: 864 - 30 = 834 -> 27 more rows (28..54 -> only 22 left)
    expect(p.pages).toHaveLength(2)
  })

  it('reserves footnote space on the page that references them', () => {
    const blocks = paras(1, 60, 20, 0)
    blocks[0].notes = [{ id: 'n1', y: 30, height: 100 }]
    const p = plan([section(blocks, { noteSeparator: 14 })])
    const b = breaksOf(p)[0]
    // available: 864 - 114 = 750 -> 37 lines
    expect(b.pos).toBe(blocks[0].lines!()[37].pos)
    expect(p.pages[0].notes).toEqual(['n1'])
    expect(p.pages[0].notesHeight).toBe(114)
    expect(b.height).toBeCloseTo(b.fill + 114 + 96 + 24 + 96)
  })

  it('uses taller header/footer zones when content exceeds the margin', () => {
    const p = plan([section(paras(1, 1), { headerHeight: () => 80, footerHeight: () => 20 })])
    expect(p.pages[0].topZone).toBe(48 + 80)
    expect(p.pages[0].bottomZone).toBe(96)
    expect(p.pages[0].contentHeight).toBe(1056 - 128 - 96)
  })

  it('numbers pages across sections, restarts and inserts blank pages for oddPage', () => {
    const s1 = section(paras(1, 1))
    const s2 = section(paras(1, 1, 20, 0, 500), { pos: 400, breakType: 'oddPage' })
    const s3 = section(paras(1, 1, 20, 0, 900), { pos: 800, breakType: 'nextPage', pageNumberStart: 10 })
    const p = plan([s1, s2, s3])
    // page 1 (s1), blank page 2, page 3 (s2 odd), page 10 (s3)
    expect(p.pages.map(x => x.number)).toEqual([1, 2, 3, 10])
    expect(p.pages[1].blank).toBe(true)
    const end1 = p.breaks.find(b => b.kind === 'sectionEnd' && b.section === 0)!
    expect(end1.blankPages).toEqual([1])
  })

  it('continuous sections share the page', () => {
    const s1 = section(paras(2, 2))
    const s2 = section(paras(2, 2, 20, 10, 500), { pos: 400, breakType: 'continuous' })
    const p = plan([s1, s2])
    expect(p.pages).toHaveLength(1)
    const ends = p.breaks.filter(b => b.kind === 'sectionEnd')
    expect(ends[0].height).toBe(0)
    expect(ends[1].fill).toBeCloseTo(CONTENT - 200) // each section uses 2 x (40 + 10)
  })

  it('first/even header variants', () => {
    expect(pageVariant(0, 1, true, false)).toBe('first')
    expect(pageVariant(1, 2, true, true)).toBe('even')
    expect(pageVariant(2, 3, true, true)).toBe('default')
    expect(pageVariant(0, 1, false, false)).toBe('default')
  })

  it('pageIndexOfPos finds the page containing a position', () => {
    const p = plan([section(paras(30, 1, 40, 0))])
    expect(pageIndexOfPos(p.pages, 1)).toBe(0)
    expect(pageIndexOfPos(p.pages, p.pages[1].startPos)).toBe(1)
    expect(pageIndexOfPos(p.pages, p.pages[1].startPos - 1)).toBe(0)
    expect(pageIndexOfPos([], 5)).toBeNull()
  })
})
