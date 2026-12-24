/** Page borders of one page as SVG (PURE). Units: CSS px; line widths and spaces come in points. */
import type { PageBorders, PageBorderSide } from '@core/model/schema'
const PX = 96 / 72, f = (n: number) => Math.round(n * 100) / 100
export type BorderSideName = 'top' | 'right' | 'bottom' | 'left'
/** Styles offered in the dialog, with Word's names. */
export const PAGE_BORDER_STYLES: { id: string; label: string }[] = [
  { id: 'single', label: 'Single' }, { id: 'double', label: 'Double' }, { id: 'triple', label: 'Triple' }, { id: 'dotted', label: 'Dotted' }, { id: 'dashed', label: 'Dashed' }, { id: 'dotDash', label: 'Dash-dot' }, { id: 'dotDotDash', label: 'Dash-dot-dot' },
  { id: 'thinThickSmallGap', label: 'Thin-thick' }, { id: 'thickThinSmallGap', label: 'Thick-thin' }, { id: 'thinThickThinSmallGap', label: 'Thin-thick-thin' }, { id: 'thickThinMediumGap', label: 'Thick-thin, wide gap' }, { id: 'wave', label: 'Wave' }
]
/** An object that reaches past the paper's edge is cut off there (px, relative to the page). Undefined: nothing to cut. */
export function pageClip(left: number, top: number, w: number, h: number, page: { width: number; height: number }, rotated = false): string | undefined {
  const grow = rotated ? Math.hypot(w, h) / 2 - Math.min(w, h) / 2 : 0, cut = [-top, left + w - page.width, top + h - page.height, -left]
  return cut.some(c => c + grow > 0.5) ? `inset(${cut.map(c => f(c) + 'px').join(' ')})` : undefined
}
/** Parallel lines of a border from the outside in: [offset, width] in px. */
export function borderBands(style: string, widthPt: number): [number, number][] {
  const w = Math.max(0.5, widthPt * PX), thin = Math.max(1, w / 4), gap = /LargeGap/.test(style) ? w : /MediumGap/.test(style) ? Math.max(1.5, w / 2) : Math.max(1, Math.min(2, w / 3))
  if (style === 'double' || style === 'doubleWave') return [[0, w], [2 * w, w]]
  if (style === 'triple') return [[0, w], [2 * w, w], [4 * w, w]]
  if (/^thinThickThin/.test(style)) return [[0, thin], [thin + gap, w], [thin + gap * 2 + w, thin]]
  if (/^thinThick/.test(style)) return [[0, thin], [thin + gap, w]]
  if (/^thickThin/.test(style)) return [[0, w], [w + gap, thin]]
  return [[0, w]]
}
const thickness = (s: PageBorderSide) => { const b = borderBands(s.style, s.width).at(-1)!; return b[0] + b[1] }
const dash = (style: string, w: number) => { const d = ({ dotted: [1, 1.5], dashed: [4, 3], dashSmallGap: [4, 1.5], dotDash: [4, 2, 1, 2], dashDotStroked: [4, 2, 1, 2], dotDotDash: [4, 2, 1, 2, 1, 2] } as Record<string, number[]>)[style]; return d ? ` stroke-dasharray="${d.map(n => f(n * Math.max(1.4, w))).join(' ')}"` : '' }
const safe = (c: string) => /^#[0-9a-f]{3,8}$/i.test(c) ? c : '#000000'

export interface PageBox { width: number; height: number; marginLeft: number; marginRight: number; /** Top/bottom edges of the text (or of the header/footer it surrounds), from the page's edges. */ textTop: number; textBottom: number }
export function pageBordersSvg(b: PageBorders, g: PageBox): string {
  const side = (n: BorderSideName) => { const s = b[n]; return s && s.style !== 'none' ? s : null }, sides = { top: side('top'), right: side('right'), bottom: side('bottom'), left: side('left') }
  if (!sides.top && !sides.right && !sides.bottom && !sides.left) return ''
  const text = { top: g.textTop, right: g.marginRight, bottom: g.textBottom, left: g.marginLeft }
  // Distance of the outer border edge from the page edge.
  const edge = (n: BorderSideName) => { const s = sides[n]; return !s ? (b.offsetFrom === 'page' ? 0 : text[n]) : b.offsetFrom === 'page' ? s.space * PX : text[n] - s.space * PX - thickness(s) }
  const L = edge('left'), T = edge('top'), R = g.width - edge('right'), B = g.height - edge('bottom'), out: string[] = []
  const line = (n: BorderSideName) => {
    const s = sides[n]; if (!s) return
    borderBands(s.style, s.width).forEach(([off, w], k) => {
      // Neighbouring sides meet on the matching band so multi-line frames nest cleanly.
      const inset = (m: BorderSideName) => { const o = sides[m]; if (!o) return 0; const bands = borderBands(o.style, o.width); return (bands[k] ?? bands.at(-1)!)[0] }
      const mid = off + w / 2, attrs = `fill="none" stroke="${safe(s.color)}" stroke-width="${f(w)}"${dash(s.style, w)}`
      const [x1, y1, x2, y2] = n === 'top' ? [L + inset('left'), T + mid, R - inset('right'), T + mid] : n === 'bottom' ? [L + inset('left'), B - mid, R - inset('right'), B - mid] : n === 'left' ? [L + mid, T + inset('top'), L + mid, B - inset('bottom')] : [R - mid, T + inset('top'), R - mid, B - inset('bottom')]
      if (/wave/i.test(s.style)) {
        const len = Math.hypot(x2 - x1, y2 - y1), h = 2.5 + w, count = Math.max(1, Math.round(len / 9)), dx = (x2 - x1) / count, dy = (y2 - y1) / count, nx = n === 'left' || n === 'right' ? h : 0, ny = nx ? 0 : h
        let d = `M${f(x1)} ${f(y1)}`; for (let i = 0; i < count; i++) d += `q${f(dx / 2 + (i % 2 ? nx : -nx))} ${f(dy / 2 + (i % 2 ? ny : -ny))} ${f(dx)} ${f(dy)}`
        out.push(`<path d="${d}" ${attrs}/>`)
      } else out.push(`<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" ${attrs}/>`)
    })
  }
  if (b.shadow) {
    const s = sides.bottom ?? sides.right ?? sides.top ?? sides.left!, w = Math.max(2, s.width * PX), c = safe(s.color)
    if (sides.right) out.push(`<rect x="${f(R)}" y="${f(T + w * 1.5)}" width="${f(w)}" height="${f(B - T - w / 2)}" fill="${c}"/>`)
    if (sides.bottom) out.push(`<rect x="${f(L + w * 1.5)}" y="${f(B)}" width="${f(R - L - w / 2)}" height="${f(w)}" fill="${c}"/>`)
  }
  for (const n of ['top', 'right', 'bottom', 'left'] as const) line(n)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${f(g.width)}" height="${f(g.height)}" viewBox="0 0 ${f(g.width)} ${f(g.height)}">${out.join('')}</svg>`
}
/** Whether a page of the section shows the border ("first page only", "all except first page"). */
export const bordersOnPage = (b: PageBorders | null | undefined, pageInSection: number): boolean => !!b && (b.display === 'firstPage' ? pageInSection === 0 : b.display === 'notFirstPage' ? pageInSection > 0 : true)
