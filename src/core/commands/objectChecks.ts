/** Validation of picture/shape appearance attributes. They reach SVG and CSS, so values are checked strictly. */
import type { ObjectEffects, ObjectPosition, ShapeOptions, ShapeTextStyle } from '../model/schema'
import { SHAPES, validPath } from '../model/shapeGeometry'

const hex = (v: unknown) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)
const within = (v: unknown, lo: number, hi: number) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi
const fail = (what: string): never => { throw new Error(`Invalid ${what}.`) }
const plain = (v: unknown): boolean => !!v && typeof v === 'object' && !Array.isArray(v)
const gradient = (g: { from: string; to: string; angle: number } | null | undefined, what: string) => { if (g != null && !(plain(g) && hex(g.from) && hex(g.to) && within(g.angle, -360, 360))) fail(`${what}: gradient needs from and to (#rrggbb) and angle`) }

export function assertEffects(e: ObjectEffects | null | undefined): void {
  if (e == null) return
  if (!plain(e)) fail('effects')
  for (const k of ['brightness', 'contrast', 'saturation'] as const) if (e[k] !== undefined && !within(e[k], 0, 200)) fail(`effects: ${k} must be 0-200`)
  if (e.opacity !== undefined && !within(e.opacity, 0, 1)) fail('effects: opacity must be 0-1')
  for (const k of ['cornerRadius', 'softEdges'] as const) if (e[k] !== undefined && !within(e[k], 0, 5000)) fail(`effects: ${k}`)
  if (e.shadow != null && !(within(e.shadow.x, -500, 500) && within(e.shadow.y, -500, 500) && within(e.shadow.blur, 0, 500) && hex(e.shadow.color) && within(e.shadow.opacity, 0, 1))) fail('effects: shadow needs x, y, blur (points), color and opacity 0-1')
  if (e.glow != null && !(within(e.glow.radius, 0, 500) && hex(e.glow.color))) fail('effects: glow needs radius and color')
  if (e.recolor != null && !(hex(e.recolor.dark) && hex(e.recolor.light))) fail('effects: recolor needs dark and light colours')
  if (e.shape != null && !SHAPES[e.shape]) fail(`effects: unknown shape ${String(e.shape)}`)
  gradient(e.gradient, 'effects')
}
export function assertShapeOptions(o: ShapeOptions | null | undefined): void {
  if (o == null) return
  if (!plain(o)) fail('shape options')
  if (o.dash && !['solid', 'dot', 'dash', 'dashDot', 'longDash', 'longDashDot'].includes(o.dash)) fail('shape options: dash')
  for (const k of ['headEnd', 'tailEnd'] as const) if (o[k] && !['none', 'triangle', 'stealth', 'arrow', 'diamond', 'oval'].includes(o[k]!)) fail(`shape options: ${k}`)
  if (o.adjust && (!plain(o.adjust) || Object.values(o.adjust).some(v => typeof v !== 'number' || !Number.isFinite(v)))) fail('shape options: adjust')
  if (o.margins && (['top', 'right', 'bottom', 'left'] as const).some(k => !within(o.margins![k], 0, 1000))) fail('shape options: margins')
  if (o.preset !== undefined && !/^\w{1,60}$/.test(o.preset)) fail('shape options: preset')
  if (o.path && (!Array.isArray(o.path) || o.path.length > 500 || o.path.some(p => !p || !validPath(p.d) || !(p.w > 0) || !(p.h > 0)))) fail('shape options: path')
}
export function assertTextStyle(t: ShapeTextStyle | null | undefined): void {
  if (t == null) return
  if (!plain(t)) fail('text style')
  if (t.font !== undefined && (typeof t.font !== 'string' || t.font.length > 200)) fail('text style: font')
  if (t.size !== undefined && !within(t.size, 1, 1638)) fail('text style: size')
  if (t.color !== undefined && !hex(t.color)) fail('text style: color')
  if (t.outline != null && !hex(t.outline)) fail('text style: outline')
  if (t.align && !['left', 'center', 'right'].includes(t.align)) fail('text style: align')
  if (t.vAlign && !['top', 'center', 'bottom'].includes(t.vAlign)) fail('text style: vAlign')
  if (t.warp != null && !/^\w{1,60}$/.test(t.warp)) fail('text style: warp')
  gradient(t.gradient, 'text style')
}
export function assertPlacement(a: Record<string, unknown>): void {
  const p = a.position as ObjectPosition | null, c = a.crop as Record<string, unknown> | null
  if (p != null && (!plain(p) || !plain(p.h) || !plain(p.v) || (!p.h.align && !Number.isFinite(p.h.offset)) || (!p.v.align && !Number.isFinite(p.v.offset)) || (p.z !== undefined && !Number.isFinite(p.z)))) fail('object position')
  if (c != null && (!plain(c) || Object.entries(c).some(([k, v]) => ['top', 'right', 'bottom', 'left'].includes(k) && !within(v, 0, 100)) || Number(c.left ?? 0) + Number(c.right ?? 0) >= 100 || Number(c.top ?? 0) + Number(c.bottom ?? 0) >= 100)) fail('crop: percentages must leave part of the picture')
}
