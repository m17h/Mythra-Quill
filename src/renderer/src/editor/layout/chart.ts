/** Chart and shape SVG generation (PURE — returns SVG markup strings; tested without a DOM). */
import type { ObjectEffects, ShapeOptions } from '@core/model/schema'
import { LEGACY_KINDS } from '@core/model/shapeGeometry'
import { shapeSvgNew } from './shapes'

export { chartSvg, niceTicks, PALETTE, type ChartAttrs } from './chartDraw'
const esc = (s: unknown): string => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
const num = (v: unknown): number => { const n = Number(v); return Number.isFinite(n) ? n : 0 }
const r2 = (n: number): number => Math.round(n * 100) / 100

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
