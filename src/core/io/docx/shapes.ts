/** Shapes <-> wps:wsp: preset and custom geometry, fills, lines, arrowheads and text formatting. */
import { all, child, esc, kids, tag, txt, w, type X } from './xml'
import { rgb, writeRun, type Props } from './properties'
import type { ArrowEnd, ObjectEffects, ShapeOptions, ShapeTextStyle } from '../../model/schema'
import { arcSegment, SHAPES, shapePaths } from '../../model/shapeGeometry'
import { effectList, gradientFill, readEffects, readGradient, solidFill, textEffectXml } from './effects'
import type { ColorReader } from './theme'

const emu = (v: number) => Math.round(v * 12700)
const DASH: Record<string, string> = { dot: 'sysDot', dash: 'dash', dashDot: 'dashDot', longDash: 'lgDash', longDashDot: 'lgDashDot' }
const DASH_IN: Record<string, ShapeOptions['dash']> = { dot: 'dot', sysDot: 'dot', dash: 'dash', sysDash: 'dash', dashDot: 'dashDot', sysDashDot: 'dashDot', sysDashDotDot: 'dashDot', lgDash: 'longDash', lgDashDot: 'longDashDot', lgDashDotDot: 'longDashDot' }
/** Text colour a shape uses when none is set: readable on its fill (matches the editor). */
export function defaultTextColor(kind: string, fill: string | undefined): string {
  const m = /^#?([\da-f]{6})$/i.exec(fill ?? ''); if (kind === 'textBox' || !m) return '#000000'
  const v = parseInt(m[1], 16); return 0.299 * (v >> 16) + 0.587 * (v >> 8 & 255) + 0.114 * (v & 255) < 140 ? '#ffffff' : '#000000'
}
const DEFAULT_MARGINS = { left: 7.2, top: 3.6, right: 7.2, bottom: 3.6 }

function geometry(a: Props): string {
  const o = (a.options ?? {}) as ShapeOptions
  if (o.path?.length) return tag('a:custGeom', {}, tag('a:avLst') + tag('a:gdLst') + tag('a:ahLst') + tag('a:cxnLst') + tag('a:rect', { l: 0, t: 0, r: 'r', b: 'b' }) + tag('a:pathLst', {}, o.path.map(p => pathXml(p)).join('')))
  const prst = o.preset ?? (a.kind === 'textBox' ? 'rect' : a.kind === 'line' || a.kind === 'arrow' ? 'line' : SHAPES[a.kind] ? a.kind : 'rect')
  return tag('a:prstGeom', { prst }, tag('a:avLst', {}, Object.entries(o.adjust ?? {}).filter(([k, v]) => /^\w+$/.test(k) && Number.isFinite(v)).map(([name, v]) => tag('a:gd', { name, fmla: 'val ' + Math.round(v) })).join('')))
}
function pathXml(p: { w: number; h: number; d: string }): string {
  const k = 1000, pt = (x: number, y: number) => tag('a:pt', { x: Math.round(x * k), y: Math.round(y * k) }); let body = '', x = 0, y = 0
  for (const [, c, args] of p.d.matchAll(/([MLCQAZ])([^MLCQAZ]*)/g)) {
    const n = (args.match(/-?[\d.]+(?:e-?\d+)?/gi) ?? []).map(Number)
    if (c === 'Z') { body += tag('a:close'); continue }
    if (c === 'A') {
      // SVG endpoint arc (no rotation, never more than half a turn) -> centre and angles.
      const [rx, ry, , , sweep, ex, ey] = n, dx = (x - ex) / 2 / rx, dy = (y - ey) / 2 / ry, d2 = dx * dx + dy * dy, q = Math.sqrt(Math.max(0, 1 / Math.max(d2, 1e-9) - 1)) * (sweep ? -1 : 1), cx = q * dy + (x + ex) / 2 / rx, cy = -q * dx + (y + ey) / 2 / ry
      const visual = (px: number, py: number) => Math.atan2((py / ry - cy) * ry, (px / rx - cx) * rx) * 180 / Math.PI, s = visual(x, y); let sw = visual(ex, ey) - s; if (sweep && sw < 0) sw += 360; if (!sweep && sw > 0) sw -= 360
      body += tag('a:arcTo', { wR: Math.round(rx * k), hR: Math.round(ry * k), stAng: Math.round(((s + 360) % 360) * 60000), swAng: Math.round(sw * 60000) }); x = ex; y = ey; continue
    }
    const size = c === 'C' ? 6 : c === 'Q' ? 4 : 2, name = ({ M: 'a:moveTo', L: 'a:lnTo', C: 'a:cubicBezTo', Q: 'a:quadBezTo' } as Record<string, string>)[c]
    for (let i = 0; i + size <= n.length; i += size) { let pts = ''; for (let j = 0; j < size; j += 2) pts += pt(n[i + j], n[i + j + 1]); body += tag(name, {}, pts); x = n[i + size - 2]; y = n[i + size - 1] }
  }
  return tag('a:path', { w: Math.round(p.w * k), h: Math.round(p.h * k) }, body)
}

export function shapeXml(a: Props): string {
  const e = (a.effects ?? {}) as ObjectEffects, o = (a.options ?? {}) as ShapeOptions, t = (a.textStyle ?? {}) as ShapeTextStyle, alpha = e.opacity ?? 1
  const legacyLine = (a.kind === 'line' || a.kind === 'arrow') && !o.path?.length
  // The first releases show an unset text box fill as white.
  const fillColor = a.kind === 'textBox' && (!a.fill || a.fill === '#156082') ? '#ffffff' : a.fill, tail = o.tailEnd ?? (a.kind === 'arrow' ? 'triangle' : undefined)
  const end = (name: string, type?: ArrowEnd) => type && type !== 'none' ? tag('a:' + name, { type, w: 'med', len: 'med' }) : ''
  const line = tag('a:ln', { w: emu(a.strokeWidth ?? 1) }, (a.strokeWidth === 0 ? tag('a:noFill') : solidFill(a.stroke)) + (o.dash && DASH[o.dash] ? tag('a:prstDash', { val: DASH[o.dash] }) : '') + (tail || o.headEnd ? tag('a:round') : '') + end('headEnd', o.headEnd) + end('tailEnd', tail))
  const props = tag('a:xfrm', { rot: Math.round((a.rotation ?? 0) * 60000), flipH: e.flipH ? 1 : undefined, flipV: e.flipV ? 1 : undefined }, tag('a:off', { x: 0, y: 0 }) + tag('a:ext', { cx: emu(a.width ?? 144), cy: legacyLine ? 0 : emu(a.height ?? 72) }))
    + geometry(a) + (!legacyLine && SHAPES[a.kind]?.group === 'Lines' ? tag('a:noFill') : e.gradient ? gradientFill(e.gradient, alpha) : solidFill(fillColor, alpha)) + line + effectList(e)
  const color = t.color ?? defaultTextColor(a.kind, e.gradient?.from ?? fillColor), align = t.align ?? (a.kind === 'textBox' ? 'left' : 'center'), anchor = t.vAlign ?? (a.kind === 'textBox' ? 'top' : 'center')
  const run = writeRun({ ...(t.font ? { fontFamily: t.font } : {}), ...(t.size ? { fontSize: t.size } : {}), ...(t.bold ? { bold: true } : {}), ...(t.italic ? { italic: true } : {}), color }) + textEffectXml({ outline: t.outline, gradient: t.gradient, shadow: !!e.shadow && a.fill === 'none' })
  const text = a.text || a.kind === 'textBox' ? tag('wps:txbx', {}, tag('w:txbxContent', {}, String(a.text ?? '').split('\n').map(l => tag('w:p', {}, tag('w:pPr', {}, tag('w:spacing', { 'w:before': 0, 'w:after': 0, 'w:line': 264, 'w:lineRule': 'auto' }) + w('jc', align)) + tag('w:r', {}, tag('w:rPr', {}, run) + tag('w:t', { 'xml:space': 'preserve' }, esc(l))))).join(''))) : ''
  const m = o.margins ?? DEFAULT_MARGINS
  return tag('wps:wsp', {}, tag('wps:cNvSpPr', { txBox: a.kind === 'textBox' ? 1 : undefined }) + tag('wps:spPr', {}, props) + text + tag('wps:bodyPr', { rot: 0, vert: 'horz', wrap: 'square', lIns: emu(m.left), tIns: emu(m.top), rIns: emu(m.right), bIns: emu(m.bottom), anchor: { top: 't', center: 'ctr', bottom: 'b' }[anchor], anchorCtr: 0 }, (t.warp ? tag('a:prstTxWarp', { prst: t.warp }, tag('a:avLst')) : '') + tag('a:noAutofit')))
}

// ----- import -----
/** Evaluate custom geometry guides (ECMA-376 20.1.9.11). */
function guides(geom: X, w: number, h: number): (v: string | undefined) => number {
  const v = new Map<string, number>(Object.entries({ w, h, l: 0, t: 0, r: w, b: h, hc: w / 2, vc: h / 2, wd2: w / 2, hd2: h / 2, wd4: w / 4, hd4: h / 4, wd3: w / 3, hd3: h / 3, wd6: w / 6, hd6: h / 6, wd8: w / 8, hd8: h / 8, wd5: w / 5, hd5: h / 5, wd10: w / 10, hd10: h / 10, ss: Math.min(w, h), ls: Math.max(w, h), ssd2: Math.min(w, h) / 2, ssd4: Math.min(w, h) / 4, ssd6: Math.min(w, h) / 6, ssd8: Math.min(w, h) / 8, ssd16: Math.min(w, h) / 16, ssd32: Math.min(w, h) / 32, cd2: 10800000, cd4: 5400000, cd8: 2700000, '3cd4': 16200000, '3cd8': 8100000, '5cd8': 13500000, '7cd8': 18900000 }))
  const get = (s: string | undefined) => { const n = Number(s); return Number.isFinite(n) && s !== undefined && s !== '' ? n : v.get(s ?? '') ?? 0 }, rad = (n: number) => n / 60000 * Math.PI / 180, deg = (n: number) => n * 180 / Math.PI * 60000
  for (const gd of [...kids(child(geom, 'avLst'), 'gd'), ...kids(child(geom, 'gdLst'), 'gd')]) {
    const [op, ...args] = (gd.attrs.fmla ?? '').trim().split(/\s+/), [x, y, z] = [0, 1, 2].map(i => get(args[i]))
    const r = op === 'val' ? x : op === '*/' ? x * y / (z || 1) : op === '+-' ? x + y - z : op === '+/' ? (x + y) / (z || 1) : op === '?:' ? x > 0 ? y : z : op === 'abs' ? Math.abs(x) : op === 'at2' ? deg(Math.atan2(y, x)) : op === 'cat2' ? x * Math.cos(Math.atan2(z, y)) : op === 'sat2' ? x * Math.sin(Math.atan2(z, y)) : op === 'cos' ? x * Math.cos(rad(y)) : op === 'sin' ? x * Math.sin(rad(y)) : op === 'tan' ? x * Math.tan(rad(y)) : op === 'max' ? Math.max(x, y) : op === 'min' ? Math.min(x, y) : op === 'mod' ? Math.hypot(x, y, z) : op === 'pin' ? Math.min(z, Math.max(x, y)) : op === 'sqrt' ? Math.sqrt(Math.max(0, x)) : 0
    v.set(gd.attrs.name, r)
  }
  return get
}
export function readCustomGeometry(geom: X, cx: number, cy: number): { w: number; h: number; d: string }[] {
  const get = guides(geom, cx, cy), f = (n: number) => String(Math.round(n * 100) / 100), out: { w: number; h: number; d: string }[] = []
  for (const path of kids(child(geom, 'pathLst'), 'path')) {
    const pw = Number(path.attrs.w) || cx, ph = Number(path.attrs.h) || cy, k = 1000 / Math.max(pw, ph, 1); let d = '', x = 0, y = 0
    const pts = (s: X) => kids(s, 'pt').map(p => [get(p.attrs.x) * k, get(p.attrs.y) * k])
    for (const s of path.children) {
      if (s.name === 'close') { d += 'Z'; continue }
      if (s.name === 'arcTo') { const r = arcSegment(x, y, get(s.attrs.wR) * k, get(s.attrs.hR) * k, get(s.attrs.stAng) / 60000, get(s.attrs.swAng) / 60000); d += r.d; x = r.x; y = r.y; continue }
      const c = ({ moveTo: 'M', lnTo: 'L', cubicBezTo: 'C', quadBezTo: 'Q' } as Record<string, string>)[s.name], p = pts(s); if (!c || !p.length) continue
      d += c + p.map(q => q.map(f).join(' ')).join(' '); [x, y] = p.at(-1)!
    }
    if (d && d.length < 200000) out.push({ w: pw * k, h: ph * k, d })
  }
  return out
}
const shapeText = (sp: X) => all(sp, 'p').length ? all(sp, 'p').map(p => runsText(p)).join('\n') : all(sp, 't').map(txt).join('')
function runsText(x: X): string { return x.children.map(c => c.name === 't' ? txt(c) : c.name === 'tab' ? '\t' : c.name === 'br' ? '\n' : ['rPr', 'pPr', 'instrText', 'delText', 'Fallback'].includes(c.name) ? '' : runsText(c)).join('') }

/** Shape node attributes of one wps:wsp. Unknown presets keep their name so they are written back unchanged. */
export function readShape(sp: X, width: number, height: number, color: ColorReader, lineHeight = 0): Props {
  const pr = child(sp, 'spPr'), style = child(sp, 'style'), geom = child(pr, 'prstGeom'), cust = child(pr, 'custGeom'), prst = geom?.attrs.prst ?? '', ln = child(pr, 'ln'), body = child(sp, 'bodyPr')
  const o: ShapeOptions = {}, e: ObjectEffects = readEffects(pr, color), t: ShapeTextStyle = {}
  const cxn = !!child(sp, 'cNvCnPr') || ['line', 'straightConnector1'].includes(prst), textBox = child(sp, 'cNvSpPr')?.attrs.txBox === '1'
  const end = (n: string) => { const type = child(ln, n)?.attrs.type as ArrowEnd | undefined; return type && type !== 'none' ? type : undefined }, head = end('headEnd'), tail = end('tailEnd')
  let kind = textBox && (!prst || prst === 'rect') ? 'textBox' : prst === 'line' || prst === 'straightConnector1' ? 'straightConnector1' : SHAPES[prst] ? prst : cust ? 'custom' : 'rect'
  if (prst && !SHAPES[prst] && prst !== 'line') o.preset = prst
  if (cust) { const path = readCustomGeometry(cust, width * 12700, height * 12700); if (path.length) o.path = path; else kind = 'rect' }
  if (kind === 'straightConnector1' && lineHeight) { kind = tail === 'triangle' && !head ? 'arrow' : 'line'; height = lineHeight }
  if (head) o.headEnd = head
  if (tail && kind !== 'arrow') o.tailEnd = tail
  const dash = DASH_IN[child(ln, 'prstDash')?.attrs.val ?? '']; if (dash) o.dash = dash
  const adjust = Object.fromEntries(kids(child(geom, 'avLst'), 'gd').map(g => [g.attrs.name, Number(/val (-?\d+)/.exec(g.attrs.fmla ?? '')?.[1])]).filter(([, v]) => Number.isFinite(v))); if (Object.keys(adjust).length) o.adjust = adjust
  const grad = child(pr, 'gradFill'), solid = child(pr, 'solidFill'), ref = child(style, 'fillRef'), lnRef = child(style, 'lnRef')
  const g = grad ? readGradient(grad, color) : undefined, fillC = solid ? color(solid) : undefined
  if (g) { e.gradient = g; const a = color(all(grad, 'gs')[0])?.alpha ?? 1; if (a < 1) e.opacity = a }
  if (fillC && fillC.alpha < 1) e.opacity = Math.round(fillC.alpha * 100) / 100
  const fill = child(pr, 'noFill') ? 'none' : fillC?.hex ?? g?.from ?? (ref && ref.attrs.idx !== '0' ? color(ref)?.hex : undefined) ?? (child(pr, 'blipFill') || child(pr, 'pattFill') ? color(child(child(pr, 'pattFill'), 'fgClr'))?.hex ?? '#d9d9d9' : textBox || cxn || !style ? 'none' : '#156082')
  const lineC = child(ln, 'noFill') ? 'none' : color(child(ln, 'solidFill'))?.hex ?? (lnRef && lnRef.attrs.idx !== '0' ? color(lnRef)?.hex : undefined) ?? (ln && !textBox && !style ? 'none' : style ? '#0e2841' : 'none')
  // ----- text -----
  const ps = all(sp, 'p'), run = ps.flatMap(p => all(p, 'r')).find(x => txt(x).trim()) ?? all(sp, 'r')[0], rp = child(run, 'rPr'), jc = child(child(ps[0], 'pPr'), 'jc')?.attrs.val, bare = !body || !Object.keys(body.attrs).length
  if (ps.length) {
    const align = jc === 'center' ? 'center' : jc === 'right' || jc === 'end' ? 'right' : 'left', vAlign = ({ ctr: 'center', b: 'bottom' } as Record<string, 'center' | 'bottom'>)[body?.attrs.anchor ?? ''] ?? 'top'
    if (!bare || jc) { if (align !== (kind === 'textBox' ? 'left' : 'center')) t.align = align; if (vAlign !== (kind === 'textBox' ? 'top' : 'center')) t.vAlign = vAlign }
    const font = child(rp, 'rFonts')?.attrs, sz = Number(child(rp, 'sz')?.attrs.val), on = (n: string) => { const c = child(rp, n); return !!c && !['0', 'false', 'off'].includes(c.attrs.val) }
    if (font?.ascii ?? font?.hAnsi) t.font = font!.ascii ?? font!.hAnsi
    if (sz) t.size = sz / 2
    if (on('b')) t.bold = true
    if (on('i')) t.italic = true
    const c = child(rp, 'color')?.attrs.val, direct = /^[\da-f]{6}$/i.test(c ?? '') ? '#' + c!.toLowerCase() : undefined, inherited = style && child(style, 'fontRef') ? color(child(style, 'fontRef'))?.hex : undefined, used = direct ?? inherited
    if (used && used !== defaultTextColor(kind, g?.from ?? fill)) t.color = used
    const outline = child(rp, 'textOutline'), tf = child(child(rp, 'textFill'), 'gradFill'); if (outline && !child(outline, 'noFill')) { const oc = color(child(outline, 'solidFill')); if (oc) t.outline = oc.hex }
    if (tf) { const tg = readGradient(tf, color); if (tg) t.gradient = tg }
    const warp = child(body, 'prstTxWarp')?.attrs.prst; if (warp && warp !== 'textNoShape') t.warp = warp
  }
  if (!bare) { const m = { left: 7.2, top: 3.6, right: 7.2, bottom: 3.6 }; for (const [k, n] of [['left', 'lIns'], ['top', 'tIns'], ['right', 'rIns'], ['bottom', 'bIns']] as const) if (body!.attrs[n] !== undefined) m[k] = Math.round(Number(body!.attrs[n]) / 12700 * 10) / 10; if (Object.entries(m).some(([k, v]) => v !== DEFAULT_MARGINS[k as keyof typeof m])) o.margins = m }
  const some = (x: object) => Object.keys(x).length ? x : null
  return { kind, text: shapeText(sp), width, height, fill, stroke: lineC, strokeWidth: ln?.attrs.w ? Number(ln.attrs.w) / 12700 : lineC === 'none' ? 0 : lnRef ? 1.5 : 1, rotation: Number(child(pr, 'xfrm')?.attrs.rot ?? 0) / 60000, effects: some(e), options: some(o), textStyle: some(t) }
}
export { shapePaths }
