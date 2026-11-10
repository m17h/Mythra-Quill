import { describe, expect, it, afterEach } from 'vitest'
import { defaultStyleSheet } from '@core/model/styles'
import { applyRunOff, effectiveParagraph, lineFactor, lineHeightCss, paragraphRender, runCss, runOffCss, setLineFactorResolver } from './props'
import { describeFormatChange, sectionColumns, authorColor } from './pure'
import { lineNumberLabels, type NumberLine } from './lineNumbers'

const sheet = defaultStyleSheet()

describe('section columns', () => {
  it('lays out equal columns with spacing', () => {
    expect(sectionColumns({ count: 2, space: 36, separator: false }, 468)).toEqual([{ x: 0, width: 216 }, { x: 252, width: 216 }])
    expect(sectionColumns({ count: 1, space: 36, separator: false }, 468)).toEqual([{ x: 0, width: 468 }])
    expect(sectionColumns(null, 400)).toEqual([{ x: 0, width: 400 }])
  })
  it('uses explicit widths for unequal columns (scaled to px)', () => {
    const cols = sectionColumns({ count: 2, space: 36, separator: false, equalWidth: false, cols: [{ width: 144, space: 18 }, { width: 306, space: 0 }] }, 624, 4 / 3)
    expect(cols[0]).toEqual({ x: 0, width: 192 })
    expect(cols[1].x).toBeCloseTo((144 + 18) * 4 / 3)
    expect(cols[1].width).toBeCloseTo(408)
  })
})

describe('line height from font metrics', () => {
  afterEach(() => setLineFactorResolver(null))
  it('falls back to 1.2 and uses the resolver for auto spacing', () => {
    expect(lineHeightCss({ lineSpacing: 2, lineRule: 'auto' })).toBe('2.4')
    setLineFactorResolver(f => f === 'Calibri' ? 1.2207 : f === 'Times New Roman' ? 1.15 : 0)
    expect(lineFactor('Calibri')).toBeCloseTo(1.2207)
    expect(lineHeightCss({ lineSpacing: 1, lineRule: 'auto' }, 'Times New Roman')).toBe('1.15')
    expect(lineHeightCss({ lineSpacing: 1.5, lineRule: 'auto' }, 'Calibri')).toBe('1.831')
    // unknown / failed measurement -> fallback
    expect(lineHeightCss({ lineSpacing: 1, lineRule: 'auto' }, 'Nope')).toBe('1.2')
    // exact / at least keep their rules
    expect(lineHeightCss({ lineSpacing: 14, lineRule: 'exact' }, 'Calibri')).toBe('14pt')
    expect(lineHeightCss({ lineSpacing: 14, lineRule: 'atLeast' }, 'Calibri')).toBe('max(1.221em, 14pt)')
  })
})

describe('paragraph spacing (Word adds space after + space before)', () => {
  it('compensates margin collapsing between shaded/bordered paragraphs', () => {
    const eff = effectiveParagraph(sheet, { styleId: 'Normal', shading: '#eeeeee', spaceBefore: 6, spaceAfter: 12 })
    const r = paragraphRender(eff, 'Normal', { collapseWith: 12 })
    expect(r.spacing).toBe('margin')
    expect(r.style).toContain('margin-top:18pt')
    expect(r.marginTop).toBeCloseTo(18 * 96 / 72)
    // unshaded paragraphs use padding (no collapsing at all)
    const plain = paragraphRender(effectiveParagraph(sheet, { styleId: 'Normal', spaceBefore: 6 }), 'Normal', { collapseWith: 12 })
    expect(plain.style).toContain('padding-top:6pt')
  })
  it('lets the column width adjust the right indent through a CSS variable', () => {
    const r = paragraphRender(effectiveParagraph(sheet, { styleId: 'Normal', indentRight: 10 }), 'Normal')
    expect(r.style).toContain('margin-right:calc(10pt + var(--q-col-dr, 0px))')
  })
})

describe('run_off', () => {
  it('forces style-inherited properties off unless a positive mark is present', () => {
    const base = { bold: true, italic: true, underline: 'single' as const, caps: true }
    expect(applyRunOff(base, ['bold', 'underline'])).toMatchObject({ bold: false, italic: true, underline: 'none', caps: true })
    expect(applyRunOff(base, ['bold'], ['bold']).bold).toBe(true)
    expect(runOffCss(['bold', 'italic', 'caps', 'small_caps', 'vert_align'])).toEqual(['font-weight:400', 'font-style:normal', 'text-transform:none', 'font-variant:normal', 'vertical-align:baseline'])
    expect(runOffCss(['bold'], ['bold'])).toEqual([])
  })
  it('renders vertAlign baseline as normal text', () => {
    expect(runCss({ vertAlign: 'baseline' }).join(';')).not.toContain('vertical-align')
    expect(runCss({ vertAlign: 'subscript' }).join(';')).toContain('vertical-align:sub')
  })
  it('can leave style underline to the runs', () => {
    const eff = effectiveParagraph(sheet, { styleId: 'Normal' })
    const r = paragraphRender({ ...eff, run: { ...eff.run, underline: 'single' } }, 'Normal', { runDecorations: true })
    expect(r.style).not.toContain('text-decoration-line')
  })
})

describe('revision helpers', () => {
  it('describes formatting changes like Word balloons', () => {
    expect(describeFormatChange([], [{ type: 'bold' }])).toBe('Formatted: Bold')
    expect(describeFormatChange([{ type: 'italic' }], [{ type: 'bold' }])).toBe('Formatted: Bold, Not Italic')
    expect(describeFormatChange([{ type: 'font_size', attrs: { size: 11 } }], [{ type: 'font_size', attrs: { size: 14 } }])).toBe('Formatted: Font: 14 pt')
    expect(authorColor('Alice')).toBe(authorColor('Alice'))
  })
})

describe('line numbers', () => {
  const L = (n: number, page = 0, suppressed = false): NumberLine => ({ pos: n, top: n * 20, bottom: n * 20 + 20, page, suppressed })
  it('counts by N, skips suppressed paragraphs, restarts per page', () => {
    const lines = [L(1), L(2), L(3, 0, true), L(4), L(5), L(6, 1), L(7, 1)]
    const every = lineNumberLabels(lines, { countBy: 1, start: 1, distance: 18, restart: 'continuous' }, null)
    expect(every.labels.map(l => l.number)).toEqual([1, 2, 3, 4, 5, 6])
    expect(every.labels.map(l => l.pos)).toEqual([1, 2, 4, 5, 6, 7])
    const by2 = lineNumberLabels(lines, { countBy: 2, start: 1, distance: 18, restart: 'continuous' }, null)
    expect(by2.labels.map(l => l.number)).toEqual([2, 4, 6])
    const perPage = lineNumberLabels(lines, { countBy: 1, start: 1, distance: 18, restart: 'newPage' }, null)
    expect(perPage.labels.map(l => l.number)).toEqual([1, 2, 3, 4, 1, 2])
    const cont = lineNumberLabels([L(1), L(2)], { countBy: 1, start: 1, distance: 18, restart: 'continuous' }, 10)
    expect(cont.labels.map(l => l.number)).toEqual([11, 12])
    const fresh = lineNumberLabels([L(1)], { countBy: 1, start: 5, distance: 18, restart: 'newSection' }, 10)
    expect(fresh.labels[0].number).toBe(5)
  })
})
