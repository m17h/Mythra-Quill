import { describe, expect, it } from 'vitest'
import { planPages, segmentOfPos, type PageGeometry, type PlanBlock, type PlanSection, type PlanCell } from './plan'

const G: PageGeometry = { width: 816, height: 1056, marginTop: 96, marginBottom: 96, marginLeft: 96, marginRight: 96, headerDist: 48, footerDist: 48 }
const CONTENT = 864
const TWO = [{ x: 0, width: 300 }, { x: 324, width: 300 }]

function paras(count: number, lines: number, lineH = 20, after = 0, startPos = 1, before = 0): PlanBlock[] {
  const out: PlanBlock[] = []
  let y = 0, pos = startPos
  for (let i = 0; i < count; i++) {
    const top = y + before, bottom = top + lines * lineH
    const ls = Array.from({ length: lines }, (_, k) => ({ top: top + k * lineH, bottom: top + (k + 1) * lineH, pos: pos + 1 + k * 10 }))
    out.push({ pos, kind: 'paragraph', top, bottom, marginTop: before, marginBottom: after, lines: () => ls, widowControl: true })
    y = bottom + after
    pos += lines * 10 + 2
  }
  return out
}
const section = (blocks: PlanBlock[], extra: Partial<PlanSection> = {}): PlanSection => ({ pos: 0, size: 100000, geometry: G, breakType: 'nextPage', titlePage: false, pageNumberStart: null, blocks, headerHeight: () => 0, footerHeight: () => 0, ...extra })
const plan = (sections: PlanSection[]) => planPages({ sections, evenAndOddHeaders: false, gap: 24 })
const inner = (p: ReturnType<typeof plan>) => p.breaks.filter(b => b.kind !== 'sectionStart' && b.kind !== 'sectionEnd')

describe('planPages: columns', () => {
  it('flows column -> column -> page with relative shifts', () => {
    const blocks = paras(100, 1, 40) // 4000px of 40px lines; 21 per column
    const p = plan([section(blocks, { columns: TWO })])
    // 42 lines per page -> 3 pages
    expect(p.pages).toHaveLength(3)
    const segs = p.segments.filter(s => s.page === 0)
    expect(segs.map(s => s.column)).toEqual([0, 1])
    expect(segs[1].startPos).toBe(blocks[21].pos)
    expect(segs[1].shiftX).toBe(324)
    expect(segs[1].shiftY).toBe(-(21 * 40))
    // page break after column 2 (block 42) with a negative fill: the stacked second column is pulled back
    const b = inner(p)[0]
    expect(b.pos).toBe(blocks[42].pos)
    expect(b.fill).toBeCloseTo(CONTENT - 42 * 40)
    // next page starts at stride: V(page1) = V(page0) + 864 + 96 + 24 + 96
    expect(p.pages[1].vTop - p.pages[0].vTop).toBeCloseTo(864 + 96 + 24 + 96)
    // visual of the block at page 2 top = its flow + K
    const seg2 = segmentOfPos(p.segments, blocks[42].pos)!
    expect(blocks[42].top + seg2.dy).toBeCloseTo(p.pages[1].vTop)
  })

  it('splits paragraphs between columns at a line boundary', () => {
    const blocks = paras(1, 60, 20) // 1200px; 43 lines per column
    const p = plan([section(blocks, { columns: TWO })])
    expect(p.pages).toHaveLength(1)
    const lines = blocks[0].lines!()
    const s1 = p.segments.find(s => s.column === 1)!
    expect(s1.startPos).toBe(lines[43].pos)
    expect(s1.shiftY).toBe(-(43 * 20))
    expect(inner(p)).toHaveLength(0)
  })

  it('honours column breaks (and acts as a page break in one-column sections)', () => {
    const blocks = paras(4, 1, 20)
    blocks[1].columnBreakAfter = true
    const p = plan([section(blocks, { columns: TWO })])
    const s1 = p.segments.find(s => s.column === 1)!
    expect(s1.startPos).toBe(blocks[2].pos)
    const one = plan([section(paras(4, 1, 20).map((b, i) => i === 1 ? { ...b, columnBreakAfter: true } : b))])
    expect(one.pages).toHaveLength(2)
  })

  it('column break inside a paragraph', () => {
    const blocks = paras(1, 4, 20)
    const ls = blocks[0].lines!().map((l, i) => i === 2 ? { ...l, columnBreakBefore: true } : l)
    blocks[0] = { ...blocks[0], lines: () => ls, hasColumnBreak: true }
    const p = plan([section(blocks, { columns: TWO })])
    expect(p.segments.find(s => s.column === 1)!.startPos).toBe(ls[2].pos)
  })

  it('balances columns before a continuous section break', () => {
    const s1 = section(paras(10, 1, 20), { columns: TWO })
    const s2 = section(paras(1, 1, 20, 0, 900), { pos: 800, breakType: 'continuous' })
    const p = plan([s1, s2])
    expect(p.pages).toHaveLength(1)
    const c1 = p.segments.find(s => s.section === 0 && s.column === 1)!
    // 10 lines balanced as 5 + 5
    expect(c1.startPos).toBe(s1.blocks[5].pos)
    const end = p.breaks.find(b => b.kind === 'sectionEnd' && b.section === 0)!
    // flow end = 200, columns used 100 -> pull the next section up by 100
    expect(end.height).toBeCloseTo(-100)
    // the next section continues at local 100
    const s2seg = p.segments.find(s => s.section === 1)!
    expect(s2seg.base).toBeCloseTo(100)
  })

  it('continuous section switching to two columns mid-page', () => {
    const s1 = section(paras(10, 1, 20))
    const s2 = section(paras(80, 1, 20, 0, 900), { pos: 800, breakType: 'continuous', columns: TWO })
    const p = plan([s1, s2])
    // s2 starts at local 200: each column holds (864-200)/20 = 33 lines on page 1
    const c1 = p.segments.find(s => s.section === 1 && s.column === 1 && s.page === 0)!
    expect(c1.startPos).toBe(s2.blocks[33].pos)
    expect(c1.base).toBeCloseTo(200)
    expect(p.pages).toHaveLength(2)
  })
})

describe('planPages: vertical alignment, spacing', () => {
  it('centers content vertically on the page', () => {
    const p = plan([section(paras(2, 1, 32), { vAlign: 'center' })])
    const start = p.breaks.find(b => b.kind === 'sectionStart')!
    expect(start.vOffset).toBeCloseTo((CONTENT - 64) / 2)
    expect(start.height).toBeCloseTo(96 + (CONTENT - 64) / 2)
    const end = p.breaks.find(b => b.kind === 'sectionEnd')!
    expect(end.fill).toBeCloseTo((CONTENT - 64) / 2)
  })

  it('bottom-aligns and justifies', () => {
    const b = plan([section(paras(2, 1, 32), { vAlign: 'bottom' })])
    expect(b.breaks.find(x => x.kind === 'sectionStart')!.vOffset).toBeCloseTo(CONTENT - 64)
    const j = plan([section(paras(3, 1, 32), { vAlign: 'both' })])
    const vs = j.breaks.filter(x => x.kind === 'vspace')
    expect(vs).toHaveLength(2)
    expect(vs[0].height).toBeCloseTo((CONTENT - 96) / 2)
    expect(j.breaks.find(x => x.kind === 'sectionEnd')!.fill).toBeCloseTo(0)
  })

  it('suppresses space before at the top of a page after a natural break', () => {
    const blocks = paras(30, 1, 40, 0, 1, 12) // each paragraph: 12 before + 40
    const p = plan([section(blocks)])
    const b = inner(p)[0]
    // 16 * 52 = 832 fits, 17th would end at 884
    expect(b.pos).toBe(blocks[16].pos)
    expect(b.skip).toBe(12)
    // natural break: K grows by fill + zones - skip
    expect(b.height).toBeCloseTo(b.fill + 96 + 24 + 96 - 12)
    // pageBreakBefore keeps it
    const forced = paras(3, 1, 40, 0, 1, 12)
    forced[1].pageBreakBefore = true
    expect(inner(plan([section(forced)]))[0].skip).toBeUndefined()
  })
})

describe('planPages: table rows split across pages', () => {
  function tallRow(lines: number, lineH = 20): PlanBlock {
    const cellLines = Array.from({ length: lines }, (_, k) => ({ top: 5 + k * lineH, bottom: 5 + (k + 1) * lineH, pos: 10 + k * 3 }))
    const short = [{ top: 5, bottom: 25, pos: 1000 }]
    const cells: PlanCell[] = [{ lines: cellLines, bottom: 5 + lines * lineH + 5 }, { lines: short, bottom: 30 }]
    const rows = [{ top: 0, bottom: 10 + lines * lineH, pos: 2, header: false, cells: () => cells }]
    return { pos: 1, kind: 'table', top: 0, bottom: 10 + lines * lineH, marginTop: 0, marginBottom: 0, rows: () => rows }
  }
  it('splits a row taller than the page inside its cells', () => {
    const t = tallRow(100) // 2010px
    const p = plan([section([t])])
    const cells = inner(p).filter(b => b.kind === 'cell')
    expect(p.pages).toHaveLength(3)
    expect(cells).toHaveLength(2)
    // first page: lines with bottom <= 864 -> (864-5)/20 = 42 lines
    const first = cells[0].cells!
    expect(first).toHaveLength(1) // the short cell does not break
    expect(first[0].pos).toBe(10 + 42 * 3)
    expect(first[0].fill).toBeCloseTo(864 - (5 + 42 * 20))
    expect(first[0].height).toBeCloseTo(first[0].fill + 96 + 24 + 96)
    // the net height is assigned to the last cell break of the row
    expect(cells[0].height).toBe(0)
    expect(cells[1].height).not.toBe(0)
  })
  it('splits a tall row that follows a header row instead of leaving the header alone', () => {
    const t = tallRow(100)
    const header = { top: 0, bottom: 30, pos: 1, header: true }
    const shiftRow = (r: ReturnType<NonNullable<PlanBlock['rows']>>[number]) => ({ ...r, top: r.top + 30, bottom: r.bottom + 30, cells: () => r.cells!().map(c => ({ bottom: c.bottom + 30, lines: c.lines.map(l => ({ ...l, top: l.top + 30, bottom: l.bottom + 30 })) })) })
    const rows = [header, ...t.rows!().map(shiftRow)]
    const p = plan([section([{ ...t, bottom: t.bottom + 30, rows: () => rows }])])
    const first = inner(p)[0]
    expect(first.kind).toBe('cell')
    expect(first.pageBefore).toBe(0)
    expect(first.repeatHeader?.rowPositions).toEqual([1])
  })
  it('moves the row after one that only overflows by its padding to the next page', () => {
    // Row 0 "fits" (only its bottom padding crosses the page end), so the table continues mid-page.
    const row = (top: number, bottom: number, pos: number, line: [number, number]) => ({ top, bottom, pos, header: false, cells: () => [{ lines: [{ top: line[0], bottom: line[1], pos: pos + 2 }], bottom }] })
    const rows = [row(0, 868, 2, [840, 860]), row(868, 898, 20, [873, 893]), row(898, 928, 40, [903, 923])]
    const p = plan([section([{ pos: 1, kind: 'table', top: 0, bottom: 928, marginTop: 0, marginBottom: 0, rows: () => rows }])])
    expect(p.pages).toHaveLength(2)
    expect(inner(p).map(b => [b.kind, b.pos])).toEqual([['row', 20]])
  })
  it('lets one-line cells taller than the page overflow', () => {
    const cells = [{ lines: [{ top: 5, bottom: 1500, pos: 5 }], bottom: 1505 }]
    const rows = [{ top: 0, bottom: 1510, pos: 2, header: false, cells: () => cells }, { top: 1510, bottom: 1530, pos: 30, header: false, cells: () => [{ lines: [{ top: 1512, bottom: 1528, pos: 32 }], bottom: 1530 }] }]
    const p = plan([section([{ pos: 1, kind: 'table', top: 0, bottom: 1530, marginTop: 0, marginBottom: 0, rows: () => rows }])])
    expect(inner(p).map(b => b.pos)).toEqual([30])
  })
  it('keeps cantSplit rows together', () => {
    const t = tallRow(30)
    const filler: PlanBlock = { pos: 0, kind: 'other', top: 0, bottom: 500, marginTop: 0, marginBottom: 0 }
    const shift = (cant: boolean): PlanBlock => ({ ...t, top: 500, bottom: 500 + t.bottom, rows: () => t.rows!().map(r => ({ ...r, top: r.top + 500, bottom: r.bottom + 500, cantSplit: cant, cells: () => r.cells!().map(c => ({ bottom: c.bottom + 500, lines: c.lines.map(l => ({ ...l, top: l.top + 500, bottom: l.bottom + 500 })) })) })) })
    expect(inner(plan([section([filler, shift(true)])]))[0].kind).toBe('block')
    expect(inner(plan([section([filler, shift(false)])]))[0].kind).toBe('cell')
  })
})

describe('planPages: endnotes', () => {
  it('splits endnotes across extra pages', () => {
    const blocks = paras(1, 30, 20) // 600px
    const items = Array.from({ length: 10 }, (_, i) => ({ id: `e${i}`, height: 100 }))
    const p = plan([section(blocks, { trailing: { items, separator: 20 } })])
    expect(p.pages).toHaveLength(2)
    // 600 + 20 + 2 * 100 = 820 <= 864
    expect(p.pages[0].endnotes).toEqual(['e0', 'e1'])
    expect(p.pages[1].endnotes).toHaveLength(8)
    const end = p.breaks.find(b => b.kind === 'sectionEnd')!
    expect(end.trailingPages).toEqual([1])
    expect(end.height).toBeCloseTo(end.fill + 96 + 24 + 96 + 864 + 96)
  })
})
