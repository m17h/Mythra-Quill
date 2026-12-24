/** Chart data helpers shared by the editor, dialogs and .docx (PURE). */
import type { ChartOptions } from './schema'
export const CHART_KINDS = ['column', 'bar', 'line', 'area', 'pie', 'doughnut', 'scatter'] as const
export type ChartKind = typeof CHART_KINDS[number]
export interface ChartSeries { name: string; values: number[] }
export const canStack = (type: string): boolean => ['column', 'bar', 'area', 'line'].includes(type)
export const isRound = (type: string): boolean => type === 'pie' || type === 'doughnut'
export const seriesColor = (o: ChartOptions | null | undefined, i: number, palette: string[]): string => o?.seriesOptions?.[i]?.color || (o?.colors?.length ? o.colors : palette)[i % (o?.colors?.length || palette.length)]
/** Drawing type of a series: combo charts mix columns, lines and areas. */
export function seriesType(type: string, o: ChartOptions | null | undefined, i: number): string { const t = o?.seriesOptions?.[i]?.type; return t && ['column', 'line', 'area'].includes(type) ? t : type }
export const isSecondary = (type: string, o: ChartOptions | null | undefined, i: number): boolean => !!o?.seriesOptions?.[i]?.secondary && ['column', 'line', 'area'].includes(type)

/** Excel-style number formats used on charts: General, 0.0, #,##0, 0%, $#,##0.00, "text" ... */
export function formatNumber(v: number, format = 'General'): string {
  if (!Number.isFinite(v)) return ''
  const sections = format.split(';'), f = v < 0 && sections[1] ? sections[1] : sections[0]
  if (!f || /^general$/i.test(f)) return String(Math.round(v * 1e6) / 1e6)
  const m = /[#0?][#0?,]*(?:\.[0#?]+)?/.exec(f.replace(/"[^"]*"/g, s => '\u0001'.repeat(s.length))); if (!m) return f.replace(/"/g, '')
  const body = m[0], percent = /%/.test(f), scale = /,+$/.exec(body.split('.')[0])?.[0].length ?? 0, n = Math.abs(v) * (percent ? 100 : 1) / 1000 ** scale
  const frac = body.split('.')[1] ?? '', min = (frac.match(/0/g) ?? []).length, whole = body.split('.')[0].replace(/,+$/, '')
  let [a, b = ''] = n.toFixed(frac.length).split('.'); while (b.length > min && b.endsWith('0')) b = b.slice(0, -1)
  a = a.padStart((whole.match(/0/g) ?? []).length, '0'); if (whole.includes(',')) a = a.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  const clean = (s: string) => s.replace(/\[[^\]]*\]/g, '').replace(/["\\_*]/g, '')
  return (v < 0 && !sections[1] ? '-' : '') + clean(f.slice(0, m.index)) + a + (b ? '.' + b : '') + clean(f.slice(m.index + body.length))
}
/** Least-squares line through (x, y); null with fewer than two points. */
export function linearTrend(xs: number[], ys: number[]): { slope: number; intercept: number } | null {
  const n = Math.min(xs.length, ys.length); if (n < 2) return null
  const mx = xs.slice(0, n).reduce((a, b) => a + b, 0) / n, my = ys.slice(0, n).reduce((a, b) => a + b, 0) / n; let num = 0, den = 0
  for (let i = 0; i < n; i++) { num += (xs[i] - mx) * (ys[i] - my); den += (xs[i] - mx) ** 2 }
  return den ? { slope: num / den, intercept: my - num / den * mx } : null
}
/** Rows of a clipboard or CSV grid (tabs win over commas; quoted cells supported). */
export function parseGrid(text: string): string[][] {
  const sep = text.includes('\t') ? '\t' : /;/.test(text) && !/,/.test(text) ? ';' : ',', rows: string[][] = []; let row: string[] = [], cell = '', quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++ } else quoted = false } else cell += c; continue }
    if (c === '"' && !cell) quoted = true
    else if (c === sep) { row.push(cell); cell = '' }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = '' }
    else cell += c
  }
  if (cell || row.length) { row.push(cell); rows.push(row) }
  return rows
}
/** A typed or pasted number: "1,234.5", "$20", "15%", "(3)". NaN when it is not one. */
export function parseNumber(s: string): number {
  const t = s.trim(); if (!t) return NaN
  const negative = /^\(.*\)$/.test(t), body = t.replace(/[()\s$€£¥\u00a0]/g, ''), percent = body.endsWith('%'), n = Number((percent ? body.slice(0, -1) : body).replace(/,(?=\d{3}(\D|$))/g, ''))
  return (negative ? -1 : 1) * n / (percent ? 100 : 1)
}
export function checkChartOptions(o: ChartOptions | null | undefined): void {
  if (o === null || o === undefined) return
  const hex = (c: unknown) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c), bad = (m: string) => { throw new Error(`Invalid chart options: ${m}`) }
  if (typeof o !== 'object' || Array.isArray(o)) bad('expected an object')
  if (o.grouping && !['clustered', 'stacked', 'percentStacked'].includes(o.grouping)) bad('grouping')
  if (o.colors && (!Array.isArray(o.colors) || o.colors.length > 100 || !o.colors.every(hex))) bad('colors must be #rrggbb')
  if (o.legendPosition && !['right', 'bottom', 'top', 'left'].includes(o.legendPosition)) bad('legendPosition')
  if (o.dataLabels && !['none', 'value', 'percent', 'category'].includes(o.dataLabels)) bad('dataLabels')
  for (const k of ['xTitle', 'yTitle', 'y2Title', 'numberFormat'] as const) if (o[k] !== undefined && (typeof o[k] !== 'string' || o[k]!.length > 500)) bad(k)
  for (const [k, lo, hi] of [['holeSize', 10, 90], ['gapWidth', 0, 500], ['overlap', -100, 100]] as const) if (o[k] !== undefined && !(typeof o[k] === 'number' && o[k]! >= lo && o[k]! <= hi)) bad(`${k} must be ${lo}-${hi}`)
  for (const k of ['yMin', 'yMax'] as const) if (o[k] !== undefined && o[k] !== null && !Number.isFinite(o[k])) bad(k)
  if (o.seriesOptions && (!Array.isArray(o.seriesOptions) || o.seriesOptions.length > 100 || o.seriesOptions.some(s => s && ((s.type && !['column', 'line', 'area'].includes(s.type)) || (s.color && !hex(s.color)))))) bad('seriesOptions')
}
