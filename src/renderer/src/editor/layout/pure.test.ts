import { describe, expect, it } from 'vitest'
import { schema } from '@core/model/schema'
import { createDocument } from '@core/model/document'
import { defaultStyleSheet } from '@core/model/styles'
import { listLabelLayout, noteLabel, noteNumbers, resolveHeaderFooter } from './pure'
import { nextTabStop, tabWidth } from './tabs'
import { chartSvg, contrastText, niceTicks, shapeSvg } from './chart'
import { cellContext, cellCss, effectiveParagraph, lineHeightCss, paragraphRender, spacing } from './props'

const P = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] })

describe('header/footer resolution', () => {
  it('inherits missing variants from previous sections (Link to Previous)', () => {
    const secs = [{ headers: { default: [P('A')] }, footers: {} }, { headers: {}, footers: { default: [P('F')] } }, { headers: { first: [P('C1')] }, footers: {} }]
    expect(resolveHeaderFooter(secs, 1, 'headers', 'default')).toEqual({ blocks: [P('A')], source: 0 })
    expect(resolveHeaderFooter(secs, 2, 'headers', 'default').source).toBe(0)
    expect(resolveHeaderFooter(secs, 2, 'headers', 'first')).toEqual({ blocks: [P('C1')], source: 2 })
    expect(resolveHeaderFooter(secs, 1, 'headers', 'first')).toEqual({ blocks: null, source: -1 })
    expect(resolveHeaderFooter(secs, 2, 'footers', 'default').source).toBe(1)
  })
})

describe('note numbering', () => {
  it('numbers footnotes and endnotes separately in document order', () => {
    const fn = (id: string, kind = 'footnote') => schema.nodes.footnote.create({ id, kind })
    const doc = createDocument([schema.nodes.paragraph.create(null, [schema.text('a'), fn('f1'), schema.text('b'), fn('e1', 'endnote'), fn('f2')])])
    const nums = [...noteNumbers(doc).values()].map(n => `${n.kind}:${n.number}:${n.id}`)
    expect(nums).toEqual(['footnote:1:f1', 'endnote:1:e1', 'footnote:2:f2'])
    expect(noteLabel(4, 'endnote')).toBe('iv')
    expect(noteLabel(4, 'footnote')).toBe('4')
  })
})

describe('list label layout', () => {
  it('uses the hanging indent as label box for tab suffix', () => {
    expect(listLabelLayout({ hanging: 18, suffix: 'tab' })).toEqual({ minWidth: 18, textAlign: 'left', suffix: 'tab', paddingRight: 0 })
    expect(listLabelLayout({ hanging: 18, suffix: 'space' }).minWidth).toBe(0)
    expect(listLabelLayout({ hanging: 18, align: 'right', suffix: 'tab' }).textAlign).toBe('right')
  })
})

describe('tab stops', () => {
  it('uses default stops after the last custom stop', () => {
    expect(nextTabStop(10, [], 36).pos).toBe(36)
    expect(nextTabStop(36, [], 36).pos).toBe(72)
    expect(nextTabStop(10, [{ pos: 100, align: 'left', leader: 'none' }], 36).pos).toBe(100)
    // defaults to the left of a custom stop are cleared
    expect(nextTabStop(110, [{ pos: 100, align: 'left', leader: 'none' }], 36).pos).toBe(144)
  })
  it('honours alignment, leaders and hanging indents', () => {
    const s = nextTabStop(0, [{ pos: 468, align: 'right', leader: 'dot' }], 36)
    expect(s).toMatchObject({ pos: 468, align: 'right', leader: 'dot' })
    expect(tabWidth(100, s, 50)).toBe(318)
    expect(tabWidth(100, { pos: 300, align: 'center', leader: 'none' }, 40)).toBe(180)
    expect(tabWidth(100, { pos: 300, align: 'decimal', leader: 'none' }, 40, 25)).toBe(175)
    expect(tabWidth(400, { pos: 300, align: 'left', leader: 'none' }, 0)).toBe(0)
    // hanging indent acts as the first tab stop of the first line
    expect(nextTabStop(0, [], 36, { indentLeft: 18, hanging: true, firstLine: true }).pos).toBe(18)
    expect(nextTabStop(0, [], 36, { indentLeft: 18, hanging: true, firstLine: false }).pos).toBe(36)
    expect(nextTabStop(0, [{ pos: 50, align: 'clear', leader: 'none' }], 36).pos).toBe(36)
  })
})

describe('effective paragraph formatting', () => {
  const sheet = defaultStyleSheet()
  it('resolves style chain + direct attrs', () => {
    const eff = effectiveParagraph(sheet, { styleId: 'Heading1', align: 'center' })
    expect(eff.para.align).toBe('center')
    expect(eff.para.keepNext).toBe(true)
    expect(eff.run.fontSize).toBe(20)
    expect(effectiveParagraph(sheet, { styleId: 'Normal', spaceAfter: 0 }).para.spaceAfter).toBe(0)
  })
  it('list levels override style indents, direct attrs override levels', () => {
    const label = { label: '1.', numId: 'decimal', numLevel: 0, level: { format: 'decimal' as const, text: '%1.', start: 1, indent: 36, hanging: 18 } }
    const eff = effectiveParagraph(sheet, { styleId: 'ListParagraph' }, label)
    expect(eff.para.indentLeft).toBe(36)
    expect(eff.para.indentFirstLine).toBe(-18)
    expect(effectiveParagraph(sheet, { styleId: 'ListParagraph', indentLeft: 72 }, label).para.indentLeft).toBe(72)
  })
  it('contextual spacing removes space between same-style paragraphs', () => {
    const eff = effectiveParagraph(sheet, { styleId: 'ListParagraph' })
    expect(spacing(eff.para, 'ListParagraph', { prevStyleId: 'ListParagraph', nextStyleId: 'Normal' })).toEqual({ before: 0, after: 8 })
    expect(spacing(eff.para, 'ListParagraph', { nextStyleId: 'ListParagraph' }).after).toBe(0)
  })
  it('renders line spacing rules and spacing as padding', () => {
    expect(lineHeightCss({ lineSpacing: 2, lineRule: 'auto' })).toBe('2.4')
    expect(lineHeightCss({ lineSpacing: 14, lineRule: 'exact' })).toBe('14pt')
    expect(lineHeightCss({ lineSpacing: 14, lineRule: 'atLeast' })).toContain('max(')
    const r = paragraphRender(effectiveParagraph(sheet, { styleId: 'Normal' }), 'Normal')
    expect(r.spacing).toBe('pad')
    expect(r.style).toContain('padding-bottom:8pt')
    expect(r.marginBottom).toBeCloseTo(8 * 96 / 72)
    const shaded = paragraphRender(effectiveParagraph(sheet, { styleId: 'Normal', shading: '#eeeeee' }), 'Normal')
    expect(shaded.spacing).toBe('margin')
  })
  it('table style conditional formatting (header row, banding)', () => {
    const attrs = { styleId: 'GridTable4Accent1', look: { firstRow: true, bandedRows: true } }
    const head = cellContext(sheet, attrs, 0, 0, 3, 2)
    const row1 = cellContext(sheet, attrs, 1, 0, 3, 2)
    const row2 = cellContext(sheet, attrs, 2, 0, 3, 2)
    expect(head.headerRow).toBe(true)
    expect(row1.band).toBe(true)
    expect(row2.band).toBe(false)
    expect(cellCss(head, {}, { top: true, bottom: false, left: true, right: false })).toContain('background-color:#156082')
    const eff = effectiveParagraph(sheet, { styleId: 'Normal' }, null, head)
    expect(eff.run.color).toBe('#ffffff')
    expect(eff.run.bold).toBe(true)
    expect(effectiveParagraph(sheet, { styleId: 'Normal' }, null, row1).para.spaceAfter).toBe(0)
  })
})

describe('charts and shapes', () => {
  it('computes nice ticks', () => {
    expect(niceTicks(0, 9)).toEqual([0, 2, 4, 6, 8, 10])
    expect(niceTicks(0, 0)).toEqual([0, 1])
  })
  it('renders every chart type as SVG', () => {
    for (const chartType of ['column', 'bar', 'line', 'pie', 'area', 'scatter']) {
      const svg = chartSvg({ chartType, title: 'T <x>', categories: ['A', 'B'], series: [{ name: 'S1', values: [1, 3] }, { name: 'S2', values: [2, -1] }] }, 300, 200)
      expect(svg.startsWith('<svg')).toBe(true)
      expect(svg).toContain('T &lt;x&gt;')
    }
    expect(chartSvg({ chartType: 'pie', series: [{ values: [1, 1] }], categories: ['a', 'b'] }, 200, 200)).toContain('<path')
  })
  it('renders shapes', () => {
    expect(shapeSvg({ kind: 'ellipse', fill: '#ff0000' }, 100, 50)).toContain('<ellipse')
    expect(shapeSvg({ kind: 'arrow' }, 100, 50)).toContain('<polygon')
    expect(contrastText('#000000')).toBe('#ffffff')
    expect(contrastText('#ffffff')).toBe('#000000')
  })
})
