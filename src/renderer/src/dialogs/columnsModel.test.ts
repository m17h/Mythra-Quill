import { describe, expect, it } from 'vitest'
import { MIN_COL, colsOf, columnsDef, columnsProblem, equalCols, lineNumberMode, presetColumns, presetOf, resizeCol, withLineNumberMode } from './columnsModel'

const TW = 468 // 8.5" page, 1" margins
const total = (cols: { width: number; space: number }[]) => cols.reduce((s, c, i) => s + c.width + (i < cols.length - 1 ? c.space : 0), 0)

describe('columns model', () => {
  it('equal columns fill the text width', () => {
    const c = equalCols(3, 36, TW)
    expect(c).toHaveLength(3)
    expect(c[0].width).toBeCloseTo(132)
    expect(total(c)).toBeCloseTo(TW)
    expect(c[2].space).toBe(0)
  })
  it('presets round-trip through presetOf (Left/Right are the 1/3 + 2/3 layouts)', () => {
    for (const p of ['one', 'two', 'three', 'left', 'right'] as const) expect(presetOf(presetColumns(p, TW), TW)).toBe(p)
    const left = presetColumns('left', TW)
    expect(left.equalWidth).toBe(false)
    expect(left.cols![0].width).toBeCloseTo((TW - 36) / 3)
    expect(total(colsOf(left, TW))).toBeCloseTo(TW)
    expect(presetOf({ count: 4, space: 18, separator: false }, TW)).toBeNull()
  })
  it('resizing a column keeps the total and the minimum width (absorbed by the last column)', () => {
    const c = resizeCol(equalCols(3, 36, TW), 0, 'width', 200, TW)
    expect(c[0].width).toBe(200)
    expect(total(c)).toBeCloseTo(TW)
    const huge = resizeCol(equalCols(3, 36, TW), 0, 'width', 5000, TW)
    expect(Math.min(...huge.map(x => x.width))).toBeGreaterThanOrEqual(MIN_COL)
    expect(total(huge)).toBeCloseTo(TW)
    const last = resizeCol(equalCols(2, 36, TW), 1, 'width', 100, TW)
    expect(last[1].width).toBe(100)
    expect(total(last)).toBeCloseTo(TW)
    const sp = resizeCol(equalCols(2, 36, TW), 0, 'space', 72, TW)
    expect(sp[0].space).toBe(72)
    expect(total(sp)).toBeCloseTo(TW)
  })
  it('builds definitions and validates', () => {
    expect(columnsDef(1, true, [], 36, true)).toEqual({ count: 1, space: 36, separator: false, equalWidth: true, cols: null })
    const d = columnsDef(2, false, [{ width: 100, space: 20 }, { width: 348, space: 99 }], 36, true)
    expect(d.cols).toEqual([{ width: 100, space: 20 }, { width: 348, space: 0 }])
    expect(columnsProblem(13, [], TW)).toMatch(/between 1 and 12/)
    expect(columnsProblem(2, [{ width: 20, space: 0 }, { width: 448, space: 0 }], TW)).toMatch(/0.5/)
    expect(columnsProblem(2, equalCols(2, 36, TW), TW)).toBeNull()
  })
  it('line numbering modes keep start / count-by / distance', () => {
    expect(lineNumberMode(null)).toBe('none')
    const v = withLineNumberMode({ countBy: 5, start: 3, distance: 18, restart: 'newPage' }, 'continuous')
    expect(v).toEqual({ countBy: 5, start: 3, distance: 18, restart: 'continuous' })
    expect(lineNumberMode(v)).toBe('continuous')
    expect(withLineNumberMode(v, 'none')).toBeNull()
    expect(withLineNumberMode(null, 'newSection')).toEqual({ countBy: 1, start: 1, distance: 0, restart: 'newSection' })
    expect(withLineNumberMode({ countBy: 1, start: 0, distance: 0, restart: 'newPage' }, 'newPage')!.start).toBe(1)
  })
})
