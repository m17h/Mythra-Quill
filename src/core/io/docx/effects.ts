/** ObjectEffects, picture fills and w14 text effects <-> DrawingML. */
import { all, child, tag, type X } from './xml'
import { rgb, type Props } from './properties'
import type { ObjectEffects } from '../../model/schema'
import { SHAPES } from '../../model/shapeGeometry'
import type { ColorReader } from './theme'

const emu = (v: number) => Math.round(v * 12700), pts = (v: unknown) => Math.round(Number(v ?? 0) / 12700 * 100) / 100
const clr = (hex: string, alpha = 1) => tag('a:srgbClr', { val: rgb(hex) }, alpha < 1 ? tag('a:alpha', { val: Math.round(alpha * 100000) }) : '')
/** Duotone used for the Sepia recolour, in the editor and in files. */
export const SEPIA = { dark: '#2b1d0e', light: '#fbe9cf' }

export function solidFill(color: string | undefined, alpha = 1): string { return color && color !== 'none' ? tag('a:solidFill', {}, clr(color, alpha)) : tag('a:noFill') }
export function gradientFill(g: { from: string; to: string; angle: number }, alpha = 1): string {
  return tag('a:gradFill', { rotWithShape: 1 }, tag('a:gsLst', {}, tag('a:gs', { pos: 0 }, clr(g.from, alpha)) + tag('a:gs', { pos: 100000 }, clr(g.to, alpha))) + tag('a:lin', { ang: Math.round((((g.angle || 0) % 360 + 360) % 360) * 60000), scaled: 0 }))
}
export function effectList(e: ObjectEffects | null | undefined): string {
  if (!e) return ''
  let out = ''
  if (e.glow) out += tag('a:glow', { rad: emu(e.glow.radius) }, clr(e.glow.color, 0.4))
  if (e.shadow) { const { x, y } = e.shadow; out += tag('a:outerShdw', { blurRad: emu(e.shadow.blur), dist: emu(Math.hypot(x, y)), dir: Math.round((Math.atan2(y, x) * 180 / Math.PI + 360) % 360 * 60000), algn: 'ctr', rotWithShape: 0 }, clr(e.shadow.color, Math.min(0.9999, e.shadow.opacity))) }
  if (e.reflection) out += tag('a:reflection', { blurRad: 6350, stA: 50000, endA: 300, endPos: 35000, dir: 5400000, sy: -100000, algn: 'bl', rotWithShape: 0 })
  if (e.softEdges) out += tag('a:softEdge', { rad: emu(e.softEdges) })
  return out ? tag('a:effectLst', {}, out) : ''
}
/** Space Word reserves around an object for its line, shadow and glow (wp:effectExtent). */
export function effectExtent(a: Props): Props {
  const e = a.effects as ObjectEffects | null, line = (a.border?.width ?? (a.kind ? a.strokeWidth : 0) ?? 0) / 2, g = Math.max(line, e?.glow?.radius ?? 0), s = e?.shadow
  // An inline object that is turned takes the room of its turned box.
  const w = Number(a.width) || 0, h = Number(a.height) || 0, t = (Number(a.rotation) || 0) * Math.PI / 180, inline = !a.position && (!a.wrap || a.wrap === 'inline'), sin = inline ? Math.abs(Math.sin(t)) : 0, cos = inline ? Math.abs(Math.cos(t)) : 1
  const turnX = Math.max(0, (w * cos + h * sin - w) / 2), turnY = Math.max(0, (w * sin + h * cos - h) / 2)
  const side = (d: number, turn: number) => emu(turn + Math.max(g, s ? Math.max(0, d + s.blur) : 0))
  return { l: side(-(s?.x ?? 0), turnX), t: side(-(s?.y ?? 0), turnY), r: side(s?.x ?? 0, turnX), b: side(s?.y ?? 0, turnY) }
}
export function readEffects(pr: X | undefined, color: ColorReader): ObjectEffects {
  const list = child(pr, 'effectLst'), out: ObjectEffects = {}
  const glow = child(list, 'glow'), sh = child(list, 'outerShdw'), soft = child(list, 'softEdge')
  if (glow) out.glow = { radius: pts(glow.attrs.rad), color: color(glow)?.hex ?? '#ffc000' }
  if (sh) { const d = pts(sh.attrs.dist), t = Number(sh.attrs.dir ?? 0) / 60000 * Math.PI / 180, c = color(sh); out.shadow = { x: Math.round(d * Math.cos(t) * 100) / 100, y: Math.round(d * Math.sin(t) * 100) / 100, blur: pts(sh.attrs.blurRad), color: c?.hex ?? '#000000', opacity: Math.round((c?.alpha ?? 1) * 100) / 100 } }
  if (child(list, 'reflection')) out.reflection = true
  if (soft) out.softEdges = pts(soft.attrs.rad)
  const x = child(pr, 'xfrm')?.attrs
  if (['1', 'true'].includes(x?.flipH ?? '')) out.flipH = true
  if (['1', 'true'].includes(x?.flipV ?? '')) out.flipV = true
  return out
}
export function readGradient(fill: X | undefined, color: ColorReader): { from: string; to: string; angle: number } | undefined {
  const stops = all(fill, 'gs').sort((a, b) => Number(a.attrs.pos) - Number(b.attrs.pos)), from = color(stops[0]), to = color(stops.at(-1))
  return from && to ? { from: from.hex, to: to.hex, angle: Math.round(Number(child(fill, 'lin')?.attrs.ang ?? 5400000) / 60000) } : undefined
}

// ----- pictures -----
/** Children of a:blip that change how the picture looks. */
export function blipEffects(e: ObjectEffects | null | undefined): string {
  if (!e) return ''
  let out = ''
  if (e.opacity !== undefined && e.opacity < 1) out += tag('a:alphaModFix', { amt: Math.round(e.opacity * 100000) })
  const duo = e.sepia ? SEPIA : e.recolor
  if (duo) out += tag('a:duotone', {}, clr(duo.dark) + clr(duo.light)); else if (e.grayscale || e.saturation === 0) out += tag('a:grayscl')
  const b = (e.brightness ?? 100) - 100, c = (e.contrast ?? 100) - 100
  if (b || c) out += tag('a:lum', { bright: Math.round(b * 1000) || undefined, contrast: Math.round(c * 1000) || undefined })
  return out
}
export function readBlip(blip: X | undefined, color: ColorReader): ObjectEffects {
  const out: ObjectEffects = {}, alpha = child(blip, 'alphaModFix'), lum = child(blip, 'lum'), duo = child(blip, 'duotone')
  if (alpha?.attrs.amt) out.opacity = Math.round(Number(alpha.attrs.amt) / 1000) / 100
  if (child(blip, 'grayscl')) out.grayscale = true
  if (lum) { const v = (k: string) => Math.min(200, Math.max(0, 100 + Number(lum.attrs[k] ?? 0) / 1000)); if (lum.attrs.bright) out.brightness = v('bright'); if (lum.attrs.contrast) out.contrast = v('contrast') }
  if (duo) { const [d, l] = duo.children.filter(c => /Clr$/.test(c.name)).map(c => color(c)?.hex); if (d && l) { if (d === SEPIA.dark && l === SEPIA.light) out.sepia = true; else out.recolor = { dark: d, light: l } } }
  const layer = all(blip, 'imgLayer')[0], sat = all(layer, 'saturation')[0], bc = all(layer, 'brightnessContrast')[0]
  if (sat?.attrs.sat) out.saturation = Math.min(200, Math.round(Number(sat.attrs.sat) / 1000))
  // Word 2010+ bakes these into the visible picture, so they are only applied together with the original (see import).
  if (bc && !lum) { if (bc.attrs.bright) out.brightness = 100 + Number(bc.attrs.bright) / 1000; if (bc.attrs.contrast) out.contrast = 100 + Number(bc.attrs.contrast) / 1000 }
  return out
}
/** Geometry of a picture: plain, rounded corners, or cropped to a shape. */
export function pictureGeometry(a: Props): string {
  const e = a.effects as ObjectEffects | null, min = Math.min(a.width ?? 144, a.height ?? 108)
  if (e?.shape && SHAPES[e.shape]) return tag('a:prstGeom', { prst: e.shape }, tag('a:avLst'))
  if (e?.cornerRadius) return tag('a:prstGeom', { prst: 'roundRect' }, tag('a:avLst', {}, tag('a:gd', { name: 'adj', fmla: `val ${Math.min(50000, Math.round(e.cornerRadius / min * 100000))}` })))
  return tag('a:prstGeom', { prst: 'rect' }, tag('a:avLst'))
}
export function readPictureGeometry(pr: X | undefined, width: number, height: number): ObjectEffects {
  const g = child(pr, 'prstGeom'), prst = g?.attrs.prst
  if (!prst || prst === 'rect') return {}
  if (prst === 'roundRect') { const adj = Number(/val (-?\d+)/.exec(all(g, 'gd')[0]?.attrs.fmla ?? '')?.[1] ?? 16667); return { cornerRadius: Math.round(adj / 100000 * Math.min(width, height) * 10) / 10 } }
  return SHAPES[prst] ? { shape: prst } : {}
}

// ----- text effects (w14) -----
const w14clr = (hex: string, alpha = 0) => tag('w14:srgbClr', { 'w14:val': rgb(hex) }, alpha ? tag('w14:alpha', { 'w14:val': Math.round(alpha * 100000) }) : '')
/** `alpha` in w14 is transparency, the opposite of DrawingML. */
export function textEffectXml(a: { shadow?: boolean; outline?: string | null; glow?: string | null; gradient?: { from: string; to: string; angle: number } | null; outlineWidth?: number; noFill?: boolean }): string {
  let out = ''
  if (a.glow) out += tag('w14:glow', { 'w14:rad': 63500 }, w14clr(a.glow, 0.6))
  if (a.shadow) out += tag('w14:shadow', { 'w14:blurRad': 38100, 'w14:dist': 19050, 'w14:dir': 2700000, 'w14:sx': 100000, 'w14:sy': 100000, 'w14:kx': 0, 'w14:ky': 0, 'w14:algn': 'tl' }, w14clr('#000000', 0.55))
  if (a.outline) out += tag('w14:textOutline', { 'w14:w': emu(a.outlineWidth ?? 0.75), 'w14:cap': 'flat', 'w14:cmpd': 'sng', 'w14:algn': 'ctr' }, tag('w14:solidFill', {}, w14clr(a.outline)) + tag('w14:prstDash', { 'w14:val': 'solid' }) + tag('w14:round'))
  if (a.gradient) out += tag('w14:textFill', {}, tag('w14:gradFill', {}, tag('w14:gsLst', {}, tag('w14:gs', { 'w14:pos': 0 }, w14clr(a.gradient.from)) + tag('w14:gs', { 'w14:pos': 100000 }, w14clr(a.gradient.to))) + tag('w14:lin', { 'w14:ang': Math.round((((a.gradient.angle || 0) % 360 + 360) % 360) * 60000), 'w14:scaled': 0 })))
  return out
}
export function readTextEffect(x: X | undefined, color: ColorReader): { shadow: boolean; outline: string | null; glow: string | null } | null {
  if (!x) return null
  const on = (e?: X) => !!e && !['0', 'false', 'off'].includes(e.attrs.val), sh = x.children.filter(c => c.name === 'shadow'), line = child(x, 'textOutline'), glow = child(x, 'glow')
  const shadow = sh.some(s => s.attrs.blurRad !== undefined || (!s.children.length && on(s) && s.attrs.dist === undefined)), outline = line && !child(line, 'noFill') ? color(child(line, 'solidFill'))?.hex ?? null : on(child(x, 'outline')) ? '#000000' : null, halo = glow && Number(glow.attrs.rad ?? 0) > 0 ? color(glow)?.hex ?? null : null
  return shadow || outline || halo ? { shadow, outline, glow: halo } : null
}
