/** Chart drawing (PURE: returns SVG markup). Geometry follows Word's defaults so both apps show the same chart. */
import type { ChartOptions } from '@core/model/schema'
import { canStack, formatNumber, isRound, isSecondary, linearTrend, seriesColor, seriesType } from '@core/model/chartData'
import { textWidth, wrapText } from '@core/model/svg'

export const PALETTE = ['#156082', '#e97132', '#196b24', '#0f9ed5', '#a02b93', '#4ea72e', '#7f7f7f', '#c00000']
export interface ChartAttrs { chartType?: string; title?: string; categories?: unknown[]; series?: { name?: string; values?: unknown[] }[]; width?: number; height?: number; legend?: boolean; options?: ChartOptions | null }
const esc = (s: unknown): string => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
const num = (v: unknown): number => { const n = Number(v); return Number.isFinite(n) ? n : 0 }
const f = (n: number): number => Math.round(n * 100) / 100
const FONT = `font-family="Aptos, Calibri, Carlito, 'Segoe UI', 'Helvetica Neue', Arial, sans-serif"`
const LABEL = 11.5, TITLE = 18

/** "Nice" axis ticks covering [min, max]. */
export function niceTicks(min: number, max: number, target = 5): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1]
  if (min === max) { if (min === 0) return [0, 1]; min = Math.min(0, min); max = Math.max(0, max) }
  const raw = (max - min) / Math.max(1, target), mag = Math.pow(10, Math.floor(Math.log10(raw)))
  const step = [1, 2, 2.5, 5, 10].map(k => k * mag).find(s => s >= raw * 0.9999) ?? 10 * mag
  const start = Math.floor(min / step + 1e-9) * step, end = Math.ceil(max / step - 1e-9) * step, out: number[] = []
  for (let v = start; v <= end + step / 2; v += step) out.push(Number((Math.round(v / step) * step).toPrecision(12)))
  return out
}
/** Ticks between user-set limits, or automatic ones where a limit is not set. */
function axisTicks(values: number[], o: { min?: number | null; max?: number | null }, target: number): number[] {
  const lo = o.min ?? Math.min(0, ...values), hi = o.max ?? Math.max(0, ...values, ...(values.some(v => v) ? [] : [1])), auto = niceTicks(lo, hi <= lo ? lo + 1 : hi, target)
  if (o.min == null && o.max == null) return auto
  const top = hi <= lo ? lo + 1 : hi, first = o.min != null ? lo : auto[0], last = o.max != null ? top : auto.at(-1)!
  return [...new Set([first, ...auto.filter(t => t > first && t < last), last])]
}
const contrast = (hex: string) => { const v = parseInt(hex.slice(1), 16) || 0; return 0.299 * (v >> 16) + 0.587 * (v >> 8 & 255) + 0.114 * (v & 255) < 150 ? '#ffffff' : '#404040' }
const text = (x: number, y: number, s: string, size = LABEL, opts: { anchor?: 'start' | 'middle' | 'end'; color?: string; rotate?: number } = {}) => `<text x="${f(x)}" y="${f(y)}"${opts.anchor ? ` text-anchor="${opts.anchor}"` : ''} font-size="${size}" fill="${opts.color ?? '#595959'}" ${FONT}${opts.rotate ? ` transform="rotate(${opts.rotate} ${f(x)} ${f(y)})"` : ''}>${esc(s)}</text>`
const clip = (s: string, w: number, size = LABEL) => { if (textWidth(s, size) <= w) return s; let t = s; while (t.length > 1 && textWidth(t + '…', size) > w) t = t.slice(0, -1); return t.trimEnd() + '…' }

interface Box { l: number; t: number; r: number; b: number }
/** Smooth path through points (Catmull-Rom, as Word's "Smoothed line"). */
function linePath(p: [number, number][], smooth: boolean): string {
  if (!smooth || p.length < 3) return p.map((q, i) => `${i ? 'L' : 'M'}${f(q[0])} ${f(q[1])}`).join('')
  let d = `M${f(p[0][0])} ${f(p[0][1])}`
  for (let i = 0; i < p.length - 1; i++) { const a = p[i - 1] ?? p[i], b = p[i], c = p[i + 1], e = p[i + 2] ?? c; d += `C${f(b[0] + (c[0] - a[0]) / 6)} ${f(b[1] + (c[1] - a[1]) / 6)} ${f(c[0] - (e[0] - b[0]) / 6)} ${f(c[1] - (e[1] - b[1]) / 6)} ${f(c[0])} ${f(c[1])}` }
  return d
}

export function chartSvg(a: ChartAttrs, widthPx: number, heightPx: number): string {
  const type = a.chartType ?? 'column', o = a.options ?? {}, W = Math.max(40, widthPx), H = Math.max(30, heightPx)
  const series = (a.series ?? []).map((s, i) => ({ name: String(s.name ?? `Series ${i + 1}`), values: (s.values ?? []).map(num), color: seriesColor(o, i, PALETTE), type: seriesType(type, o, i), i }))
  const cats = (a.categories ?? []).map(String), n = Math.max(cats.length, ...series.map(s => s.values.length), 0), round = isRound(type)
  const parts: string[] = [`<rect x="0.5" y="0.5" width="${f(W - 1)}" height="${f(H - 1)}" fill="#ffffff" stroke="#d9d9d9"/>`], box: Box = { l: 12, t: 10, r: W - 12, b: H - 10 }
  if (a.title) for (const line of wrapText(String(a.title), box.r - box.l, TITLE).slice(0, 2)) { parts.push(text(W / 2, box.t + TITLE * 0.85, clip(line, box.r - box.l, TITLE), TITLE, { anchor: 'middle', color: '#404040' })); box.t += TITLE * 1.25 }
  if (a.title) box.t += 4
  // ----- legend -----
  const slices = round ? Array.from({ length: n }, (_, i) => ({ name: cats[i] || `Item ${i + 1}`, color: seriesColor({ colors: o.colors }, i, PALETTE), line: false })) : series.map(s => ({ name: s.name, color: s.color, line: s.type === 'line' }))
  if (a.legend !== false && slices.length) {
    const key = (x: number, y: number, it: typeof slices[number], w: number) => (it.line ? `<line x1="${f(x)}" y1="${f(y - 4)}" x2="${f(x + 14)}" y2="${f(y - 4)}" stroke="${esc(it.color)}" stroke-width="3"/>` : `<rect x="${f(x)}" y="${f(y - 8)}" width="8" height="8" fill="${esc(it.color)}"/>`) + text(x + (it.line ? 18 : 12), y, clip(it.name, w))
    const pos = o.legendPosition ?? 'bottom', keyW = (it: typeof slices[number]) => it.line ? 18 : 12
    if (pos === 'left' || pos === 'right') {
      const w = Math.min((box.r - box.l) * 0.34, Math.max(...slices.map(s => textWidth(s.name, LABEL) + keyW(s))) + 4), rows = slices.slice(0, Math.max(1, Math.floor((box.b - box.t) / 17))), x = pos === 'right' ? box.r - w : box.l
      let y = (box.t + box.b) / 2 - rows.length * 17 / 2 + 12; for (const it of rows) { parts.push(key(x, y, it, w - keyW(it))); y += 17 }
      if (pos === 'right') box.r -= w + 12; else box.l += w + 12
    } else {
      const max = box.r - box.l, rows: { it: typeof slices[number]; w: number }[][] = [[]]
      for (const it of slices) { const w = Math.min(max, textWidth(it.name, LABEL) + keyW(it) + 14), used = rows.at(-1)!.reduce((s, r) => s + r.w, 0); if (rows.at(-1)!.length && used + w > max) rows.push([]); rows.at(-1)!.push({ it, w }) }
      const shown = rows.slice(0, 3), h = shown.length * 17; let y = pos === 'top' ? box.t + 11 : box.b - h + 13
      for (const row of shown) { let x = (W - row.reduce((s, r) => s + r.w, 0) + 14) / 2; for (const r of row) { parts.push(key(x, y, r.it, r.w - keyW(r.it) - 12)); x += r.w } y += 17 }
      if (pos === 'top') box.t += h + 6; else box.b -= h + 6
    }
  }
  if (round) drawRound(parts, type, series[0]?.values ?? [], slices, o, box)
  else drawAxes(parts, type, series, cats, n, o, box)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${f(W)}" height="${f(H)}" viewBox="0 0 ${f(W)} ${f(H)}">${parts.join('')}</svg>`
}

function drawRound(parts: string[], type: string, raw: number[], slices: { name: string; color: string }[], o: ChartOptions, box: Box): void {
  const values = raw.map(v => Math.max(0, v)), total = values.reduce((s, v) => s + v, 0), labels = o.dataLabels ?? 'none', outside = labels !== 'none' && type === 'pie'
  const cx = (box.l + box.r) / 2, cy = (box.t + box.b) / 2, rad = Math.max(5, Math.min((box.r - box.l) / 2 - (outside ? 36 : 4), (box.b - box.t) / 2 - (outside ? 16 : 2))), hole = type === 'doughnut' ? rad * (o.holeSize ?? 50) / 100 : 0
  if (total <= 0) { parts.push(`<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(rad)}" fill="#f2f2f2" stroke="#bfbfbf"/>`); return }
  const at = (r: number, t: number) => `${f(cx + r * Math.cos(t))} ${f(cy + r * Math.sin(t))}`; let ang = -Math.PI / 2
  values.forEach((v, i) => {
    if (v <= 0) return
    const sweep = Math.min(v / total * Math.PI * 2, Math.PI * 2 - 1e-4), end = ang + sweep, big = sweep > Math.PI ? 1 : 0, color = slices[i]?.color ?? PALETTE[i % PALETTE.length], mid = ang + sweep / 2
    parts.push(`<path d="M${at(rad, ang)}A${f(rad)} ${f(rad)} 0 ${big} 1 ${at(rad, end)}${hole ? `L${at(hole, end)}A${f(hole)} ${f(hole)} 0 ${big} 0 ${at(hole, ang)}` : `L${f(cx)} ${f(cy)}`}Z" fill="${esc(color)}" stroke="#ffffff" stroke-width="1.5" stroke-linejoin="round"/>`)
    if (labels !== 'none') { const s = labels === 'percent' ? Math.round(v / total * 100) + '%' : labels === 'category' ? slices[i]?.name ?? '' : formatNumber(v, o.numberFormat), r = outside ? rad + 8 : (rad + hole) / 2, x = cx + r * Math.cos(mid), y = cy + r * Math.sin(mid); parts.push(text(x, y + 4, s, LABEL, { anchor: outside ? Math.abs(Math.cos(mid)) < 0.25 ? 'middle' : Math.cos(mid) > 0 ? 'start' : 'end' : 'middle', color: outside ? '#404040' : '#ffffff' })) }
    ang += v / total * Math.PI * 2
  })
}

interface Ser { name: string; values: number[]; color: string; type: string; i: number }
function drawAxes(parts: string[], type: string, series: Ser[], cats: string[], n: number, o: ChartOptions, box: Box): void {
  const horizontal = type === 'bar', scatter = type === 'scatter', grouping = canStack(type) ? o.grouping ?? 'clustered' : 'clustered', stacked = grouping !== 'clustered', percent = grouping === 'percentStacked', labels = o.dataLabels ?? 'none'
  const second = (s: Ser) => isSecondary(type, o, s.i) && !series.every(k => isSecondary(type, o, k.i)), sets = [series.filter(s => !second(s)), series.filter(second)]
  // Running totals: every (axis, drawing type) pair stacks on its own, positive and negative apart.
  const spans = new Map<Ser, [number, number][]>()
  for (const list of sets) for (const t of new Set(list.map(s => s.type))) {
    const same = list.filter(s => s.type === t), pos = Array<number>(n).fill(0), neg = Array<number>(n).fill(0), totals = Array.from({ length: n }, (_, i) => same.reduce((x, s) => x + Math.abs(s.values[i] ?? 0), 0) || 1)
    for (const s of same) spans.set(s, s.values.map((raw, i) => { const v = percent ? raw / totals[i] : raw; if (!stacked) return [0, v]; const acc = v < 0 ? neg : pos, from = acc[i]; acc[i] += v; return [from, acc[i]] }))
  }
  const ends = (list: Ser[]) => list.flatMap(s => spans.get(s)!.flatMap(p => p)), size = horizontal ? box.r - box.l : box.b - box.t, target = Math.max(2, Math.min(8, Math.round(size / (horizontal ? 70 : 36))))
  const ticks = percent && o.yMin == null && o.yMax == null ? [...(series.some(s => s.values.some(v => v < 0)) ? [-1, -0.8, -0.6, -0.4, -0.2] : []), 0, 0.2, 0.4, 0.6, 0.8, 1] : axisTicks(ends(sets[0]), { min: o.yMin, max: o.yMax }, target), ticks2 = sets[1].length ? axisTicks(ends(sets[1]), {}, target) : []
  const label = (v: number) => percent ? Math.round(v * 100) + '%' : formatNumber(v, o.numberFormat), label2 = (v: number) => formatNumber(v), widest = (l: string[]) => Math.max(0, ...l.map(s => textWidth(s, LABEL)))
  // ----- room for axis titles and labels -----
  const p: Box = { ...box }, left = horizontal ? o.xTitle : o.yTitle, below = horizontal ? o.yTitle : o.xTitle
  if (left) { parts.push(text(p.l + 9, (p.t + p.b) / 2, left, LABEL + 1, { anchor: 'middle', rotate: -90 })); p.l += 20 }
  if (sets[1].length && o.y2Title) { parts.push(text(p.r - 4, (p.t + p.b) / 2, o.y2Title, LABEL + 1, { anchor: 'middle', rotate: -90 })); p.r -= 20 }
  if (below) { parts.push(text((p.l + p.r) / 2, p.b - 3, below, LABEL + 1, { anchor: 'middle' })); p.b -= 20 }
  const catW = horizontal ? Math.min((p.r - p.l) * 0.35, widest(cats)) : 0
  p.l += (horizontal ? catW : widest(ticks.map(label))) + 7; p.t += 5; if (sets[1].length) p.r -= widest(ticks2.map(label2)) + 7; else p.r -= 4
  const count = Math.max(1, n), slotW = (p.r - p.l) / count, wrapped = !horizontal && !scatter ? cats.map(c => wrapText(c, Math.max(slotW - 4, 20), LABEL)) : []
  // Long category labels wrap to two lines; when even single words do not fit, only every k-th label is shown.
  const every = horizontal || scatter ? 1 : widest(cats.flatMap(c => c.split(/\s+/))) <= slotW - 3 ? 1 : Math.max(1, Math.ceil((Math.min(96, widest(cats)) + 3) / Math.max(1, slotW))), lines = every > 1 ? 1 : Math.min(2, Math.max(1, ...wrapped.map(l => l.length)))
  p.b -= 6 + 14 * (horizontal || scatter ? 1 : lines)
  const pw = Math.max(10, p.r - p.l), ph = Math.max(10, p.b - p.t), lo = ticks[0], hi = ticks.at(-1)!, lo2 = ticks2[0] ?? 0, hi2 = ticks2.at(-1) ?? 1
  const unit = (v: number, s2: boolean) => { const [a, b] = s2 ? [lo2, hi2] : [lo, hi]; return Math.min(1, Math.max(0, (v - a) / (b - a || 1))) }, vy = (v: number, s2 = false) => p.b - unit(v, s2) * ph, vx = (v: number) => p.l + unit(v, false) * pw
  const major = o.gridlines?.major !== false, slot = (horizontal ? ph : pw) / count
  for (const t of ticks) {
    if (major) parts.push(horizontal ? `<line x1="${f(vx(t))}" y1="${f(p.t)}" x2="${f(vx(t))}" y2="${f(p.b)}" stroke="#e6e6e6"/>` : `<line x1="${f(p.l)}" y1="${f(vy(t))}" x2="${f(p.r)}" y2="${f(vy(t))}" stroke="#e6e6e6"/>`)
    parts.push(horizontal ? text(vx(t), p.b + 15, label(t), LABEL, { anchor: 'middle' }) : text(p.l - 6, vy(t) + 4, label(t), LABEL, { anchor: 'end' }))
  }
  for (const t of ticks2) parts.push(text(p.r + 6, vy(t, true) + 4, label2(t)))
  const xs = scatter ? Array.from({ length: n }, (_, i) => cats[i]?.trim() && Number.isFinite(Number(cats[i])) ? Number(cats[i]) : i + 1) : [], xt = scatter ? niceTicks(Math.min(...xs, 0), Math.max(...xs, 1), Math.max(2, Math.round(pw / 70))) : [], sx = (v: number) => p.l + (v - xt[0]) / (xt.at(-1)! - xt[0] || 1) * pw
  if (o.gridlines?.vertical) for (const x of scatter ? xt.map(sx) : horizontal ? [] : Array.from({ length: n + 1 }, (_, i) => p.l + slot * i)) parts.push(`<line x1="${f(x)}" y1="${f(p.t)}" x2="${f(x)}" y2="${f(p.b)}" stroke="#e6e6e6"/>`)
  if (o.gridlines?.vertical && horizontal) for (let i = 0; i <= n; i++) parts.push(`<line x1="${f(p.l)}" y1="${f(p.t + slot * i)}" x2="${f(p.r)}" y2="${f(p.t + slot * i)}" stroke="#e6e6e6"/>`)
  // Word draws horizontal bars from the bottom up.
  const rowMid = (i: number) => p.b - slot * (i + 0.5), mid = (i: number) => p.l + slot * (i + 0.5)
  if (scatter) for (const t of xt) parts.push(text(sx(t), p.b + 15, formatNumber(t), LABEL, { anchor: 'middle' }))
  else if (horizontal) { const skip = Math.max(1, Math.ceil(13 / slot)); for (let i = 0; i < n; i += skip) parts.push(text(p.l - 6, rowMid(i) + 4, clip(cats[i] ?? String(i + 1), catW + 1), LABEL, { anchor: 'end' })) }
  else for (let i = 0; i < n; i += every) (every > 1 ? [clip(cats[i] ?? '', slot * every - 3)] : wrapped[i]?.length > 2 ? [wrapped[i][0], clip(wrapped[i].slice(1).join(' '), slot - 3)] : wrapped[i] ?? [String(i + 1)]).forEach((l, k) => parts.push(text(mid(i), p.b + 15 + 14 * k, clip(l, slot * every - 1), LABEL, { anchor: 'middle' })))
  // ----- marks: areas, then bars, then lines -----
  const zero = Math.min(hi, Math.max(lo, 0)), above: string[] = [], show = (s: Ser, i: number) => labels === 'category' ? cats[i] ?? '' : formatNumber(s.values[i], o.numberFormat)
  for (const s2 of [false, true]) {
    const list = sets[s2 ? 1 : 0], areas = list.filter(s => s.type === 'area'), bars = list.filter(s => s.type === 'column' || s.type === 'bar'), lines = list.filter(s => s.type === 'line'), z = s2 ? Math.min(hi2, Math.max(lo2, 0)) : zero
    for (const s of stacked ? areas : [...areas]) { const sp = spans.get(s)!; if (!sp.length) continue; const up = sp.map(([, v], i): [number, number] => [mid(i), vy(v, s2)]), down = stacked ? sp.map(([v], i): [number, number] => [mid(i), vy(v, s2)]).reverse() : [[mid(sp.length - 1), vy(z, s2)], [mid(0), vy(z, s2)]] as [number, number][]; parts.push(`<path d="${linePath([...up, ...down], false)}Z" fill="${esc(s.color)}"/>`); if (labels !== 'none') sp.forEach(([a, b], i) => above.push(text(mid(i), vy(stacked ? (a + b) / 2 : b / 2, s2) + 4, show(s, i), LABEL, { anchor: 'middle', color: contrast(s.color) }))) }
    // Bar width from Word's gap width and overlap: slot = bar * (count - (count - 1) * overlap + gap).
    const k = stacked ? 1 : bars.length, over = stacked ? 1 : (o.overlap ?? 0) / 100, bw = slot / Math.max(0.01, k - (k - 1) * over + (o.gapWidth ?? 50) / 100), groupW = bw * (k - (k - 1) * over)
    bars.forEach((s, si) => spans.get(s)!.forEach(([a, b], i) => {
      const off = (slot - groupW) / 2 + (stacked ? 0 : si * bw * (1 - over)), a0 = stacked ? a : z
      if (horizontal) { const x0 = vx(a0), x1 = vx(b), y = p.b - slot * i - off - bw; parts.push(`<rect x="${f(Math.min(x0, x1))}" y="${f(y)}" width="${f(Math.abs(x1 - x0))}" height="${f(bw)}" fill="${esc(s.color)}"/>`); if (labels !== 'none' && s.values[i] !== undefined) above.push(stacked ? text((x0 + x1) / 2, y + bw / 2 + 4, show(s, i), LABEL, { anchor: 'middle', color: contrast(s.color) }) : text(x1 + (b < 0 ? -4 : 4), y + bw / 2 + 4, show(s, i), LABEL, { anchor: b < 0 ? 'end' : 'start', color: '#404040' })) }
      else { const y0 = vy(a0, s2), y1 = vy(b, s2), x = p.l + slot * i + off; parts.push(`<rect x="${f(x)}" y="${f(Math.min(y0, y1))}" width="${f(bw)}" height="${f(Math.abs(y1 - y0))}" fill="${esc(s.color)}"/>`); if (labels !== 'none' && s.values[i] !== undefined) above.push(stacked ? text(x + bw / 2, (y0 + y1) / 2 + 4, show(s, i), LABEL, { anchor: 'middle', color: contrast(s.color) }) : text(x + bw / 2, b < 0 ? y1 + 13 : y1 - 4, show(s, i), LABEL, { anchor: 'middle', color: '#404040' })) }
      if (!stacked && !horizontal && i === 0 && o.seriesOptions?.[s.i]?.trendline) trend(s, spans.get(s)!.map((_, q) => p.l + slot * q + off + bw / 2), s2)
    }))
    if (horizontal && !stacked) bars.forEach((s, si) => { if (o.seriesOptions?.[s.i]?.trendline) { const t = linearTrend(s.values.map((_, i) => i), s.values); if (t) { const off = (slot - groupW) / 2 + si * bw * (1 - over) + bw / 2, e = s.values.length - 1; above.push(dotted(s.color, vx(t.intercept), p.b - off, vx(t.intercept + t.slope * e), p.b - slot * e - off)) } } })
    for (const s of lines) {
      const pts = spans.get(s)!.map(([, v], i): [number, number] => [mid(i), vy(v, s2)]); if (!pts.length) continue
      above.push(`<path d="${linePath(pts, !!o.smooth)}" fill="none" stroke="${esc(s.color)}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>`)
      if (o.markers !== false) for (const [x, y] of pts) above.push(`<circle cx="${f(x)}" cy="${f(y)}" r="3.4" fill="${esc(s.color)}"/>`)
      if (labels !== 'none') pts.forEach(([x, y], i) => above.push(text(x, y - 8, show(s, i), LABEL, { anchor: 'middle', color: '#404040' })))
      if (!stacked && o.seriesOptions?.[s.i]?.trendline) trend(s, pts.map(q => q[0]), s2)
    }
  }
  function dotted(color: string, x1: number, y1: number, x2: number, y2: number) { return `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke="${esc(color)}" stroke-width="2" stroke-dasharray="2 4" stroke-linecap="round"/>` }
  function trend(s: Ser, at: number[], s2: boolean) { const t = linearTrend(s.values.map((_, i) => i), s.values); if (t && at.length > 1) above.push(dotted(s.color, at[0], vy(t.intercept, s2), at.at(-1)!, vy(t.intercept + t.slope * (s.values.length - 1), s2))) }
  if (scatter) for (const s of series) {
    s.values.forEach((v, i) => { above.push(`<circle cx="${f(sx(xs[i]))}" cy="${f(vy(v))}" r="4" fill="${esc(s.color)}"/>`); if (labels !== 'none') above.push(text(sx(xs[i]), vy(v) - 8, show(s, i), LABEL, { anchor: 'middle', color: '#404040' })) })
    if (o.seriesOptions?.[s.i]?.trendline) { const t = linearTrend(xs, s.values), a = Math.min(...xs), b = Math.max(...xs); if (t) above.push(dotted(s.color, sx(a), vy(t.intercept + t.slope * a), sx(b), vy(t.intercept + t.slope * b))) }
  }
  parts.push(horizontal ? `<line x1="${f(vx(zero))}" y1="${f(p.t)}" x2="${f(vx(zero))}" y2="${f(p.b)}" stroke="#bfbfbf"/>` : `<line x1="${f(p.l)}" y1="${f(vy(zero))}" x2="${f(p.r)}" y2="${f(vy(zero))}" stroke="#bfbfbf"/>`, ...above)
}
