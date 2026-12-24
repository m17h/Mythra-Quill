import { describe, expect, it } from 'vitest'
import { applyVariant, cellsOf, CHART_VARIANTS, colName, copyCells, dataOf, deleteCols, deleteRows, insertCol, insertRow, pasteCells, transpose, variantOf } from './chartSheet'
import { colorFilter } from '../editor/picture'
import { bordersOnPage, pageBordersSvg, pageClip } from '../editor/layout/pageBorders'
import { boxBorders } from '@core/commands/appearance'

describe('chart data sheet', () => {
  const cells = [['', 'North', 'South'], ['Q1', '1', '2'], ['Q2', '3', '4']]
  it('reads and writes the sheet, counting cells that are not numbers', () => {
    const d = dataOf(cells)!; expect(d).toEqual({ categories: ['Q1', 'Q2'], series: [{ name: 'North', values: [1, 3] }, { name: 'South', values: [2, 4] }], bad: 0 }); expect(cellsOf(d)).toEqual(cells)
    expect(dataOf([['', 'A'], ['x', 'oops']])!.bad).toBe(1); expect(dataOf([['', 'A']])).toBeNull()
  })
  it('pastes a block from Excel and grows', () => {
    const r = pasteCells(cells, 2, 1, '1,200\t$5\r\n12%\t-3\r\n'); expect(r).toMatchObject({ rows: 2, cols: 2 }); expect(r.cells).toHaveLength(4)
    expect(dataOf(r.cells)!.series[0].values.slice(0, 2)).toEqual([1, 1200]); expect(cells[2][1]).toBe('3')
  })
  it('edits rows and columns, transposes and copies', () => {
    expect(insertRow(cells, 1)).toHaveLength(4); expect(deleteRows(cells, 1, 2)).toHaveLength(1); expect(insertCol(cells, 1)[0]).toEqual(['', '', 'North', 'South']); expect(deleteCols(cells, 1, 1)[1]).toEqual(['Q1', '2'])
    expect(transpose(transpose(cells))).toEqual(cells); expect(copyCells(cells, 1, 0, 2, 1)).toBe('Q1\t1\nQ2\t3'); expect([0, 25, 26, 702].map(colName)).toEqual(['A', 'Z', 'AA', 'AAA'])
  })
  it('recognises each chart type it sets and keeps other options', () => {
    for (const v of CHART_VARIANTS) { const r = applyVariant(v.id, { xTitle: 'X', grouping: 'percentStacked' }, 3); expect(variantOf(r.type, r.options), v.id).toBe(v.id); expect(r.options.xTitle).toBe('X') }
  })
})
describe('picture and page drawing', () => {
  it('draws brightness and contrast as Word does', () => {
    expect(colorFilter({ brightness: 120 })).toContain('slope="1" intercept="0.2"'); expect(colorFilter({ contrast: 50 })).toContain('slope="0.5" intercept="0.25"'); expect(colorFilter({ contrast: 150 })).toContain('slope="2" intercept="-0.5"'); expect(colorFilter({})).toBe('')
  })
  it('clips objects only where they leave the paper', () => {
    const page = { width: 800, height: 1000 }; expect(pageClip(10, 10, 100, 100, page)).toBeUndefined(); expect(pageClip(-20, 10, 100, 100, page)).toMatch(/inset\(.*20px/)
  })
  it('puts borders on the chosen pages', () => {
    const b = boxBorders('double', 3, '#ff0000', { display: 'firstPage' }); expect([0, 1].map(p => bordersOnPage(b, p))).toEqual([true, false]); expect([0, 1].map(p => bordersOnPage({ ...b, display: 'notFirstPage' }, p))).toEqual([false, true]); expect(bordersOnPage(null, 0)).toBe(false)
    expect(pageBordersSvg(b, { width: 800, height: 1000, marginLeft: 96, marginRight: 96, textTop: 96, textBottom: 904 } as never)).toContain('#ff0000')
  })
})
