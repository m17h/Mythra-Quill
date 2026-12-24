/** SVG for shapes beyond the original seven, and for gradients, dashes and arrowheads (PURE). */
import { isLineKind, isOpenKind, shapePaths, type Tone } from '@core/model/shapeGeometry'
import type { ArrowEnd, ObjectEffects, ShapeOptions } from '@core/model/schema'

const PX = 96 / 72
const r2 = (n: number): number => Math.round(n * 100) / 100
const esc = (s: unknown): string => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
let seq = 0

/** Dash lengths in multiples of the line width, as Word draws a:prstDash. */
const DASH: Record<string, number[]> = { dot: [1, 3], dash: [4, 3], longDash: [8, 3], dashDot: [4, 3, 1, 3], longDashDot: [8, 3, 1, 3] }
export function dashArray(dash: string | undefined, width: number): string { const d = DASH[dash ?? '']; return d ? ` stroke-dasharray="${d.map(n => r2(n * Math.max(1, width))).join(' ')}"` : '' }
const TONES: Record<Tone, [string, number]> = { darken: ['#000000', 0.4], darkenLess: ['#000000', 0.2], lighten: ['#ffffff', 0.4], lightenLess: ['#ffffff', 0.2] }

/** SVG gradient vector for a DrawingML linear angle (0 = left to right, 90 = top to bottom). */
export function gradientDef(id: string, g: { from: string; to: string; angle: number }): string {
  const t = (g.angle || 0) * Math.PI / 180, x = Math.cos(t), y = Math.sin(t), k = 0.5 / Math.max(Math.abs(x), Math.abs(y))
  return `<linearGradient id="${id}" x1="${r2(0.5 - x * k)}" y1="${r2(0.5 - y * k)}" x2="${r2(0.5 + x * k)}" y2="${r2(0.5 + y * k)}"><stop offset="0" stop-color="${esc(g.from)}"/><stop offset="1" stop-color="${esc(g.to)}"/></linearGradient>`
}
export const cssGradient = (g: { from: string; to: string; angle: number }): string => `linear-gradient(${(g.angle || 0) + 90}deg, ${g.from}, ${g.to})`

function arrowHead(type: ArrowEnd | undefined, x: number, y: number, dx: number, dy: number, sw: number, color: string): string {
  if (!type || type === 'none') return ''
  const size = Math.max(sw, 2 * PX) * 3, a = Math.atan2(dy, dx) * 180 / Math.PI, h = size / 2
  const shape = type === 'triangle' ? `<path d="M0 0L${r2(-size)} ${r2(-h)}L${r2(-size)} ${r2(h)}Z"/>`
    : type === 'stealth' ? `<path d="M0 0L${r2(-size)} ${r2(-h)}L${r2(-size * 0.65)} 0L${r2(-size)} ${r2(h)}Z"/>`
    : type === 'diamond' ? `<path d="M${r2(-h)} 0L0 ${r2(-h)}L${r2(h)} 0L0 ${r2(h)}Z"/>`
    : type === 'oval' ? `<circle r="${r2(h)}"/>`
    : `<path d="M${r2(-size * 0.8)} ${r2(-h)}L0 0L${r2(-size * 0.8)} ${r2(h)}" fill="none" stroke="${esc(color)}" stroke-width="${r2(sw)}" stroke-linejoin="miter"/>`
  return `<g transform="translate(${r2(x)} ${r2(y)}) rotate(${r2(a)})" fill="${esc(color)}">${shape}</g>`
}
/** How far the line stops short of its end so the stroke does not show past the arrowhead's tip. */
const inset = (type: ArrowEnd | undefined, sw: number) => type === 'triangle' ? Math.max(sw, 2 * PX) * 2.4 : type === 'stealth' ? Math.max(sw, 2 * PX) * 1.8 : type === 'arrow' ? sw * 0.8 : 0

export interface ShapeSvgAttrs { kind?: string; fill?: string; stroke?: string; strokeWidth?: number; options?: ShapeOptions | null; effects?: ObjectEffects | null }

/** Lines and connectors, whose ends may carry arrowheads. */
function lineBody(a: ShapeSvgAttrs, W: number, H: number, sw: number): string {
  const color = a.stroke && a.stroke !== 'none' ? a.stroke : a.fill && a.fill !== 'none' ? a.fill : '#000000', o = a.options ?? {}
  const w = Math.max(0.75, sw), i0 = inset(o.headEnd, w), i1 = inset(o.tailEnd, w)
  const common = `fill="none" stroke="${esc(color)}" stroke-width="${r2(w)}"${dashArray(o.dash, w)}`
  if (a.kind === 'bentConnector3' || a.kind === 'curvedConnector3') {
    const d = shapePaths(a.kind, W - i0 - i1, H, o)[0].d
    return `<path d="${d}" transform="translate(${r2(i0)} 0)" ${common}/>` + arrowHead(o.headEnd, 0, 0, -1, 0, w, color) + arrowHead(o.tailEnd, W, H, 1, 0, w, color)
  }
  const [y0, y1] = a.kind === 'line' || a.kind === 'arrow' ? [H / 2, H / 2] : [0, H], len = Math.hypot(W, y1 - y0) || 1, dx = W / len, dy = (y1 - y0) / len
  return `<line x1="${r2(dx * i0)}" y1="${r2(y0 + dy * i0)}" x2="${r2(W - dx * i1)}" y2="${r2(y1 - dy * i1)}" ${common}/>` + arrowHead(o.headEnd, 0, y0, -dx, -dy, w, color) + arrowHead(o.tailEnd, W, y1, dx, dy, w, color)
}

export function shapeBody(a: ShapeSvgAttrs, W: number, H: number): string {
  const kind = a.kind ?? 'rect', sw = Math.max(0, Number(a.strokeWidth ?? 1) || 0) * PX, o = a.options ?? {}
  if (isLineKind(kind) && !o.path?.length) return lineBody(kind === 'arrow' && !o.tailEnd ? { ...a, options: { ...o, tailEnd: 'triangle' } } : a, W, H, sw)
  const open = isOpenKind(kind), g = a.effects?.gradient, id = `qg${++seq}`
  const half = Math.min(sw / 2, W / 2, H / 2), iw = Math.max(0.1, W - half * 2), ih = Math.max(0.1, H - half * 2)
  const fill = open ? 'none' : g ? `url(#${id})` : a.fill || 'none', stroke = a.stroke || 'none'
  const line = (on: boolean) => on && sw > 0 && stroke !== 'none' ? `stroke="${esc(stroke)}" stroke-width="${r2(sw)}" stroke-linejoin="${kind === 'custom' ? 'round' : 'miter'}" stroke-miterlimit="8"${dashArray(o.dash, sw)}` : 'stroke="none"'
  const body = shapePaths(kind === 'textBox' ? 'rect' : kind, iw, ih, o).map(p => {
    const rule = p.evenOdd ? ' fill-rule="evenodd"' : '', filled = p.fill !== false && fill !== 'none'
    const main = `<path d="${esc(p.d)}" fill="${filled ? esc(fill) : 'none'}"${rule} ${line(p.stroke !== false)}/>`
    if (!p.tone || !filled) return main
    const [color, alpha] = TONES[p.tone]
    return `<path d="${esc(p.d)}" fill="${esc(fill)}"${rule} stroke="none"/><path d="${esc(p.d)}" fill="${color}" fill-opacity="${alpha}"${rule} ${line(p.stroke !== false)}/>`
  }).join('')
  return (g && !open ? `<defs>${gradientDef(id, g)}</defs>` : '') + (half ? `<g transform="translate(${r2(half)} ${r2(half)})">${body}</g>` : body)
}
export function shapeSvgNew(a: ShapeSvgAttrs, W: number, H: number): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${r2(W)}" height="${r2(H)}" viewBox="0 0 ${r2(W)} ${r2(H)}" style="overflow:visible">${shapeBody(a, W, H)}</svg>`
}
