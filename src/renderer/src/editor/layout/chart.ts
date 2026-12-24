/** Chart and shape SVG generation (PURE — returns SVG markup strings; tested without a DOM). */
import type { ObjectEffects, ShapeOptions } from '@core/model/schema'
import { LEGACY_KINDS } from '@core/model/shapeGeometry'
import { shapeSvgNew } from './shapes'

export const PALETTE = ['#156082', '#e97132', '#196b24', '#0f9ed5', '#a02b93', '#4ea72e', '#7f7f7f', '#c00000']
const esc = (s: unknown): string => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
const num = (v: unknown): number => { const n = Number(v); return Number.isFinite(n) ? n : 0 }
const r2 = (n: number): number => Math.round(n * 100) / 100

export interface ChartAttrs { chartType?: string; title?: string; categories?: unknown[]; series?: { name?: string; values?: unknown[] }[]; width?: number; height?: number; legend?: boolean }

/** "Nice" axis ticks covering [min, max]. */
export function niceTicks(min: number, max: number, target = 5): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1]
  if (min === max) { if (min === 0) return [0, 1]; min = Math.min(0, min); max = Math.max(0, max) }
  const span = max - min
  const raw = span / Math.max(1, target)
  const mag = Math.pow(10, Math.floor(Math.log10(raw)))
  const step = [1, 2, 2.5, 5, 10].map(f => f * mag).find(s => s >= raw) ?? 10 * mag
  const start = Math.floor(min / step) * step, end = Math.ceil(max / step) * step
  const out: number[] = []
  for (let v = start; v <= end + step / 2; v += step) out.push(Math.round(v / step) * step)
  return out
}
const fmt = (v: number): string => Math.abs(v) >= 1e6 ? `${r2(v / 1e6)}M` : Math.abs(v) >= 1e4 ? `${r2(v / 1e3)}K` : String(r2(v))

/** Render a chart as an SVG string sized width x height (px). */
export function chartSvg(a: ChartAttrs, widthPx: number, heightPx: number): string {
  const type = a.chartType ?? 'column'
  const series = (a.series ?? []).map((s, i) => ({ name: String(s.name ?? `Series ${i + 1}`), values: (s.values ?? []).map(num), color: PALETTE[i % PALETTE.length] }))
  const cats = (a.categories ?? []).map(String)
  const n = Math.max(cats.length, ...series.map(s => s.values.length), 0)
  const W = Math.max(40, widthPx), H = Math.max(30, heightPx)
  const parts: string[] = [`<rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" fill="#ffffff" stroke="#d9d9d9"/>`]
  const font = `font-family="Aptos, Calibri, 'Segoe UI', Arial, sans-serif"`
  let top = 8
  if (a.title) { parts.push(`<text x="${W / 2}" y="${top + 13}" text-anchor="middle" font-size="14" fill="#404040" ${font}>${esc(a.title)}</text>`); top += 22 }
  const pie = type === 'pie' || type === 'doughnut'
  const legendItems = pie ? cats.slice(0, n).map((c, i) => ({ name: c || `Item ${i + 1}`, color: PALETTE[i % PALETTE.length] })) : series.map(s => ({ name: s.name, color: s.color }))
  const showLegend = a.legend !== false && legendItems.length > 0
  const legendH = showLegend ? 22 : 0
  if (showLegend) {
    const itemW = Math.min(140, (W - 16) / legendItems.length)
    const startX = (W - itemW * legendItems.length) / 2
    legendItems.forEach((it, i) => {
      const x = startX + i * itemW
      parts.push(`<rect x="${r2(x)}" y="${H - 15}" width="9" height="9" fill="${it.color}"/><text x="${r2(x + 13)}" y="${H - 7}" font-size="10" fill="#595959" ${font}>${esc(it.name.length > 18 ? it.name.slice(0, 17) + '…' : it.name)}</text>`)
    })
  }
  const bottom = H - 8 - legendH
  if (pie) {
    const values = (series[0]?.values ?? []).map(v => Math.max(0, v))
    const total = values.reduce((s, v) => s + v, 0)
    const cx = W / 2, cy = (top + bottom) / 2, rad = Math.max(5, Math.min(W / 2 - 12, (bottom - top) / 2 - 4))
    if (total <= 0) parts.push(`<circle cx="${cx}" cy="${cy}" r="${rad}" fill="#f2f2f2" stroke="#bfbfbf"/>`)
    let ang = -Math.PI / 2
    values.forEach((v, i) => {
      if (v <= 0 || total <= 0) return
      const sweep = (v / total) * Math.PI * 2
      const end = ang + sweep
      const x1 = cx + rad * Math.cos(ang), y1 = cy + rad * Math.sin(ang), x2 = cx + rad * Math.cos(end), y2 = cy + rad * Math.sin(end)
      const color = PALETTE[i % PALETTE.length]
      if (sweep >= Math.PI * 2 - 1e-6) parts.push(`<circle cx="${cx}" cy="${cy}" r="${rad}" fill="${color}"/>`)
      else parts.push(`<path d="M${r2(cx)},${r2(cy)} L${r2(x1)},${r2(y1)} A${r2(rad)},${r2(rad)} 0 ${sweep > Math.PI ? 1 : 0} 1 ${r2(x2)},${r2(y2)} Z" fill="${color}" stroke="#ffffff" stroke-width="1"/>`)
      ang = end
    })
    if (type === 'doughnut') parts.push(`<circle cx="${cx}" cy="${cy}" r="${r2(rad * 0.5)}" fill="#ffffff"/>`)
    return wrap(W, H, parts)
  }
  const all = series.flatMap(s => s.values)
  const scatter = type === 'scatter'
  const xs = scatter ? cats.map(Number).map((v, i) => Number.isFinite(v) ? v : i + 1) : []
  const ticks = niceTicks(Math.min(0, ...all), Math.max(0, ...all, 1))
  const lo = ticks[0], hi = ticks[ticks.length - 1]
  const horizontal = type === 'bar'
  const left = 8 + (horizontal ? Math.min(90, 6 * Math.max(3, ...cats.map(c => c.length))) : 36), right = W - 12
  const plotTop = top + 4, plotBottom = bottom - (horizontal ? 16 : 18)
  const pw = Math.max(10, right - left), ph = Math.max(10, plotBottom - plotTop)
  const vy = (v: number) => plotBottom - ((v - lo) / (hi - lo || 1)) * ph
  const vx = (v: number) => left + ((v - lo) / (hi - lo || 1)) * pw
  // Gridlines + value axis labels.
  for (const t of ticks) {
    if (horizontal) parts.push(`<line x1="${r2(vx(t))}" y1="${plotTop}" x2="${r2(vx(t))}" y2="${plotBottom}" stroke="#e6e6e6"/><text x="${r2(vx(t))}" y="${plotBottom + 12}" text-anchor="middle" font-size="9" fill="#595959" ${font}>${fmt(t)}</text>`)
    else parts.push(`<line x1="${left}" y1="${r2(vy(t))}" x2="${right}" y2="${r2(vy(t))}" stroke="#e6e6e6"/><text x="${left - 4}" y="${r2(vy(t) + 3)}" text-anchor="end" font-size="9" fill="#595959" ${font}>${fmt(t)}</text>`)
  }
  const count = Math.max(1, n)
  const slot = (horizontal ? ph : pw) / count
  for (let i = 0; i < n; i++) {
    const label = cats[i] ?? String(i + 1)
    if (horizontal) parts.push(`<text x="${left - 4}" y="${r2(plotTop + slot * (i + 0.5) + 3)}" text-anchor="end" font-size="9" fill="#595959" ${font}>${esc(label)}</text>`)
    else if (!scatter) parts.push(`<text x="${r2(left + slot * (i + 0.5))}" y="${plotBottom + 12}" text-anchor="middle" font-size="9" fill="#595959" ${font}>${esc(label.length > 12 ? label.slice(0, 11) + '…' : label)}</text>`)
  }
  if (type === 'column' || type === 'bar') {
    const groupW = slot * 0.7, barW = groupW / Math.max(1, series.length)
    series.forEach((s, si) => s.values.forEach((v, i) => {
      if (horizontal) {
        const y = plotTop + slot * i + (slot - groupW) / 2 + si * barW
        const x0 = vx(Math.max(lo, 0)), x1 = vx(v)
        parts.push(`<rect x="${r2(Math.min(x0, x1))}" y="${r2(y)}" width="${r2(Math.abs(x1 - x0))}" height="${r2(barW * 0.92)}" fill="${s.color}"/>`)
      } else {
        const x = left + slot * i + (slot - groupW) / 2 + si * barW
        const y0 = vy(Math.max(lo, 0)), y1 = vy(v)
        parts.push(`<rect x="${r2(x)}" y="${r2(Math.min(y0, y1))}" width="${r2(barW * 0.92)}" height="${r2(Math.abs(y1 - y0))}" fill="${s.color}"/>`)
      }
    }))
  } else if (scatter) {
    const xt = niceTicks(Math.min(...xs, 0), Math.max(...xs, 1))
    const xlo = xt[0], xhi = xt[xt.length - 1]
    const sx = (v: number) => left + ((v - xlo) / (xhi - xlo || 1)) * pw
    for (const t of xt) parts.push(`<text x="${r2(sx(t))}" y="${plotBottom + 12}" text-anchor="middle" font-size="9" fill="#595959" ${font}>${fmt(t)}</text>`)
    series.forEach(s => s.values.forEach((v, i) => parts.push(`<circle cx="${r2(sx(xs[i] ?? i + 1))}" cy="${r2(vy(v))}" r="3.5" fill="${s.color}"/>`)))
  } else {
    // line / area
    series.forEach(s => {
      const pts = s.values.map((v, i) => `${r2(left + slot * (i + 0.5))},${r2(vy(v))}`)
      if (!pts.length) return
      if (type === 'area') parts.push(`<polygon points="${r2(left + slot * 0.5)},${r2(vy(Math.max(lo, 0)))} ${pts.join(' ')} ${r2(left + slot * (s.values.length - 0.5))},${r2(vy(Math.max(lo, 0)))}" fill="${s.color}" fill-opacity="0.55" stroke="${s.color}"/>`)
      else parts.push(`<polyline points="${pts.join(' ')}" fill="none" stroke="${s.color}" stroke-width="2.25" stroke-linejoin="round"/>${s.values.map((v, i) => `<circle cx="${r2(left + slot * (i + 0.5))}" cy="${r2(vy(v))}" r="2.5" fill="${s.color}"/>`).join('')}`)
    })
  }
  parts.push(horizontal ? `<line x1="${left}" y1="${plotTop}" x2="${left}" y2="${plotBottom}" stroke="#bfbfbf"/>` : `<line x1="${left}" y1="${r2(vy(Math.max(lo, 0)))}" x2="${right}" y2="${r2(vy(Math.max(lo, 0)))}" stroke="#bfbfbf"/>`)
  return wrap(W, H, parts)
}

function wrap(W: number, H: number, parts: string[]): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${r2(W)}" height="${r2(H)}" viewBox="0 0 ${r2(W)} ${r2(H)}">${parts.join('')}</svg>`
}

export interface ShapeAttrs { kind?: string; fill?: string; stroke?: string; strokeWidth?: number; text?: string; options?: ShapeOptions | null; effects?: ObjectEffects | null }
/** SVG for a shape (text is rendered separately as HTML so it can wrap). */
export function shapeSvg(a: ShapeAttrs, W: number, H: number): string {
  // The original seven kinds keep their exact drawing unless they use newer features.
  if (!LEGACY_KINDS.includes(a.kind ?? 'rect') || a.options || a.effects?.gradient) return shapeSvgNew(a, W, H)
  const sw = Math.max(0, num(a.strokeWidth ?? 1)) * (96 / 72)
  const fill = a.fill || 'none', stroke = a.stroke || 'none'
  const h = sw / 2
  const common = `fill="${esc(fill)}" stroke="${esc(stroke)}" stroke-width="${r2(sw)}"`
  let body: string
  switch (a.kind) {
    case 'ellipse': body = `<ellipse cx="${r2(W / 2)}" cy="${r2(H / 2)}" rx="${r2(Math.max(0, W / 2 - h))}" ry="${r2(Math.max(0, H / 2 - h))}" ${common}/>`; break
    case 'roundRect': body = `<rect x="${r2(h)}" y="${r2(h)}" width="${r2(Math.max(0, W - sw))}" height="${r2(Math.max(0, H - sw))}" rx="${r2(Math.min(W, H) * 0.16)}" ${common}/>`; break
    case 'triangle': body = `<polygon points="${r2(W / 2)},${r2(h)} ${r2(W - h)},${r2(H - h)} ${r2(h)},${r2(H - h)}" ${common}/>`; break
    case 'line': body = `<line x1="${r2(h)}" y1="${r2(H / 2)}" x2="${r2(W - h)}" y2="${r2(H / 2)}" stroke="${esc(a.stroke || a.fill || '#000')}" stroke-width="${r2(Math.max(1, sw))}"/>`; break
    case 'arrow': {
      const s = esc(a.stroke || a.fill || '#000'), w = Math.max(1, sw), head = Math.min(H / 2, 6 + w * 3)
      body = `<line x1="${r2(h)}" y1="${r2(H / 2)}" x2="${r2(W - head)}" y2="${r2(H / 2)}" stroke="${s}" stroke-width="${r2(w)}"/><polygon points="${r2(W)},${r2(H / 2)} ${r2(W - head * 1.4)},${r2(H / 2 - head)} ${r2(W - head * 1.4)},${r2(H / 2 + head)}" fill="${s}"/>`
      break
    }
    case 'textBox': body = `<rect x="${r2(h)}" y="${r2(h)}" width="${r2(Math.max(0, W - sw))}" height="${r2(Math.max(0, H - sw))}" fill="${esc(a.fill && a.fill !== '#156082' ? a.fill : '#ffffff')}" stroke="${esc(a.stroke || '#000000')}" stroke-width="${r2(Math.max(0.75, sw))}"/>`; break
    default: body = `<rect x="${r2(h)}" y="${r2(h)}" width="${r2(Math.max(0, W - sw))}" height="${r2(Math.max(0, H - sw))}" ${common}/>`
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${r2(W)}" height="${r2(H)}" viewBox="0 0 ${r2(W)} ${r2(H)}" preserveAspectRatio="none">${body}</svg>`
}

/** Text colour that reads on a fill (white on dark fills). */
export function contrastText(fill: string | undefined): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(fill ?? '')
  if (!m) return '#000000'
  const v = parseInt(m[1], 16), r = v >> 16, g = (v >> 8) & 255, b = v & 255
  return (0.299 * r + 0.587 * g + 0.114 * b) < 140 ? '#ffffff' : '#000000'
}
