/** Data sheet of the chart editor (PURE): text cells, first row = series names, first column = categories. */
import { formatNumber, parseGrid, parseNumber } from '@core/model/chartData'
import type { ChartSeries } from '@core/model/chartData'
import type { ChartOptions } from '@core/model/schema'

export type Cells = string[][]
export interface SheetData { categories: string[]; series: ChartSeries[] }
export const colName = (c: number): string => c < 26 ? String.fromCharCode(65 + c) : colName(Math.floor(c / 26) - 1) + String.fromCharCode(65 + c % 26)
export const cellsOf = (d: SheetData): Cells => [['', ...d.series.map(s => s.name)], ...d.categories.map((c, r) => [c, ...d.series.map(s => s.values[r] === undefined ? '' : formatNumber(s.values[r]))])]
/** Rows and columns in use, counted to the last cell with content. */
export function extent(cells: Cells): { rows: number; cols: number } {
  let rows = 0, cols = 0
  cells.forEach((row, r) => row.forEach((v, c) => { if (v.trim()) { rows = Math.max(rows, r + 1); cols = Math.max(cols, c + 1) } }))
  return { rows, cols }
}
/** Chart data of the sheet; null without at least one series and one category. */
export function dataOf(cells: Cells): (SheetData & { bad: number }) | null {
  const { rows, cols } = extent(cells); if (rows < 2 || cols < 2) return null
  let bad = 0
  const at = (r: number, c: number) => cells[r]?.[c] ?? '', value = (s: string) => { if (!s.trim()) return 0; const n = parseNumber(s); if (Number.isFinite(n)) return n; bad++; return 0 }
  return { categories: Array.from({ length: rows - 1 }, (_, r) => at(r + 1, 0)), series: Array.from({ length: cols - 1 }, (_, c) => ({ name: at(0, c + 1) || `Series ${c + 1}`, values: Array.from({ length: rows - 1 }, (_x, r) => value(at(r + 1, c + 1))) })), bad }
}
export function setCells(cells: Cells, r: number, c: number, block: string[][]): Cells {
  const out = cells.map(row => [...row])
  block.forEach((line, i) => line.forEach((v, j) => { while (out.length <= r + i) out.push([]); const row = out[r + i]; while (row.length <= c + j) row.push(''); row[c + j] = v }))
  return out
}
/** Paste from Excel, a table or CSV. */
export function pasteCells(cells: Cells, r: number, c: number, text: string): { cells: Cells; rows: number; cols: number } {
  const grid = parseGrid(text.replace(/\r?\n$/, '')), block = grid.slice(0, 5000).map(row => row.slice(0, 100).map(v => v.trim())); if (!block.length) block.push([''])
  return { cells: setCells(cells, r, c, block), rows: block.length, cols: Math.max(1, ...block.map(b => b.length)) }
}
export const insertRow = (cells: Cells, r: number): Cells => [...cells.slice(0, r), [], ...cells.slice(r)]
export const deleteRows = (cells: Cells, a: number, b: number): Cells => cells.filter((_, i) => i < a || i > b)
export const insertCol = (cells: Cells, c: number): Cells => cells.map(row => row.length > c ? [...row.slice(0, c), '', ...row.slice(c)] : row)
export const deleteCols = (cells: Cells, a: number, b: number): Cells => cells.map(row => row.filter((_, i) => i < a || i > b))
export function transpose(cells: Cells): Cells { const { rows, cols } = extent(cells); return Array.from({ length: cols }, (_, c) => Array.from({ length: rows }, (_x, r) => cells[r]?.[c] ?? '')) }
export const copyCells = (cells: Cells, r1: number, c1: number, r2: number, c2: number): string => Array.from({ length: r2 - r1 + 1 }, (_, r) => Array.from({ length: c2 - c1 + 1 }, (_x, c) => { const v = cells[r1 + r]?.[c1 + c] ?? ''; return /[\t\n"]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v }).join('\t')).join('\n')
/** Parse a pasted TSV/CSV block (first row = series names, first column = categories). */
export function parseChartGrid(text: string): SheetData | null {
  const d = dataOf(parseGrid(text.replace(/^(\r?\n)+/, '').replace(/\s+$/, '')).map(r => r.map(c => c.trim())))
  return d && { categories: d.categories, series: d.series }
}

export interface ChartVariant { id: string; label: string; type: string; options: ChartOptions }
export const CHART_VARIANTS: ChartVariant[] = [
  { id: 'column', label: 'Clustered Column', type: 'column', options: {} }, { id: 'columnStacked', label: 'Stacked Column', type: 'column', options: { grouping: 'stacked' } }, { id: 'columnPercent', label: '100% Stacked Column', type: 'column', options: { grouping: 'percentStacked' } },
  { id: 'bar', label: 'Clustered Bar', type: 'bar', options: {} }, { id: 'barStacked', label: 'Stacked Bar', type: 'bar', options: { grouping: 'stacked' } }, { id: 'barPercent', label: '100% Stacked Bar', type: 'bar', options: { grouping: 'percentStacked' } },
  { id: 'line', label: 'Line', type: 'line', options: { markers: false } }, { id: 'lineMarkers', label: 'Line with Markers', type: 'line', options: { markers: true } }, { id: 'lineSmooth', label: 'Smooth Line', type: 'line', options: { markers: false, smooth: true } },
  { id: 'pie', label: 'Pie', type: 'pie', options: {} }, { id: 'doughnut', label: 'Doughnut', type: 'doughnut', options: {} },
  { id: 'area', label: 'Area', type: 'area', options: {} }, { id: 'areaStacked', label: 'Stacked Area', type: 'area', options: { grouping: 'stacked' } }, { id: 'areaPercent', label: '100% Stacked Area', type: 'area', options: { grouping: 'percentStacked' } },
  { id: 'scatter', label: 'Scatter', type: 'scatter', options: {} }, { id: 'combo', label: 'Combo: Columns and Line', type: 'column', options: { seriesOptions: [] } }, { id: 'comboSecondary', label: 'Combo with Secondary Axis', type: 'column', options: { seriesOptions: [] } }
]
const VARIANT_KEYS = ['grouping', 'markers', 'smooth'] as const
export function variantOf(type: string, o: ChartOptions): string {
  if (type === 'column' && o.seriesOptions?.some(s => s?.type === 'line' || s?.type === 'area')) return o.seriesOptions.some(s => s?.secondary) ? 'comboSecondary' : 'combo'
  const g = o.grouping === 'stacked' ? 'Stacked' : o.grouping === 'percentStacked' ? 'Percent' : ''
  return type === 'line' ? o.smooth ? 'lineSmooth' : o.markers === false ? 'line' : 'lineMarkers' : ['column', 'bar', 'area'].includes(type) ? type + g : type
}
/** Switch the chart type; titles, colours and labels stay. A combo draws the last series as a line. */
export function applyVariant(id: string, o: ChartOptions, series: number): { type: string; options: ChartOptions } {
  const v = CHART_VARIANTS.find(x => x.id === id) ?? CHART_VARIANTS[0], options: ChartOptions = { ...o }
  for (const k of VARIANT_KEYS) delete options[k]
  Object.assign(options, v.options)
  const keep = Array.from({ length: Math.max(series, o.seriesOptions?.length ?? 0) }, (_, i) => { const { type: _t, secondary: _s, ...rest } = o.seriesOptions?.[i] ?? {}; return rest })
  options.seriesOptions = id.startsWith('combo') ? keep.map((s, i) => i === series - 1 ? { ...s, type: 'line' as const, ...(id === 'comboSecondary' ? { secondary: true } : {}) } : s) : keep
  if (!options.seriesOptions.some(s => Object.keys(s).length)) delete options.seriesOptions
  return { type: v.type, options }
}
