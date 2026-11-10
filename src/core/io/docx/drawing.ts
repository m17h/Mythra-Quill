import { all, child, txt, tag, esc, type X } from './xml'
import { rgb, type Props } from './properties'
const emu = (v: number) => Math.round(v * 12700)
/** Shared DrawingML wrapper, with Word's anchor child sequence (wrap precedes docPr). */
export function drawing(a: Props, id: number, name: string, uri: string, body: string): string {
  const distances = { distT: emu(a.distance?.top ?? 0), distB: emu(a.distance?.bottom ?? 0), distL: emu(a.distance?.left ?? (a.wrap === 'inline' ? 0 : 9)), distR: emu(a.distance?.right ?? (a.wrap === 'inline' ? 0 : 9)) }
  const size = tag('wp:extent', { cx: Math.max(1, emu(a.width ?? 144)), cy: Math.max(1, emu(a.height ?? 108)) }) + tag('wp:effectExtent', { l: 0, t: 0, r: 0, b: 0 })
  const graphic = tag('wp:docPr', { id, name, descr: a.alt, title: a.title }) + tag('wp:cNvGraphicFramePr') + tag('a:graphic', {}, tag('a:graphicData', { uri }, body))
  if ((!a.wrap || a.wrap === 'inline') && !a.position) return tag('w:drawing', {}, tag('wp:inline', distances, size + graphic))
  const polygon = a.position?.wrapPolygon ?? { edited: '0', points: [{ kind: 'start', x: 0, y: 0 }, { kind: 'lineTo', x: 21600, y: 0 }, { kind: 'lineTo', x: 21600, y: 21600 }, { kind: 'lineTo', x: 0, y: 21600 }, { kind: 'lineTo', x: 0, y: 0 }] }
  const poly = tag('wp:wrapPolygon', { edited: polygon.edited ?? '0' }, polygon.points.map((p: Props) => tag(p.kind === 'start' ? 'wp:start' : 'wp:lineTo', { x: p.x, y: p.y })).join(''))
  const wrapping = ['tight', 'through'].includes(a.wrap) ? tag(a.wrap === 'tight' ? 'wp:wrapTight' : 'wp:wrapThrough', { wrapText: 'bothSides' }, poly) : a.wrap === 'square' ? tag('wp:wrapSquare', { wrapText: 'bothSides' }) : ['topAndBottom', 'topBottom'].includes(a.wrap) ? tag('wp:wrapTopAndBottom') : tag('wp:wrapNone')
  const position = (axis: string, p: Props) => tag('wp:position' + axis, { relativeFrom: p.relative }, p.align ? tag('wp:align', {}, esc(p.align)) : tag('wp:posOffset', {}, String(emu(p.offset ?? 0))))
  return tag('w:drawing', {}, tag('wp:anchor', { ...distances, simplePos: 0, relativeHeight: id, behindDoc: a.position?.behindText ?? (a.wrap === 'behind') ? 1 : 0, locked: 0, layoutInCell: 1, allowOverlap: 1 }, tag('wp:simplePos', { x: 0, y: 0 }) + position('H', a.position?.h ?? { relative: 'column', align: a.align ?? 'left' }) + position('V', a.position?.v ?? { relative: 'paragraph', offset: 0 }) + size + wrapping + graphic))
}
export function readGeometry(e: X): Props {
  const anchor = all(e, 'anchor')[0], container = anchor ?? all(e, 'inline')[0]
  if (!container) return {}
  const distance = { top: Number(container.attrs.distT ?? 0) / 12700, bottom: Number(container.attrs.distB ?? 0) / 12700, left: Number(container.attrs.distL ?? 0) / 12700, right: Number(container.attrs.distR ?? 0) / 12700 }
  if (!anchor) return { wrap: 'inline', position: null, distance }
  const axis = (name: string, relative: string) => { const p = child(anchor, name), align = txt(child(p, 'align')); return { relative: p?.attrs.relativeFrom ?? relative, offset: Number(txt(child(p, 'posOffset'))) / 12700, ...(align ? { align } : {}) } }
  const polygon = all(anchor, 'wrapPolygon')[0]
  return { distance, align: txt(child(child(anchor, 'positionH'), 'align')) || null, wrap: child(anchor, 'wrapSquare') ? 'square' : child(anchor, 'wrapTight') ? 'tight' : child(anchor, 'wrapThrough') ? 'through' : child(anchor, 'wrapTopAndBottom') ? 'topBottom' : ['1', 'true'].includes(anchor.attrs.behindDoc) ? 'behind' : 'inFront', position: { h: axis('positionH', 'column'), v: axis('positionV', 'paragraph'), behindText: ['1', 'true'].includes(anchor.attrs.behindDoc), ...(polygon ? { wrapPolygon: { edited: polygon.attrs.edited, points: polygon.children.filter(p => p.name === 'start' || p.name === 'lineTo').map(p => ({ kind: p.name, x: Number(p.attrs.x), y: Number(p.attrs.y) })) } } : {}) } }
}
export function shapeXml(a: Props): string {
  const geom = a.kind === 'textBox' ? 'rect' : a.kind === 'arrow' ? 'line' : ['rect', 'roundRect', 'ellipse', 'line', 'triangle'].includes(a.kind) ? a.kind : 'rect'
  const fill = a.fill && a.fill !== 'none' ? tag('a:solidFill', {}, tag('a:srgbClr', { val: rgb(a.fill) })) : tag('a:noFill')
  const stroke = a.stroke && a.stroke !== 'none' ? tag('a:solidFill', {}, tag('a:srgbClr', { val: rgb(a.stroke) })) : tag('a:noFill')
  const props = tag('a:xfrm', { rot: Math.round((a.rotation ?? 0) * 60000) }, tag('a:off', { x: 0, y: 0 }) + tag('a:ext', { cx: emu(a.width ?? 144), cy: emu(a.height ?? 72) })) + tag('a:prstGeom', { prst: geom }, tag('a:avLst')) + fill + tag('a:ln', { w: emu(a.strokeWidth ?? 1) }, stroke + (a.kind === 'arrow' ? tag('a:tailEnd', { type: 'triangle', w: 'med', len: 'med' }) : ''))
  const text = a.text || a.kind === 'textBox' ? tag('wps:txbx', {}, tag('w:txbxContent', {}, String(a.text ?? '').split('\n').map(line => tag('w:p', {}, tag('w:r', {}, tag('w:t', { 'xml:space': 'preserve' }, esc(line))))).join(''))) : ''
  return tag('wps:wsp', {}, tag('wps:cNvSpPr', { txBox: a.kind === 'textBox' ? 1 : undefined }) + tag('wps:spPr', {}, props) + text + tag('wps:bodyPr', {}, tag('a:noAutofit')))
}
export const SHAPE_URI = 'http://schemas.microsoft.com/office/word/2010/wordprocessingShape'
