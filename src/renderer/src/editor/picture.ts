/**
 * DOM for pictures and shapes with Word's appearance settings: crop, borders, corrections, recolouring,
 * soft edges, shadow, glow, reflection, rotation and flips. Shared by the live node views and the static
 * renderer. Every measure inside the frame is a percentage or follows the frame, so nothing depends on the
 * picture's pixel size.
 */
import type { ObjectEffects, ShapeOptions, ShapeTextStyle } from '@core/model/schema'
import { fontStack } from '@core/model/styles'
import { isLineKind, shapePaths, shapeTextRect, SHAPES } from '@core/model/shapeGeometry'
import { SEPIA } from '@core/io/docx/effects'
import { contrastText, shapeSvg, type ShapeAttrs } from './layout/chart'
import { cssGradient } from './layout/shapes'

const PX = 96 / 72, f = (n: number) => Math.round(n * 1000) / 1000
const hexOk = (c: string | undefined | null): c is string => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)
export interface Crop { top?: number; right?: number; bottom?: number; left?: number }
export type PictureAttrs = Record<string, unknown> & { width?: number | null; height?: number | null; effects?: ObjectEffects | null }

/** SVG filter primitives for a picture's colour corrections, or '' when nothing changes. */
export function colorFilter(e: ObjectEffects | null | undefined): string {
  if (!e) return ''
  let out = ''
  const sat = e.saturation ?? 100, b = ((e.brightness ?? 100) - 100) / 100, c = ((e.contrast ?? 100) - 100) / 100, duo = e.sepia ? SEPIA : e.recolor
  if (sat !== 100 && sat !== 0) out += `<feColorMatrix type="saturate" values="${f(sat / 100)}"/>`
  if (b || c) { const slope = c >= 0 ? 1 / Math.max(0.01, 1 - c) : 1 + c, i = 0.5 - 0.5 * slope + b * (1 + slope) / 2 /* as Word draws a:lum */; const fn = `type="linear" slope="${f(slope)}" intercept="${f(i)}"`; out += `<feComponentTransfer><feFuncR ${fn}/><feFuncG ${fn}/><feFuncB ${fn}/></feComponentTransfer>` }
  if (duo || e.grayscale || sat === 0) out += '<feColorMatrix type="matrix" values="0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0.2126 0.7152 0.0722 0 0 0 0 0 1 0"/>'
  if (duo && hexOk(duo.dark) && hexOk(duo.light)) { const ch = (h: string, i: number) => f(parseInt(h.slice(1 + i * 2, 3 + i * 2), 16) / 255); out += `<feComponentTransfer>${['R', 'G', 'B'].map((n, i) => `<feFunc${n} type="table" tableValues="${ch(duo.dark, i)} ${ch(duo.light, i)}"/>`).join('')}</feComponentTransfer>` }
  return out
}
const softFilter = (radius: number) => { const r = radius * PX; return `<feMorphology in="SourceAlpha" operator="erode" radius="${f(r / 2)}" result="e"/><feGaussianBlur in="e" stdDeviation="${f(r / 3)}" result="m"/><feComposite in="SourceGraphic" in2="m" operator="in"/>` }
function rgba(hex: string, alpha: number): string { const v = parseInt(hexOk(hex) ? hex.slice(1) : '000000', 16); return `rgba(${v >> 16}, ${v >> 8 & 255}, ${v & 255}, ${f(alpha)})` }
/** CSS drop-shadow() list for shadow and glow. The offset is turned back so a rotated object keeps its light source. */
export function shadowFilter(e: ObjectEffects | null | undefined, rotation = 0): string {
  const out: string[] = []
  if (e?.shadow) { const t = -rotation * Math.PI / 180, { x, y } = e.shadow; out.push(`drop-shadow(${f((x * Math.cos(t) - y * Math.sin(t)) * PX)}px ${f((x * Math.sin(t) + y * Math.cos(t)) * PX)}px ${f(e.shadow.blur * PX / 2)}px ${rgba(e.shadow.color, e.shadow.opacity)})`) }
  if (e?.glow) { const g = `drop-shadow(0 0 ${f(e.glow.radius * PX / 2.4)}px ${rgba(e.glow.color, 0.75)})`; out.push(g, g) }
  return out.join(' ')
}
const reflect = (el: HTMLElement, on: boolean) => { (el.style as unknown as { webkitBoxReflect: string }).webkitBoxReflect = on ? 'below 2px linear-gradient(transparent 65%, rgba(0, 0, 0, 0.45))' : '' }
const flips = (e: ObjectEffects | null | undefined) => e?.flipH || e?.flipV ? `scale(${e.flipH ? -1 : 1}, ${e.flipV ? -1 : 1})` : ''

let filterSeq = 0
/** Hidden <svg> holding the filters an object uses. It sits inside the object, so clones and prints keep working. */
function filterDefs(filters: { id: string; body: string }[]): SVGSVGElement | null {
  if (!filters.length) return null
  const holder = document.createElement('span')
  holder.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" class="q-fx-defs" width="0" height="0" aria-hidden="true"><defs>${filters.map(x => `<filter id="${x.id}" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">${x.body}</filter>`).join('')}</defs></svg>`
  return holder.firstChild as SVGSVGElement
}
export const cropFractions = (crop: Crop | null | undefined) => { const v = (n?: number) => Math.min(0.99, Math.max(0, (n ?? 0) / 100)), c = { l: v(crop?.left), t: v(crop?.top), r: v(crop?.right), b: v(crop?.bottom) }; return { ...c, w: Math.max(0.01, 1 - c.l - c.r), h: Math.max(0.01, 1 - c.t - c.b) } }

/**
 * Draw a picture into `frame`: frame (size, rotation, shadow) > clip (crop, corners, soft edges) > img.
 * width/height are the visible (cropped) size, like Word's wp:extent.
 */
export function renderPicture(frame: HTMLElement, attrs: PictureAttrs, img: HTMLImageElement = frame.querySelector('img') ?? document.createElement('img')): HTMLImageElement {
  const e = attrs.effects ?? null, W = typeof attrs.width === 'number' ? attrs.width * PX : null, H = typeof attrs.height === 'number' ? attrs.height * PX : null, sized = W !== null && H !== null
  const src = String(attrs.src ?? ''); if (img.getAttribute('src') !== src) img.src = src
  img.alt = String(attrs.alt ?? ''); if (attrs.title) img.title = String(attrs.title); else img.removeAttribute('title')
  img.draggable = false
  frame.className = 'q-pic'
  frame.style.width = W !== null ? `${f(W)}px` : ''; frame.style.height = H !== null ? `${f(H)}px` : ''
  frame.style.transform = attrs.rotation ? `rotate(${Number(attrs.rotation)}deg)` : ''
  frame.style.filter = shadowFilter(e, Number(attrs.rotation ?? 0)); reflect(frame, !!e?.reflection)
  let clip = frame.querySelector<HTMLElement>(':scope > .q-pic-clip'); if (!clip) { clip = document.createElement('span'); clip.className = 'q-pic-clip' }
  // ----- crop and flip -----
  const c = cropFractions(sized ? attrs.crop as Crop | null : null)
  if (sized) Object.assign(img.style, { position: 'absolute', width: `${f(100 / c.w)}%`, height: `${f(100 / c.h)}%`, left: `${f(-c.l / c.w * 100)}%`, top: `${f(-c.t / c.h * 100)}%` })
  else Object.assign(img.style, { position: '', left: '', top: '', width: W !== null ? `${f(W)}px` : '', height: H !== null ? `${f(H)}px` : '' })
  // A flip mirrors the visible part, so it turns around the centre of the crop window.
  img.style.transform = flips(e); img.style.transformOrigin = `${f((c.l + c.w / 2) * 100)}% ${f((c.t + c.h / 2) * 100)}%`
  img.style.opacity = e?.opacity !== undefined && e.opacity < 1 ? String(e.opacity) : ''
  // ----- filters -----
  const filters: { id: string; body: string }[] = [], color = colorFilter(e), soft = e?.softEdges ? softFilter(Math.min(e.softEdges, Math.min(W ?? 200, H ?? 200) / PX / 2)) : ''
  if (color) { const id = `qfc${++filterSeq}`; filters.push({ id, body: color }); img.style.filter = `url(#${id})` } else img.style.filter = ''
  if (soft) { const id = `qfs${++filterSeq}`; filters.push({ id, body: soft }); clip.style.filter = `url(#${id})` } else clip.style.filter = ''
  // ----- outline -----
  const shape = sized && e?.shape && SHAPES[e.shape] && !isLineKind(e.shape) ? shapePaths(e.shape, W!, H!, null) : null, radius = (e?.cornerRadius ?? 0) * PX
  clip.style.clipPath = shape ? `path("${shape.filter(p => p.fill !== false).map(p => p.d).join(' ')}")` : ''
  clip.style.borderRadius = !shape && radius ? `${f(radius)}px` : ''
  const border = attrs.border as { width?: number; color?: string; style?: string } | null, bw = border ? (border.width ?? 0.75) * PX : 0; let line: HTMLElement | null = null
  if (border && bw > 0) {
    line = document.createElement('span'); line.className = 'q-pic-line'
    const col = hexOk(border.color) ? border.color : '#000000', dashed = border.style === 'dashed' ? `${f(bw * 4)} ${f(bw * 3)}` : border.style === 'dotted' ? `${f(bw)} ${f(bw * 2)}` : ''
    if (shape) line.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="0 0 ${f(W!)} ${f(H!)}" preserveAspectRatio="none" style="overflow:visible"><path d="${shape.map(p => p.d).join(' ')}" fill="none" stroke="${col}" stroke-width="${f(bw)}" stroke-linejoin="round"${dashed ? ` stroke-dasharray="${dashed}"` : ''}/></svg>`
    // Word centres the line on the picture's edge.
    else Object.assign(line.style, { inset: `${f(-bw / 2)}px`, border: `${f(bw)}px ${border.style === 'dashed' ? 'dashed' : border.style === 'dotted' ? 'dotted' : 'solid'} ${col}`, borderRadius: radius ? `${f(radius + bw / 2)}px` : '' })
  }
  if (img.parentElement !== clip) clip.replaceChildren(img)
  frame.replaceChildren(...[clip, line, filterDefs(filters)].filter(x => x !== null))
  // Inline pictures leave room for the outer half of their line, as Word does.
  frame.style.margin = bw && (!attrs.wrap || attrs.wrap === 'inline') ? `${f(bw / 2)}px` : ''
  return img
}

export type ShapeRenderAttrs = ShapeAttrs & { width?: number; height?: number; rotation?: number; textStyle?: ShapeTextStyle | null; wrap?: string; align?: string | null }
const DEFAULT_MARGINS = { left: 7.2, top: 3.6, right: 7.2, bottom: 3.6 }
/** Where a shape's text goes: box in px, insets in points, alignment. */
export function textLayout(a: ShapeRenderAttrs, W: number, H: number) {
  const kind = a.kind ?? 'rect', o = (a.options ?? {}) as ShapeOptions, t = a.textStyle ?? {}
  return { rect: kind === 'textBox' || kind === 'custom' ? { l: 0, t: 0, r: W, b: H } : shapeTextRect(kind, W, H, o), margins: o.margins ?? DEFAULT_MARGINS, align: t.align ?? (kind === 'textBox' ? 'left' : 'center'), vAlign: t.vAlign ?? (kind === 'textBox' ? 'top' : 'center') }
}
export const hasShapeText = (kind: string | undefined): boolean => !isLineKind(kind ?? 'rect')
export function renderShape(el: HTMLElement, attrs: ShapeRenderAttrs, force = false): void {
  const W = (attrs.width ?? 144) * PX, H = (attrs.height ?? 72) * PX, e = attrs.effects ?? null, t = attrs.textStyle ?? null, legacy = ['rect', 'roundRect', 'ellipse', 'triangle', 'textBox'].includes(attrs.kind ?? 'rect') && !attrs.options && !t && !e
  el.className = `q-shape q-shape-${attrs.kind ?? 'rect'}`
  el.style.width = `${f(W)}px`; el.style.height = `${f(H)}px`
  el.style.transform = attrs.rotation ? `rotate(${attrs.rotation}deg)` : ''
  el.innerHTML = shapeSvg(attrs, W, H)
  const svg = el.firstElementChild as SVGSVGElement, plain = (attrs.fill === 'none' || !attrs.fill) && !e?.gradient && (attrs.stroke === 'none' || !attrs.strokeWidth)
  svg.style.transform = flips(e); if (e?.opacity !== undefined && e.opacity < 1) for (const p of Array.from(svg.querySelectorAll('[fill]:not([fill="none"])'))) p.setAttribute('fill-opacity', String(f(e.opacity * Number(p.getAttribute('fill-opacity') ?? 1))))
  const shadow = shadowFilter(e, attrs.rotation ?? 0), soft = e?.softEdges && !plain ? `qfs${++filterSeq}` : ''
  svg.style.filter = [soft ? `url(#${soft})` : '', plain ? '' : shadow].filter(Boolean).join(' ')
  if (soft) el.appendChild(filterDefs([{ id: soft, body: softFilter(Math.min(e!.softEdges!, Math.min(W, H) / PX / 2)) }])!)
  reflect(el, !!e?.reflection)
  if ((!attrs.text && !force) || !hasShapeText(attrs.kind)) return
  const box = document.createElement('span'); box.className = 'q-shape-text'
  if (legacy) {
    box.textContent = attrs.text ?? ''; box.style.color = attrs.kind === 'textBox' ? '#000000' : contrastText(attrs.fill)
    if (attrs.kind === 'textBox') box.style.justifyContent = 'flex-start'
    if (!force) { el.appendChild(box); return }
    box.textContent = ''
  }
  const lay = textLayout(attrs, W, H), { rect: r, margins: m } = lay, body = document.createElement('span'); body.className = 'q-shape-body'; body.textContent = attrs.text ?? ''
  Object.assign(box.style, { left: `${f(r.l)}px`, top: `${f(r.t)}px`, width: `${f(r.r - r.l)}px`, height: `${f(r.b - r.t)}px`, right: 'auto', bottom: 'auto', padding: `${m.top}pt ${m.right}pt ${m.bottom}pt ${m.left}pt`, overflow: 'visible', alignItems: { top: 'flex-start', center: 'center', bottom: 'flex-end' }[lay.vAlign], justifyContent: { left: 'flex-start', center: 'center', right: 'flex-end' }[lay.align], textAlign: lay.align, color: hexOk(t?.color) ? t.color : attrs.kind === 'textBox' ? '#000000' : contrastText(e?.gradient?.from ?? attrs.fill) })
  const s = body.style
  if (t?.font) s.fontFamily = fontStack(t.font); if (t?.size) s.fontSize = `${t.size}pt`; if (t?.bold) s.fontWeight = '700'; if (t?.italic) s.fontStyle = 'italic'
  // paint-order keeps the stroke outside the letters, as Word draws text outlines.
  if (hexOk(t?.outline)) { s.setProperty('-webkit-text-stroke', `${f(Math.max(1, (t.size ?? 11) / 18))}px ${t.outline}`); s.setProperty('paint-order', 'stroke fill') }
  if (t?.gradient) { s.backgroundImage = cssGradient(t.gradient); s.setProperty('-webkit-background-clip', 'text'); s.color = 'transparent'; if (hexOk(t.outline)) { s.setProperty('-webkit-text-stroke', ''); s.filter = `drop-shadow(0 0 0.6px ${t.outline}) drop-shadow(0 0 0.6px ${t.outline})` } }
  if (plain && shadow) box.style.filter = shadow
  box.appendChild(body); el.appendChild(box)
}
