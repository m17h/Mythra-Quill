/**
 * Pure helpers for Layout > Columns (presets, per-column widths like Word's Columns dialog) and
 * Layout > Line Numbers. Points everywhere. No DOM.
 */
import type { ColumnsDef, LineNumbering, SectionAttrs } from '@core/model/schema'

export type ColumnPreset = 'one' | 'two' | 'three' | 'left' | 'right'
export interface Col { width: number; space: number }
/** Word's minimum column width (0.5"). */
export const MIN_COL = 36
export const DEFAULT_SPACE = 36

export function textWidthOf(sec: Pick<SectionAttrs, 'pageWidth' | 'margins'>): number {
  return sec.pageWidth - sec.margins.left - sec.margins.right - (sec.margins.gutter ?? 0)
}

/** Equal columns filling `textWidth`. */
export function equalCols(count: number, space: number, textWidth: number): Col[] {
  const n = Math.max(1, Math.round(count))
  const w = (textWidth - space * (n - 1)) / n
  return Array.from({ length: n }, (_, i) => ({ width: w, space: i < n - 1 ? space : 0 }))
}

/** The columns definition of a preset (Left/Right = Word's 1/3 + 2/3 layouts). */
export function presetColumns(preset: ColumnPreset, textWidth: number): ColumnsDef {
  const count = preset === 'one' ? 1 : preset === 'three' ? 3 : 2
  if (preset === 'left' || preset === 'right') {
    const avail = textWidth - DEFAULT_SPACE
    const widths = preset === 'left' ? [avail / 3, (avail * 2) / 3] : [(avail * 2) / 3, avail / 3]
    return { count: 2, space: DEFAULT_SPACE, separator: false, equalWidth: false, cols: widths.map((width, i) => ({ width, space: i === 0 ? DEFAULT_SPACE : 0 })) }
  }
  return { count, space: DEFAULT_SPACE, separator: false, equalWidth: true, cols: null }
}

/** Per-column widths of a definition (explicit cols, or derived equal widths). */
export function colsOf(c: ColumnsDef, textWidth: number): Col[] {
  if (c.equalWidth === false && c.cols && c.cols.length === c.count) return c.cols.map((x, i) => ({ width: x.width, space: i < c.count - 1 ? x.space : 0 }))
  return equalCols(c.count, c.space, textWidth)
}

/** Which preset (if any) a definition matches — drives the checked item in the Columns menu. */
export function presetOf(c: ColumnsDef | undefined | null, textWidth: number): ColumnPreset | null {
  if (!c || c.count <= 1) return 'one'
  if (c.equalWidth !== false || !c.cols) return c.count === 2 ? 'two' : c.count === 3 ? 'three' : null
  if (c.count !== 2) return null
  const [a, b] = c.cols
  const tol = Math.max(2, textWidth * 0.02)
  const avail = a.width + b.width
  if (Math.abs(a.width - avail / 3) < tol) return 'left'
  if (Math.abs(b.width - avail / 3) < tol) return 'right'
  return null
}

/**
 * Change one column's width or spacing (Word behaviour): the total stays equal to the text width, so the
 * difference is absorbed by the last column (or the one before it when editing the last). Values are
 * clamped so no column drops below MIN_COL. Returns a new array.
 */
export function resizeCol(cols: Col[], index: number, field: 'width' | 'space', value: number, textWidth: number): Col[] {
  const next = cols.map(c => ({ ...c }))
  if (!next[index] || next.length < 2) return next
  const absorb = index === next.length - 1 ? next.length - 2 : next.length - 1
  if (field === 'space' && index === next.length - 1) return next
  const othersFixed = next.reduce((sum, c, i) => sum + (i === absorb ? 0 : c.width) + (i < next.length - 1 ? c.space : 0), 0)
  const current = field === 'width' ? next[index].width : next[index].space
  // Room the changed value may take while leaving the absorbing column at least MIN_COL.
  const maxValue = current + (textWidth - othersFixed - MIN_COL)
  const v = Math.max(field === 'width' ? MIN_COL : 0, Math.min(value, maxValue))
  next[index][field] = v
  const used = next.reduce((sum, c, i) => sum + (i === absorb ? 0 : c.width) + (i < next.length - 1 ? c.space : 0), 0)
  next[absorb].width = Math.max(MIN_COL, textWidth - used)
  return next
}

/** Build the ColumnsDef the dialog applies. */
export function columnsDef(count: number, equal: boolean, cols: Col[], space: number, separator: boolean): ColumnsDef {
  const n = Math.max(1, Math.round(count))
  if (n === 1) return { count: 1, space, separator: false, equalWidth: true, cols: null }
  if (equal) return { count: n, space, separator, equalWidth: true, cols: null }
  return { count: n, space: cols[0]?.space ?? space, separator, equalWidth: false, cols: cols.slice(0, n).map((c, i) => ({ width: c.width, space: i < n - 1 ? c.space : 0 })) }
}

/** Validation message for the dialog (null when OK). */
export function columnsProblem(count: number, cols: Col[], textWidth: number): string | null {
  if (!Number.isInteger(count) || count < 1 || count > 12) return 'The number of columns must be between 1 and 12.'
  if (count > 1 && cols.some(c => c.width < MIN_COL - 0.01)) return 'Columns must be at least 0.5" wide. Reduce the number of columns or the spacing.'
  const total = cols.reduce((s, c, i) => s + c.width + (i < cols.length - 1 ? c.space : 0), 0)
  if (count > 1 && total > textWidth + 1) return 'The columns do not fit on the page. Reduce the spacing or the number of columns.'
  return null
}

// ---------------------------------------------------------------------------
// Line numbers
// ---------------------------------------------------------------------------
export type LineNumberMode = 'none' | 'continuous' | 'newPage' | 'newSection'
export const DEFAULT_LINE_NUMBERS: LineNumbering = { countBy: 1, start: 1, distance: 0, restart: 'newPage' }

export function lineNumberMode(ln: LineNumbering | null | undefined): LineNumberMode {
  if (!ln) return 'none'
  return ln.restart === 'continuous' ? 'continuous' : ln.restart === 'newSection' ? 'newSection' : 'newPage'
}
/** Menu choice -> new value, keeping the current start/count-by/distance. */
export function withLineNumberMode(current: LineNumbering | null | undefined, mode: LineNumberMode): LineNumbering | null {
  if (mode === 'none') return null
  const base = current ?? DEFAULT_LINE_NUMBERS
  return { countBy: Math.max(1, base.countBy || 1), start: Math.max(1, base.start || 1), distance: Math.max(0, base.distance || 0), restart: mode }
}
