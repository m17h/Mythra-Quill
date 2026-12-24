import { all, child, txt, tag, esc, type X } from './xml'
import type { Props } from './properties'
import { effectExtent } from './effects'
const emu = (v: number) => Math.round(v * 12700)
/** Shared DrawingML wrapper, with Word's anchor child sequence (wrap precedes docPr). */
export function drawing(a: Props, id: number, name: string, uri: string, body: string): string {
  const distances = { distT: emu(a.distance?.top ?? 0), distB: emu(a.distance?.bottom ?? 0), distL: emu(a.distance?.left ?? (a.wrap === 'inline' ? 0 : 9)), distR: emu(a.distance?.right ?? (a.wrap === 'inline' ? 0 : 9)) }
  // Quill's horizontal line runs through the middle of its box: Word gets a flat line with the box as extra space.
  const flat = (a.kind === 'line' || a.kind === 'arrow') && !a.options?.path?.length, half = emu((a.height ?? 72) / 2)
  const size = tag('wp:extent', { cx: Math.max(1, emu(a.width ?? 144)), cy: flat ? 0 : Math.max(1, emu(a.height ?? 108)) }) + tag('wp:effectExtent', flat ? { l: 0, t: half, r: 0, b: half } : effectExtent(a))
  const graphic = tag('wp:docPr', { id, name, descr: a.alt, title: a.title }) + tag('wp:cNvGraphicFramePr') + tag('a:graphic', {}, tag('a:graphicData', { uri }, body))
  if ((!a.wrap || a.wrap === 'inline') && !a.position) return tag('w:drawing', {}, tag('wp:inline', distances, size + graphic))
  const polygon = a.position?.wrapPolygon ?? { edited: '0', points: [{ kind: 'start', x: 0, y: 0 }, { kind: 'lineTo', x: 21600, y: 0 }, { kind: 'lineTo', x: 21600, y: 21600 }, { kind: 'lineTo', x: 0, y: 21600 }, { kind: 'lineTo', x: 0, y: 0 }] }
  const poly = tag('wp:wrapPolygon', { edited: polygon.edited ?? '0' }, polygon.points.map((p: Props) => tag(p.kind === 'start' ? 'wp:start' : 'wp:lineTo', { x: p.x, y: p.y })).join(''))
  const wrapping = ['tight', 'through'].includes(a.wrap) ? tag(a.wrap === 'tight' ? 'wp:wrapTight' : 'wp:wrapThrough', { wrapText: 'bothSides' }, poly) : a.wrap === 'square' ? tag('wp:wrapSquare', { wrapText: 'bothSides' }) : ['topAndBottom', 'topBottom'].includes(a.wrap) ? tag('wp:wrapTopAndBottom') : tag('wp:wrapNone')
  const position = (axis: string, p: Props) => tag('wp:position' + axis, { relativeFrom: p.relative }, p.align ? tag('wp:align', {}, esc(p.align)) : tag('wp:posOffset', {}, String(emu(p.offset ?? 0) + (flat && axis === 'V' ? half : 0))))
  return tag('w:drawing', {}, tag('wp:anchor', { ...distances, simplePos: 0, relativeHeight: Math.max(0, 251658240 + Math.round(a.position?.z ?? 0) * 1024 + id % 1024), behindDoc: a.position?.behindText ?? (a.wrap === 'behind') ? 1 : 0, locked: 0, layoutInCell: 1, allowOverlap: 1 }, tag('wp:simplePos', { x: 0, y: 0 }) + position('H', a.position?.h ?? { relative: 'column', align: a.align ?? 'left' }) + position('V', a.position?.v ?? { relative: 'paragraph', offset: 0 }) + size + wrapping + graphic))
}
/** Word raises relativeHeight by 1024 per object; keep the order as a small number. */
const stack = (anchor: X) => { const n = Math.floor((Number(anchor.attrs.relativeHeight ?? 0) - 251658240) / 1024); return Number.isFinite(n) ? Math.min(100000, Math.max(0, n)) : 0 }
export function readGeometry(e: X): Props {
  const anchor = all(e, 'anchor')[0], container = anchor ?? all(e, 'inline')[0]
  if (!container) return {}
  const distance = { top: Number(container.attrs.distT ?? 0) / 12700, bottom: Number(container.attrs.distB ?? 0) / 12700, left: Number(container.attrs.distL ?? 0) / 12700, right: Number(container.attrs.distR ?? 0) / 12700 }
  if (!anchor) return { wrap: 'inline', position: null, distance }
  const axis = (name: string, relative: string) => { const p = child(anchor, name), align = txt(child(p, 'align')); return { relative: p?.attrs.relativeFrom ?? relative, offset: Number(txt(child(p, 'posOffset'))) / 12700, ...(align ? { align } : {}) } }
  const polygon = all(anchor, 'wrapPolygon')[0]
  return { distance, align: txt(child(child(anchor, 'positionH'), 'align')) || null, wrap: child(anchor, 'wrapSquare') ? 'square' : child(anchor, 'wrapTight') ? 'tight' : child(anchor, 'wrapThrough') ? 'through' : child(anchor, 'wrapTopAndBottom') ? 'topBottom' : ['1', 'true'].includes(anchor.attrs.behindDoc) ? 'behind' : 'inFront', position: { h: axis('positionH', 'column'), v: axis('positionV', 'paragraph'), behindText: ['1', 'true'].includes(anchor.attrs.behindDoc), ...(stack(anchor) ? { z: stack(anchor) } : {}), ...(polygon ? { wrapPolygon: { edited: polygon.attrs.edited, points: polygon.children.filter(p => p.name === 'start' || p.name === 'lineTo').map(p => ({ kind: p.name, x: Number(p.attrs.x), y: Number(p.attrs.y) })) } } : {}) } }
}
export { shapeXml } from './shapes'
export const SHAPE_URI = 'http://schemas.microsoft.com/office/word/2010/wordprocessingShape'
