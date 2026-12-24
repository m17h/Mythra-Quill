/** w:drawing / w:pict -> image, shape and chart attributes. */
import { all, child, txt, val, type X } from './xml'
import type { Props } from './properties'
import { readGeometry } from './drawing'
import { readBlip, readEffects, readPictureGeometry } from './effects'
import { readShape } from './shapes'
import { readSourceMetadata, svgFromDataUrl } from '../../model/svg'
import type { ColorReader } from './theme'

export interface DrawingContext { media(id?: string): string | undefined; chart(id?: string): Props | null; color: ColorReader }
export interface DrawnObject { type: 'image' | 'shape' | 'chart'; attrs: Props }
const some = (o: object) => Object.keys(o).length ? o : null
const pt = (v: unknown, fallback = 0) => { const n = Number(v); return Number.isFinite(n) && v !== undefined ? n / 12700 : fallback }

function picture(pic: X, w: number, h: number, base: Props, c: DrawingContext, name?: X): Props | null {
  const blip = all(pic, 'blip')[0], pr = child(pic, 'spPr'), svg = c.media(all(blip, 'svgBlip')[0]?.attrs.embed), fx = readBlip(blip, c.color)
  let src = c.media(blip?.attrs.embed)
  const layer = c.media(all(blip, 'imgLayer')[0]?.attrs.embed)
  // Word shows the already adjusted picture and keeps the original in a layer. Use the original only when readable.
  if (all(blip, 'imgLayer').length) { if (layer && /^data:image\/(png|jpeg)/.test(layer)) src = layer; else { delete fx.saturation; if (!all(blip, 'lum').length) { delete fx.brightness; delete fx.contrast } } }
  if (svg && /svg/.test(svg.slice(0, 24))) src = svg
  if (!src) return null
  const ln = child(pr, 'ln'), lineColor = c.color(child(ln, 'solidFill')), rect = all(pic, 'srcRect')[0]?.attrs
  const crop = rect ? Object.fromEntries((['top', 'right', 'bottom', 'left'] as const).map(k => [k, Math.max(0, Number(rect[k[0]] ?? 0) / 1000)])) as Props : null
  const effects = some({ ...fx, ...readEffects(pr, c.color), ...readPictureGeometry(pr, w, h) }), source = svg ? readSourceMetadata(svgFromDataUrl(svg)) : null
  return {
    ...base, src, width: w, height: h, alt: name?.attrs.descr ?? '', title: name?.attrs.title ?? '', rotation: Number(child(pr, 'xfrm')?.attrs.rot ?? 0) / 60000, effects, source,
    crop: crop && Object.values(crop).some(v => v > 0) && crop.left + crop.right < 99.9 && crop.top + crop.bottom < 99.9 ? crop : null,
    border: ln && !child(ln, 'noFill') && lineColor ? { width: pt(ln.attrs.w ?? 9525), color: lineColor.hex, style: ({ dash: 'dashed', lgDash: 'dashed', sysDash: 'dashed', dot: 'dotted', sysDot: 'dotted' } as Props)[val(ln, 'prstDash') ?? ''] ?? 'solid' } : null
  }
}

/** Members of a group, with their boxes mapped through the group's child coordinate space. */
function members(group: X, x: number, y: number, sx: number, sy: number): { e: X; x: number; y: number; w: number; h: number }[] {
  const t = child(child(group, 'grpSpPr'), 'xfrm'), off = child(t, 'off')?.attrs, ext = child(t, 'ext')?.attrs, chOff = child(t, 'chOff')?.attrs, chExt = child(t, 'chExt')?.attrs
  const kx = sx * (Number(ext?.cx) / Number(chExt?.cx) || 1), ky = sy * (Number(ext?.cy) / Number(chExt?.cy) || 1), ox = x + (group.name === 'grpSp' ? Number(off?.x ?? 0) * sx : 0), oy = y + (group.name === 'grpSp' ? Number(off?.y ?? 0) * sy : 0)
  return group.children.flatMap(c => {
    if (c.name === 'grpSp') return members(c, ox - Number(chOff?.x ?? 0) * kx, oy - Number(chOff?.y ?? 0) * ky, kx, ky)
    if (c.name === 'AlternateContent') return members({ ...group, children: (child(c, 'Choice') ?? child(c, 'Fallback'))?.children ?? [] }, x, y, sx, sy)
    if (!['wsp', 'pic', 'sp', 'cxnSp'].includes(c.name)) return []
    const m = child(child(c, 'spPr'), 'xfrm'), o = child(m, 'off')?.attrs, e = child(m, 'ext')?.attrs
    return [{ e: c, x: ox + (Number(o?.x ?? 0) - Number(chOff?.x ?? 0)) * kx, y: oy + (Number(o?.y ?? 0) - Number(chOff?.y ?? 0)) * ky, w: Number(e?.cx ?? 0) * kx, h: Number(e?.cy ?? 0) * ky }]
  })
}

export function readDrawing(e: X, c: DrawingContext): DrawnObject[] {
  const base = readGeometry(e), extent = all(e, 'extent')[0], info = all(e, 'docPr')[0], w = Math.max(0.5, pt(extent?.attrs.cx, 144)), h = Math.max(0.5, pt(extent?.attrs.cy, 72))
  const group = all(e, 'wgp')[0] ?? all(e, 'wpc')[0]
  if (group) {
    // Groups come in as separate objects. Anchored members keep their place; inline ones follow each other in the text.
    const pos = base.position, exact = pos && !pos.h.align && !pos.v.align, list = members(group, 0, 0, 1, 1).filter(m => m.w || m.h)
    return list.flatMap((m, i): DrawnObject[] => {
      const mw = Math.max(0.5, m.w / 12700), mh = Math.max(0.5, m.h / 12700), at = exact ? { ...base, position: { ...pos, h: { ...pos.h, offset: pos.h.offset + m.x / 12700 }, v: { ...pos.v, offset: pos.v.offset + m.y / 12700 }, z: (pos.z ?? 0) + i }, ...(base.wrap === 'behind' ? {} : { wrap: list.length > 1 && !['square', 'tight', 'through', 'topBottom'].includes(base.wrap) ? base.wrap : 'inFront' }) } : base
      if (m.e.name === 'pic') { const a = picture(m.e, mw, mh, at, c, all(m.e, 'cNvPr')[0]); return a ? [{ type: 'image', attrs: a }] : [] }
      return [{ type: 'shape', attrs: { ...readShape(m.e, mw, mh, c.color), ...at } }]
    })
  }
  const pic = all(e, 'pic')[0]
  if (pic) { const a = picture(pic, w, h, base, c, info); return a ? [{ type: 'image', attrs: a }] : [] }
  const sp = all(e, 'wsp')[0] ?? all(e, 'sp')[0]
  if (sp) {
    const ee = all(e, 'effectExtent')[0]?.attrs, flat = Number(extent?.attrs.cy) === 0 && ee && ee.t === ee.b && Number(ee.t) >= 38100 ? pt(ee.t) * 2 : 0
    if (flat && base.position && !base.position.v.align) base.position.v.offset -= flat / 2
    return [{ type: 'shape', attrs: { ...readShape(sp, w, h, c.color, flat), ...base } }]
  }
  const chart = all(e, 'chart')[0], data = chart && c.chart(chart.attrs.id)
  if (data) return [{ type: 'chart', attrs: { ...data, width: pt(extent?.attrs.cx, 360), height: pt(extent?.attrs.cy, 216) } }]
  // ----- VML (old documents and fallbacks) -----
  const blip = all(e, 'imagedata')[0], shape = ['shape', 'rect', 'roundrect', 'oval', 'line'].flatMap(n => all(e, n))[0], st = shape?.attrs.style ?? '', dim = (k: string) => Number(new RegExp(`(?:^|;)\\s*${k}:([\\d.]+)`).exec(st)?.[1]) || null, src = c.media(blip?.attrs.id ?? blip?.attrs.embed)
  if (src) return [{ type: 'image', attrs: { src, width: dim('width'), height: dim('height'), alt: shape?.attrs.alt ?? '', title: '', wrap: 'inline', ...base } }]
  if (!shape) return []
  const css = (v?: string) => { const m = /^#([\da-f]{6})\b/i.exec(v ?? ''); return m ? '#' + m[1].toLowerCase() : undefined }
  return [{ type: 'shape', attrs: {
    kind: shape.name === 'oval' ? 'ellipse' : shape.name === 'line' ? 'line' : shape.name === 'roundrect' ? 'roundRect' : shape.name === 'shape' && all(shape, 'textbox').length ? 'textBox' : 'rect',
    text: all(shape, 'p').length ? all(shape, 'p').map(p => all(p, 't').map(txt).join('')).join('\n') : all(shape, 't').map(txt).join(''), width: dim('width') ?? 144, height: dim('height') ?? 72,
    fill: ['f', 'false'].includes(shape.attrs.filled) ? 'none' : css(shape.attrs.fillcolor) ?? shape.attrs.fillcolor ?? '#156082', stroke: ['f', 'false'].includes(shape.attrs.stroked) ? 'none' : css(shape.attrs.strokecolor) ?? shape.attrs.strokecolor ?? '#0e2841', strokeWidth: Number(/([0-9.]+)/.exec(shape.attrs.strokeweight ?? '')?.[1] ?? 1), rotation: Number(/rotation:([0-9.-]+)/.exec(st)?.[1] ?? 0), ...base
  } }]
}
