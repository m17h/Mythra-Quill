/**
 * Outlines of the DrawingML preset shapes (PURE). Formulas follow ECMA-376 presetShapeDefinitions, so a
 * shape drawn here matches the one Word draws from the same `prst` name. Every function works in the
 * caller's unit (px or pt); adjust values are 1/100000 as in the file format.
 */
import type { ShapeOptions } from './schema'

export type Tone = 'darken' | 'darkenLess' | 'lighten' | 'lightenLess'
/** One sub-path. fill/stroke default to true; `tone` shades the shape's fill. */
export interface GeometryPath { d: string; fill?: boolean; stroke?: boolean; tone?: Tone; evenOdd?: boolean }
export interface TextRect { l: number; t: number; r: number; b: number }
type Adj = Record<string, number>
type Out = string | GeometryPath[]
interface ShapeDef { label: string; group: ShapeGroup; adj?: Adj; path: (w: number, h: number, a: Adj) => Out; text?: (w: number, h: number, a: Adj) => TextRect; size?: [number, number]; open?: boolean }
export type ShapeGroup = 'Lines' | 'Rectangles' | 'Basic Shapes' | 'Block Arrows' | 'Equation Shapes' | 'Flowchart' | 'Stars and Banners' | 'Callouts'
export const SHAPE_GROUPS: ShapeGroup[] = ['Lines', 'Rectangles', 'Basic Shapes', 'Block Arrows', 'Equation Shapes', 'Flowchart', 'Stars and Banners', 'Callouts']

const f = (n: number) => String(Math.round(n * 1000) / 1000)
const RAD = Math.PI / 180
/** Path builder with DrawingML's arcTo (the current point lies on the ellipse at the start angle). */
class Path {
  private s: string[] = []; private x = 0; private y = 0
  M(x: number, y: number): this { this.s.push(`M${f(x)} ${f(y)}`); this.x = x; this.y = y; return this }
  L(...p: number[]): this { for (let i = 0; i < p.length; i += 2) { this.s.push(`L${f(p[i])} ${f(p[i + 1])}`); this.x = p[i]; this.y = p[i + 1] } return this }
  C(a: number, b: number, c: number, d: number, x: number, y: number): this { this.s.push(`C${f(a)} ${f(b)} ${f(c)} ${f(d)} ${f(x)} ${f(y)}`); this.x = x; this.y = y; return this }
  Q(a: number, b: number, x: number, y: number): this { this.s.push(`Q${f(a)} ${f(b)} ${f(x)} ${f(y)}`); this.x = x; this.y = y; return this }
  /** Degrees. Angles are visual angles on the ellipse as in DrawingML. */
  arc(rx: number, ry: number, start: number, sweep: number): this {
    if (rx <= 0 || ry <= 0 || !sweep) return this
    const param = (deg: number) => { const r = deg * RAD; return Math.atan2(Math.sin(r) * rx, Math.cos(r) * ry) }
    const t0 = param(start), cx = this.x - rx * Math.cos(t0), cy = this.y - ry * Math.sin(t0)
    // Split so each SVG arc stays under half a turn (SVG cannot draw a full circle in one arc).
    const steps = Math.max(1, Math.ceil(Math.abs(sweep) / 170))
    for (let i = 1; i <= steps; i++) {
      const t = param(start + sweep * i / steps), x = cx + rx * Math.cos(t), y = cy + ry * Math.sin(t)
      this.s.push(`A${f(rx)} ${f(ry)} 0 0 ${sweep > 0 ? 1 : 0} ${f(x)} ${f(y)}`); this.x = x; this.y = y
    }
    return this
  }
  Z(): this { this.s.push('Z'); return this }
  toString(): string { return this.s.join('') }
}
const P = () => new Path()
const poly = (...p: number[]) => { const b = P().M(p[0], p[1]); b.L(...p.slice(2)); return String(b.Z()) }
/** Polygon given on a fixed grid, scaled to w x h. */
const grid = (gw: number, gh: number, ...p: number[]) => (w: number, h: number) => poly(...p.map((v, i) => i % 2 ? v * h / gh : v * w / gw))
const oval = (cx: number, cy: number, rx: number, ry: number) => String(P().M(cx - rx, cy).arc(rx, ry, 180, 360).Z())
const box = (x: number, y: number, x2: number, y2: number) => poly(x, y, x2, y, x2, y2, x, y2)
const pct = (v: number) => v / 100000
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
/** Rectangle with four corner radii; negative radius = snipped corner. Order: tl, tr, br, bl. */
function corners(w: number, h: number, tl: number, tr: number, br: number, bl: number): string {
  const p = P().M(Math.abs(tl), 0).L(w - Math.abs(tr), 0)
  if (tr > 0) p.arc(tr, tr, 270, 90); else if (tr < 0) p.L(w, -tr)
  p.L(w, h - Math.abs(br))
  if (br > 0) p.arc(br, br, 0, 90); else if (br < 0) p.L(w + br, h)
  p.L(Math.abs(bl), h)
  if (bl > 0) p.arc(bl, bl, 90, 90); else if (bl < 0) p.L(0, h + bl)
  p.L(0, Math.abs(tl))
  if (tl > 0) p.arc(tl, tl, 180, 90)
  return String(p.Z())
}
function ngon(n: number, hf = 1, vf = 1, start = -90) {
  return (w: number, h: number) => { const rx = w / 2 * hf, ry = h / 2 * vf, cy = h / 2 * vf, p: number[] = []; for (let i = 0; i < n; i++) { const t = (start + 360 * i / n) * RAD; p.push(w / 2 + rx * Math.cos(t), (vf === 1 || n === 10 ? h / 2 : cy) + ry * Math.sin(t)) } return poly(...p) }
}
function star(n: number, hf = 1, vf = 1) {
  return (w: number, h: number, a: Adj) => {
    const rx = w / 2 * hf, ry = h / 2 * vf, cy = h / 2 * vf, k = clamp(a.adj, 0, 50000) / 50000, p: number[] = []
    for (let i = 0; i < n * 2; i++) { const t = (-90 + 180 * i / n) * RAD, m = i % 2 ? k : 1; p.push(w / 2 + rx * m * Math.cos(t), cy + ry * m * Math.sin(t)) }
    return poly(...p)
  }
}
const starText = (k: number) => (w: number, h: number): TextRect => ({ l: w * k, t: h * k, r: w * (1 - k), b: h * (1 - k) })
const IL = 1 - Math.SQRT1_2
const ovalText = (w: number, h: number): TextRect => ({ l: w / 2 * IL, t: h / 2 * IL, r: w - w / 2 * IL, b: h - h / 2 * IL })
const quarter = (w: number, h: number): TextRect => ({ l: w / 4, t: h / 4, r: w * 3 / 4, b: h * 3 / 4 })
const CLOUD: [number, number, number, number][] = [[6753, 9190, -11429249, 7426832], [5333, 7267, -8646143, 5396714], [4365, 5945, -8748475, 5983381], [4857, 6595, -7859164, 7034504], [5333, 7273, -4722533, 6541615], [6775, 9220, -2776035, 7816140], [5785, 7867, 37501, 6842000], [6752, 9215, 1347096, 6910353], [7720, 10543, 3974558, 4542661], [4360, 5918, -16496525, 8804134], [4345, 5945, -14809710, 9151131]]
const CLOUD_LINES: number[][] = [[4693, 26177, 4345, 5945, 5204520, 1585770], [6928, 34899, 4360, 5918, 4416628, 686848], [16478, 39090, 6752, 9215, 8257449, 844866], [28827, 34751, 6752, 9215, 387196, 959901], [34129, 22954, 5785, 7867, -4217541, 4255042], [41798, 15354, 5333, 7273, 1819082, 1665090], [38324, 5426, 4857, 6595, -824660, 891534], [29078, 3952, 4857, 6595, -8950887, 1091722], [22141, 4720, 4365, 5945, -9809656, 1061181], [14000, 5192, 6753, 9190, -4002417, 739161], [4127, 15789, 6753, 9190, 9459261, 711490]]
/** Arcs defined on a grid keep DrawingML's angle meaning only on the grid, so build there and scale the numbers. */
function gridArcs(w: number, h: number, g: number, x: number, y: number, arcs: number[][], close: boolean): string {
  const sx = w / g, sy = h / g, p = P().M(x * sx, y * sy)
  for (const [rx, ry, st, sw] of arcs) {
    // Convert grid angles to angles on the scaled ellipse.
    const conv = (deg: number) => { const r = deg * RAD, a = Math.atan2(Math.sin(r) * sy, Math.cos(r) * sx) / RAD; return a + 360 * Math.round((deg - a) / 360) }
    const a = st / 60000, b = a + sw / 60000, s = conv(a); p.arc(rx * sx, ry * sy, s, conv(b) - s)
  }
  return String(close ? p.Z() : p)
}
const cloudBody = (w: number, h: number) => gridArcs(w, h, 43200, 3900, 14370, CLOUD, true)
const cloudLines = (w: number, h: number): GeometryPath => ({ d: CLOUD_LINES.map(([x, y, ...arc]) => gridArcs(w, h, 43200, x, y, [arc], false)).join(''), fill: false })
/** Body of a rectangular callout: the tail leaves the side nearest to the tip. */
function wedge(w: number, h: number, a: Adj, r: number): string {
  const dx = w * pct(a.adj1), dy = h * pct(a.adj2), tx = w / 2 + dx, ty = h / 2 + dy, vertical = Math.abs(dy) > Math.abs(dx * h / w)
  const x1 = w * (dx > 0 ? 7 : 2) / 12, x2 = w * (dx > 0 ? 10 : 5) / 12, y1 = h * (dy > 0 ? 7 : 2) / 12, y2 = h * (dy > 0 ? 10 : 5) / 12
  const p = P().M(r, 0)
  if (vertical && dy <= 0) p.L(x1, 0, tx, ty, x2, 0)
  p.L(w - r, 0).arc(r, r, 270, 90)
  if (!vertical && dx > 0) p.L(w, y1, tx, ty, w, y2)
  p.L(w, h - r).arc(r, r, 0, 90)
  if (vertical && dy > 0) p.L(x2, h, tx, ty, x1, h)
  p.L(r, h).arc(r, r, 90, 90)
  if (!vertical && dx <= 0) p.L(0, y2, tx, ty, 0, y1)
  return String(p.L(0, r).arc(r, r, 180, 90).Z())
}
const can = (w: number, h: number, y1: number): GeometryPath[] => [
  { d: String(P().M(0, y1).arc(w / 2, y1, 180, -180).L(w, h - y1).arc(w / 2, y1, 0, 180).Z()) },
  { d: String(P().M(0, y1).arc(w / 2, y1, 180, 180).arc(w / 2, y1, 0, 180).Z()), tone: 'lighten' }
]
/** Horizontal block arrow pointing right; other directions transpose or mirror it. */
function blockArrow(w: number, h: number, a: Adj, notch = false): number[] {
  const ss = Math.min(w, h), x = w - ss * clamp(pct(a.adj2), 0, w / ss), dy = h * pct(clamp(a.adj1, 0, 100000)) / 2, m = h / 2
  return [0, m - dy, x, m - dy, x, 0, w, m, x, h, x, m + dy, 0, m + dy, ...(notch ? [dy * (w - x) / m, m] : [])]
}
const mirrorX = (p: number[], w: number) => p.map((v, i) => i % 2 ? v : w - v)
const swap = (p: number[]) => p.map((_, i) => p[i % 2 ? i - 1 : i + 1])
const mirrorY = (p: number[], h: number) => p.map((v, i) => i % 2 ? h - v : v)
const ARROW = { adj1: 50000, adj2: 50000 }
const flow = (label: string, path: ShapeDef['path'], text?: ShapeDef['text'], size: [number, number] = [108, 72]): ShapeDef => ({ label, group: 'Flowchart', path, text, size })

export const SHAPES: Record<string, ShapeDef> = {
  // ----- lines (drawn by lineSvg; the path here is the plain route) -----
  straightConnector1: { label: 'Line', group: 'Lines', open: true, path: (w, h) => `M0 0L${f(w)} ${f(h)}`, size: [144, 0.75] },
  bentConnector3: { label: 'Elbow Connector', group: 'Lines', open: true, adj: { adj1: 50000 }, path: (w, h, a) => String(P().M(0, 0).L(w * pct(a.adj1), 0, w * pct(a.adj1), h, w, h)), size: [108, 72] },
  curvedConnector3: { label: 'Curved Connector', group: 'Lines', open: true, adj: { adj1: 50000 }, path: (w, h, a) => { const x = w * pct(a.adj1); return String(P().M(0, 0).C(x / 2, 0, x, h / 4, x, h / 2).C(x, h * 3 / 4, (x + w) / 2, h, w, h)) }, size: [108, 72] },
  arc: { label: 'Arc', group: 'Lines', open: true, adj: { adj1: 16200000, adj2: 0 }, path: (w, h, a) => { const s = a.adj1 / 60000, e = a.adj2 / 60000, sw = ((e - s) % 360 + 360) % 360, r = s * RAD, t = Math.atan2(Math.sin(r) * w, Math.cos(r) * h); return [{ d: String(P().M(w / 2 + w / 2 * Math.cos(t), h / 2 + h / 2 * Math.sin(t)).arc(w / 2, h / 2, s, sw)), fill: false }] }, size: [90, 90] },
  // ----- rectangles -----
  rect: { label: 'Rectangle', group: 'Rectangles', path: (w, h) => box(0, 0, w, h) },
  roundRect: { label: 'Rounded Rectangle', group: 'Rectangles', adj: { adj: 16667 }, path: (w, h, a) => { const r = Math.min(w, h) * pct(clamp(a.adj, 0, 50000)); return corners(w, h, r, r, r, r) } },
  snip1Rect: { label: 'Snip Single Corner', group: 'Rectangles', adj: { adj: 16667 }, path: (w, h, a) => corners(w, h, 0, -Math.min(w, h) * pct(a.adj), 0, 0) },
  snip2SameRect: { label: 'Snip Same Side Corners', group: 'Rectangles', adj: { adj1: 16667, adj2: 0 }, path: (w, h, a) => { const s = Math.min(w, h), t = -s * pct(a.adj1), b = -s * pct(a.adj2); return corners(w, h, t, t, b, b) } },
  snip2DiagRect: { label: 'Snip Diagonal Corners', group: 'Rectangles', adj: { adj1: 0, adj2: 16667 }, path: (w, h, a) => { const s = Math.min(w, h), t = -s * pct(a.adj1), b = -s * pct(a.adj2); return corners(w, h, t, b, t, b) } },
  round1Rect: { label: 'Round Single Corner', group: 'Rectangles', adj: { adj: 16667 }, path: (w, h, a) => corners(w, h, 0, Math.min(w, h) * pct(a.adj), 0, 0) },
  round2SameRect: { label: 'Round Same Side Corners', group: 'Rectangles', adj: { adj1: 16667, adj2: 0 }, path: (w, h, a) => { const s = Math.min(w, h), t = s * pct(a.adj1), b = s * pct(a.adj2); return corners(w, h, t, t, b, b) } },
  round2DiagRect: { label: 'Round Diagonal Corners', group: 'Rectangles', adj: { adj1: 16667, adj2: 0 }, path: (w, h, a) => { const s = Math.min(w, h), t = s * pct(a.adj1), b = s * pct(a.adj2); return corners(w, h, t, b, t, b) } },
  // ----- basic shapes -----
  ellipse: { label: 'Oval', group: 'Basic Shapes', path: (w, h) => oval(w / 2, h / 2, w / 2, h / 2), text: ovalText },
  triangle: { label: 'Triangle', group: 'Basic Shapes', adj: { adj: 50000 }, path: (w, h, a) => poly(w * pct(a.adj), 0, w, h, 0, h), text: (w, h) => ({ l: w / 4, t: h / 2, r: w * 3 / 4, b: h }), size: [90, 78] },
  rtTriangle: { label: 'Right Triangle', group: 'Basic Shapes', path: (w, h) => poly(0, 0, w, h, 0, h), text: (w, h) => ({ l: w / 12, t: h * 7 / 12, r: w * 7 / 12, b: h * 11 / 12 }), size: [90, 78] },
  parallelogram: { label: 'Parallelogram', group: 'Basic Shapes', adj: { adj: 25000 }, path: (w, h, a) => { const x = Math.min(w, h) * pct(a.adj); return poly(0, h, x, 0, w, 0, w - x, h) }, text: (w, h, a) => { const x = Math.min(w, h) * pct(a.adj) * 0.6; return { l: x, t: h * 0.08, r: w - x, b: h * 0.92 } } },
  trapezoid: { label: 'Trapezoid', group: 'Basic Shapes', adj: { adj: 25000 }, path: (w, h, a) => { const x = Math.min(w, h) * pct(a.adj); return poly(0, h, x, 0, w - x, 0, w, h) }, text: (w, h, a) => { const x = Math.min(w, h) * pct(a.adj) * 2 / 3; return { l: x, t: h * 0.17, r: w - x, b: h } } },
  diamond: { label: 'Diamond', group: 'Basic Shapes', path: (w, h) => poly(0, h / 2, w / 2, 0, w, h / 2, w / 2, h), text: quarter, size: [90, 90] },
  pentagon: { label: 'Pentagon', group: 'Basic Shapes', path: ngon(5, 1.05146, 1.10557), text: (w, h) => ({ l: w * 0.19, t: h * 0.24, r: w * 0.81, b: h }), size: [90, 86] },
  hexagon: { label: 'Hexagon', group: 'Basic Shapes', adj: { adj: 25000 }, path: (w, h, a) => { const x = Math.min(w, h) * pct(a.adj); return poly(0, h / 2, x, 0, w - x, 0, w, h / 2, w - x, h, x, h) }, text: (w, h) => ({ l: w * 0.13, t: h * 0.13, r: w * 0.87, b: h * 0.87 }), size: [104, 90] },
  heptagon: { label: 'Heptagon', group: 'Basic Shapes', path: ngon(7, 1.02572, 1.0521), text: starText(0.12), size: [90, 90] },
  octagon: { label: 'Octagon', group: 'Basic Shapes', adj: { adj: 29289 }, path: (w, h, a) => { const x = -Math.min(w, h) * pct(a.adj); return corners(w, h, x, x, x, x) }, text: starText(0.146), size: [90, 90] },
  decagon: { label: 'Decagon', group: 'Basic Shapes', path: ngon(10, 1, 1.05146, 0), text: starText(0.12), size: [90, 90] },
  dodecagon: { label: 'Dodecagon', group: 'Basic Shapes', path: grid(21600, 21600, 0, 7906, 2894, 2894, 7906, 0, 13694, 0, 18706, 2894, 21600, 7906, 21600, 13694, 18706, 18706, 13694, 21600, 7906, 21600, 2894, 18706, 0, 13694), text: starText(0.134), size: [90, 90] },
  teardrop: { label: 'Teardrop', group: 'Basic Shapes', adj: { adj: 100000 }, path: (w, h, a) => { const k = pct(a.adj), x = w / 2 + w / 2 * k, y = h / 2 - h / 2 * k; return String(P().M(0, h / 2).arc(w / 2, h / 2, 180, 90).Q((w / 2 + x) / 2, 0, x, y).Q(w, (h / 2 + y) / 2, w, h / 2).arc(w / 2, h / 2, 0, 180).Z()) }, text: ovalText, size: [86, 86] },
  frame: { label: 'Frame', group: 'Basic Shapes', adj: { adj1: 12500 }, path: (w, h, a) => { const x = Math.min(w, h) * pct(a.adj1); return [{ d: box(0, 0, w, h) + poly(x, x, x, h - x, w - x, h - x, w - x, x), evenOdd: true }] }, text: (w, h, a) => { const x = Math.min(w, h) * pct(a.adj1); return { l: x, t: x, r: w - x, b: h - x } }, size: [90, 90] },
  halfFrame: { label: 'Half Frame', group: 'Basic Shapes', adj: { adj1: 33333, adj2: 33333 }, path: (w, h, a) => { const s = Math.min(w, h), y = s * pct(a.adj1), x = s * pct(a.adj2); return poly(0, 0, w, 0, w - y * w / h, y, x, y, x, h - x * h / w, 0, h) }, size: [90, 90] },
  corner: { label: 'L-Shape', group: 'Basic Shapes', adj: { adj1: 50000, adj2: 50000 }, path: (w, h, a) => { const s = Math.min(w, h), x = s * pct(a.adj2), y = h - s * pct(a.adj1); return poly(0, 0, x, 0, x, y, w, y, w, h, 0, h) }, text: (w, h) => ({ l: 0, t: h / 2, r: w, b: h }), size: [90, 90] },
  diagStripe: { label: 'Diagonal Stripe', group: 'Basic Shapes', adj: { adj: 50000 }, path: (w, h, a) => poly(0, h * pct(a.adj), w * pct(a.adj), 0, w, 0, 0, h), text: (w, h) => ({ l: 0, t: 0, r: w * 0.75, b: h * 0.75 }), size: [90, 90] },
  plus: { label: 'Cross', group: 'Basic Shapes', adj: { adj: 25000 }, path: (w, h, a) => { const x = Math.min(w, h) * pct(a.adj); return poly(0, x, x, x, x, 0, w - x, 0, w - x, x, w, x, w, h - x, w - x, h - x, w - x, h, x, h, x, h - x, 0, h - x) }, text: (w, h, a) => { const x = Math.min(w, h) * pct(a.adj); return { l: 0, t: x, r: w, b: h - x } }, size: [90, 90] },
  plaque: { label: 'Plaque', group: 'Basic Shapes', adj: { adj: 16667 }, path: (w, h, a) => { const r = Math.min(w, h) * pct(a.adj); return String(P().M(0, r).arc(r, r, 90, -90).L(w - r, 0).arc(r, r, 180, -90).L(w, h - r).arc(r, r, 270, -90).L(r, h).arc(r, r, 0, -90).Z()) }, text: (w, h, a) => { const r = Math.min(w, h) * pct(a.adj) * 0.7; return { l: r, t: r, r: w - r, b: h - r } } },
  can: { label: 'Cylinder', group: 'Basic Shapes', adj: { adj: 25000 }, path: (w, h, a) => can(w, h, Math.min(w, h) * pct(a.adj) / 2), text: (w, h, a) => { const y = Math.min(w, h) * pct(a.adj) / 2; return { l: 0, t: y * 2, r: w, b: h - y } }, size: [72, 96] },
  cube: { label: 'Cube', group: 'Basic Shapes', adj: { adj: 25000 }, path: (w, h, a) => { const y = Math.min(w, h) * pct(a.adj), x = w - y; return [{ d: box(0, y, x, h) }, { d: poly(0, y, y, 0, w, 0, x, y), tone: 'lightenLess' }, { d: poly(x, y, w, 0, w, h - y, x, h), tone: 'darkenLess' }] }, text: (w, h, a) => { const y = Math.min(w, h) * pct(a.adj); return { l: 0, t: y, r: w - y, b: h } }, size: [90, 90] },
  bevel: { label: 'Bevel', group: 'Basic Shapes', adj: { adj: 12500 }, path: (w, h, a) => { const x = Math.min(w, h) * pct(a.adj), r = w - x, b = h - x; return [{ d: box(x, x, r, b) }, { d: poly(0, 0, w, 0, r, x, x, x), tone: 'lightenLess' }, { d: poly(0, h, x, b, r, b, w, h), tone: 'darkenLess' }, { d: poly(0, 0, x, x, x, b, 0, h), tone: 'lighten' }, { d: poly(w, 0, w, h, r, b, r, x), tone: 'darken' }] }, text: (w, h, a) => { const x = Math.min(w, h) * pct(a.adj); return { l: x, t: x, r: w - x, b: h - x } }, size: [96, 86] },
  donut: { label: 'Donut', group: 'Basic Shapes', adj: { adj: 25000 }, path: (w, h, a) => { const d = Math.min(w, h) * pct(a.adj); return [{ d: oval(w / 2, h / 2, w / 2, h / 2) + oval(w / 2, h / 2, w / 2 - d, h / 2 - d), evenOdd: true }] }, text: ovalText, size: [90, 90] },
  noSmoking: { label: '"No" Symbol', group: 'Basic Shapes', adj: { adj: 18750 }, path: (w, h, a) => {
    const d = Math.min(w, h) * pct(a.adj), rx = w / 2 - d, ry = h / 2 - d, half = d / 2, len = Math.hypot(rx, ry), ux = rx / len, uy = ry / len
    // Intersections of the inner ellipse with the two edges of the diagonal bar.
    const cut = (s: number) => { const px = uy * half * s, py = -ux * half * s, A = (ux / rx) ** 2 + (uy / ry) ** 2, B = 2 * (px * ux / rx ** 2 + py * uy / ry ** 2), C = (px / rx) ** 2 + (py / ry) ** 2 - 1, D = Math.sqrt(Math.max(0, B * B - 4 * A * C)); return [(-B - D) / (2 * A), (-B + D) / (2 * A)].map(t => [w / 2 + px + ux * t, h / 2 + py + uy * t]) }
    const seg = (s: number) => { const [p, q] = cut(s); return `M${f(p[0])} ${f(p[1])}A${f(rx)} ${f(ry)} 0 0 ${s > 0 ? 1 : 0} ${f(q[0])} ${f(q[1])}Z` }
    return [{ d: oval(w / 2, h / 2, w / 2, h / 2) + seg(1) + seg(-1), evenOdd: true }]
  }, text: ovalText, size: [90, 90] },
  blockArc: { label: 'Block Arc', group: 'Basic Shapes', adj: { adj1: 10800000, adj2: 0, adj3: 25000 }, path: (w, h, a) => {
    const s = a.adj1 / 60000, sw = ((a.adj2 / 60000 - s) % 360 + 360) % 360, d = Math.min(w, h) * pct(a.adj3), at = (rx: number, ry: number, deg: number) => { const r = deg * RAD, t = Math.atan2(Math.sin(r) * rx, Math.cos(r) * ry); return [w / 2 + rx * Math.cos(t), h / 2 + ry * Math.sin(t)] as const }
    const [x, y] = at(w / 2, h / 2, s), [x2, y2] = at(w / 2 - d, h / 2 - d, s + sw); return String(P().M(x, y).arc(w / 2, h / 2, s, sw).L(x2, y2).arc(w / 2 - d, h / 2 - d, s + sw, -sw).Z())
  }, size: [90, 90] },
  foldedCorner: { label: 'Folded Corner', group: 'Basic Shapes', adj: { adj: 16667 }, path: (w, h, a) => { const d = Math.min(w, h) * pct(a.adj), x = w - d, y = h - d; return [{ d: poly(0, 0, w, 0, w, y, x, h, 0, h) }, { d: poly(x, h, x + d / 5, y + d / 5, w, y), tone: 'darkenLess' }] }, text: (w, h, a) => ({ l: 0, t: 0, r: w, b: h - Math.min(w, h) * pct(a.adj) }), size: [80, 96] },
  smileyFace: { label: 'Smiley Face', group: 'Basic Shapes', adj: { adj: 4653 }, path: (w, h, a) => { const y = h * 16515 / 21600, dy = h * pct(a.adj), ex = w * 1125 / 21600, ey = h * 1125 / 21600; return [{ d: oval(w / 2, h / 2, w / 2, h / 2) }, { d: oval(w * 7340 / 21600, h * 7570 / 21600, ex, ey) + oval(w * 14260 / 21600, h * 7570 / 21600, ex, ey), tone: 'darkenLess' }, { d: String(P().M(w * 4969 / 21699, y - dy).Q(w / 2, y + dy * 3, w * 16640 / 21600, y - dy)), fill: false }] }, text: ovalText, size: [86, 86] },
  heart: { label: 'Heart', group: 'Basic Shapes', path: (w, h) => { const c = w / 2, d1 = w * 49 / 48, d2 = w * 10 / 48; return String(P().M(c, h / 4).C(c + d2, -h / 3, c + d1, h / 4, c, h).C(c - d1, h / 4, c - d2, -h / 3, c, h / 4).Z()) }, text: (w, h) => ({ l: w / 6, t: h / 4, r: w * 5 / 6, b: h * 2 / 3 }), size: [90, 82] },
  lightningBolt: { label: 'Lightning Bolt', group: 'Basic Shapes', path: grid(21600, 21600, 8472, 0, 12860, 6080, 11050, 6797, 16577, 12007, 14767, 12877, 21600, 21600, 10012, 14915, 12222, 13987, 5022, 9705, 7602, 8382, 0, 3890), size: [90, 90] },
  sun: { label: 'Sun', group: 'Basic Shapes', adj: { adj: 25000 }, path: (w, h, a) => { const r = 0.5 - pct(a.adj), base = r + (0.5 - r) * 0.375, half = 0.109 * (0.5 + r); const rays = Array.from({ length: 8 }, (_, i) => { const t = i * 45 * RAD, c = Math.cos(t), s = Math.sin(t), pt = (d: number, e: number) => [w * (0.5 + c * d - s * e), h * (0.5 + s * d + c * e)]; return poly(...pt(0.5, 0), ...pt(base, half), ...pt(base, -half)) }).join(''); return rays + oval(w / 2, h / 2, w * r, h * r) }, text: starText(0.33), size: [94, 94] },
  moon: { label: 'Moon', group: 'Basic Shapes', adj: { adj: 50000 }, path: (w, h, a) => { const g = pct(clamp(a.adj, 0, 87500)), c = (2 - g * g) / (2 * (1 - g)), r = c - g; return `M${f(w)} 0A${f(w)} ${f(h / 2)} 0 0 0 ${f(w)} ${f(h)}A${f(r * w)} ${f(r * h / 2)} 0 0 1 ${f(w)} 0Z` }, size: [50, 96] },
  cloud: { label: 'Cloud', group: 'Basic Shapes', path: (w, h) => [{ d: cloudBody(w, h) }, cloudLines(w, h)], text: (w, h) => ({ l: w * 0.14, t: h * 0.15, r: w * 0.79, b: h * 0.8 }), size: [120, 80] },
  leftBracket: { label: 'Left Bracket', group: 'Basic Shapes', open: true, adj: { adj: 8333 }, path: (w, h, a) => String(P().M(w, h).arc(w, Math.min(w, h) * pct(a.adj), 90, 90).L(0, Math.min(w, h) * pct(a.adj)).arc(w, Math.min(w, h) * pct(a.adj), 180, 90)), size: [10, 96] },
  rightBracket: { label: 'Right Bracket', group: 'Basic Shapes', open: true, adj: { adj: 8333 }, path: (w, h, a) => { const y = Math.min(w, h) * pct(a.adj); return String(P().M(0, 0).arc(w, y, 270, 90).L(w, h - y).arc(w, y, 0, 90)) }, size: [10, 96] },
  leftBrace: { label: 'Left Brace', group: 'Basic Shapes', open: true, adj: { adj1: 8333, adj2: 50000 }, path: (w, h, a) => { const y = Math.min(w, h) * pct(a.adj1), m = h * pct(a.adj2), c = w / 2; return String(P().M(w, h).arc(c, y, 90, 90).L(c, m + y).arc(c, y, 0, -90).arc(c, y, 90, -90).L(c, y).arc(c, y, 180, 90)) }, size: [16, 96] },
  rightBrace: { label: 'Right Brace', group: 'Basic Shapes', open: true, adj: { adj1: 8333, adj2: 50000 }, path: (w, h, a) => { const y = Math.min(w, h) * pct(a.adj1), m = h * pct(a.adj2), c = w / 2; return String(P().M(0, 0).arc(c, y, 270, 90).L(c, m - y).arc(c, y, 180, -90).arc(c, y, 270, -90).L(c, h - y).arc(c, y, 0, 90)) }, size: [16, 96] },
  bracketPair: { label: 'Double Bracket', group: 'Basic Shapes', adj: { adj: 16667 }, path: (w, h, a) => { const r = Math.min(w, h) * pct(a.adj); return [{ d: corners(w, h, r, r, r, r), stroke: false }, { d: String(P().M(r, h).arc(r, r, 90, 90).L(0, r).arc(r, r, 180, 90)) + String(P().M(w - r, 0).arc(r, r, 270, 90).L(w, h - r).arc(r, r, 0, 90)), fill: false }] } },
  bracePair: { label: 'Double Brace', group: 'Basic Shapes', adj: { adj: 8333 }, path: (w, h, a) => {
    const r = Math.min(w, h) * pct(a.adj), m = h / 2
    const left = () => P().M(2 * r, h).arc(r, r, 90, 90).L(r, m + r).arc(r, r, 0, -90).arc(r, r, 90, -90).L(r, r).arc(r, r, 180, 90), right = (p: Path) => p.arc(r, r, 270, 90).L(w - r, m - r).arc(r, r, 180, -90).arc(r, r, 270, -90).L(w - r, h - r).arc(r, r, 0, 90)
    return [{ d: String(right(left().L(w - 2 * r, 0)).Z()), stroke: false }, { d: String(left()) + String(right(P().M(w - 2 * r, 0))), fill: false }]
  }, text: (w, h, a) => { const r = Math.min(w, h) * pct(a.adj); return { l: r * 1.3, t: r * 0.3, r: w - r * 1.3, b: h - r * 0.3 } } },
  // ----- block arrows -----
  rightArrow: { label: 'Right Arrow', group: 'Block Arrows', adj: ARROW, path: (w, h, a) => poly(...blockArrow(w, h, a)), text: (w, h, a) => ({ l: 0, t: h / 2 - h * pct(a.adj1) / 2, r: w - Math.min(w, h) * pct(a.adj2) / 2, b: h / 2 + h * pct(a.adj1) / 2 }), size: [120, 64] },
  leftArrow: { label: 'Left Arrow', group: 'Block Arrows', adj: ARROW, path: (w, h, a) => poly(...mirrorX(blockArrow(w, h, a), w)), text: (w, h, a) => ({ l: Math.min(w, h) * pct(a.adj2) / 2, t: h / 2 - h * pct(a.adj1) / 2, r: w, b: h / 2 + h * pct(a.adj1) / 2 }), size: [120, 64] },
  downArrow: { label: 'Down Arrow', group: 'Block Arrows', adj: ARROW, path: (w, h, a) => poly(...swap(blockArrow(h, w, a))), text: (w, h, a) => ({ l: w / 2 - w * pct(a.adj1) / 2, t: 0, r: w / 2 + w * pct(a.adj1) / 2, b: h - Math.min(w, h) * pct(a.adj2) / 2 }), size: [64, 110] },
  upArrow: { label: 'Up Arrow', group: 'Block Arrows', adj: ARROW, path: (w, h, a) => poly(...mirrorY(swap(blockArrow(h, w, a)), h)), text: (w, h, a) => ({ l: w / 2 - w * pct(a.adj1) / 2, t: Math.min(w, h) * pct(a.adj2) / 2, r: w / 2 + w * pct(a.adj1) / 2, b: h }), size: [64, 110] },
  leftRightArrow: { label: 'Left-Right Arrow', group: 'Block Arrows', adj: ARROW, path: (w, h, a) => { const x = Math.min(w, h) * pct(a.adj2), dy = h * pct(a.adj1) / 2, m = h / 2; return poly(0, m, x, 0, x, m - dy, w - x, m - dy, w - x, 0, w, m, w - x, h, w - x, m + dy, x, m + dy, x, h) }, size: [130, 60] },
  upDownArrow: { label: 'Up-Down Arrow', group: 'Block Arrows', adj: ARROW, path: (w, h, a) => { const y = Math.min(w, h) * pct(a.adj2), dx = w * pct(a.adj1) / 2, m = w / 2; return poly(m, 0, w, y, m + dx, y, m + dx, h - y, w, h - y, m, h, 0, h - y, m - dx, h - y, m - dx, y, 0, y) }, size: [60, 110] },
  quadArrow: { label: 'Quad Arrow', group: 'Block Arrows', adj: { adj1: 22500, adj2: 22500, adj3: 22500 }, path: (w, h, a) => { const s = Math.min(w, h), t = s * pct(a.adj1) / 2, u = s * pct(a.adj2), x = s * pct(a.adj3), c = w / 2, m = h / 2; return poly(0, m, x, m - u, x, m - t, c - t, m - t, c - t, x, c - u, x, c, 0, c + u, x, c + t, x, c + t, m - t, w - x, m - t, w - x, m - u, w, m, w - x, m + u, w - x, m + t, c + t, m + t, c + t, h - x, c + u, h - x, c, h, c - u, h - x, c - t, h - x, c - t, m + t, x, m + t, x, m + u) }, size: [96, 96] },
  notchedRightArrow: { label: 'Notched Right Arrow', group: 'Block Arrows', adj: ARROW, path: (w, h, a) => poly(...blockArrow(w, h, a, true)), size: [120, 64] },
  stripedRightArrow: { label: 'Striped Right Arrow', group: 'Block Arrows', adj: ARROW, path: (w, h, a) => { const s = Math.min(w, h), dy = h * pct(a.adj1) / 2, m = h / 2, x = w - s * pct(a.adj2); return box(0, m - dy, s / 32, m + dy) + box(s / 16, m - dy, s / 8, m + dy) + poly(s * 5 / 32, m - dy, x, m - dy, x, 0, w, m, x, h, x, m + dy, s * 5 / 32, m + dy) }, size: [120, 64] },
  homePlate: { label: 'Pentagon Arrow', group: 'Block Arrows', adj: { adj: 50000 }, path: (w, h, a) => { const x = w - Math.min(w, h) * pct(a.adj); return poly(0, 0, x, 0, w, h / 2, x, h, 0, h) }, text: (w, h, a) => ({ l: 0, t: 0, r: w - Math.min(w, h) * pct(a.adj) / 2, b: h }), size: [120, 60] },
  chevron: { label: 'Chevron', group: 'Block Arrows', adj: { adj: 50000 }, path: (w, h, a) => { const x = Math.min(w, h) * pct(a.adj); return poly(0, 0, w - x, 0, w, h / 2, w - x, h, 0, h, x, h / 2) }, text: (w, h, a) => { const x = Math.min(w, h) * pct(a.adj); return { l: x, t: 0, r: w - x, b: h } }, size: [120, 60] },
  bentArrow: { label: 'Bent Arrow', group: 'Block Arrows', adj: { adj1: 25000, adj2: 25000, adj3: 25000, adj4: 43750 }, path: (w, h, a) => { const s = Math.min(w, h), th = s * pct(a.adj1), aw = s * pct(a.adj2), ah = s * pct(a.adj3), bd = s * pct(a.adj4), dh = aw - th / 2, b2 = Math.max(0, bd - th), x = w - ah; return String(P().M(0, h).L(0, dh + bd).arc(bd, bd, 180, 90).L(x, dh, x, 0, w, aw, x, aw * 2, x, dh + th, th + b2, dh + th).arc(b2, b2, 270, -90).L(th, h).Z()) }, size: [96, 90] },
  bentUpArrow: { label: 'Bent-Up Arrow', group: 'Block Arrows', adj: { adj1: 25000, adj2: 25000, adj3: 25000 }, path: (w, h, a) => { const s = Math.min(w, h), y1 = s * pct(a.adj3), u = s * pct(a.adj2), t = s * pct(a.adj1), x3 = w - u, y2 = h - t; return poly(0, y2, x3 - t / 2, y2, x3 - t / 2, y1, w - 2 * u, y1, x3, 0, w, y1, x3 + t / 2, y1, x3 + t / 2, h, 0, h) }, size: [96, 84] },
  // ----- equation shapes -----
  mathPlus: { label: 'Plus', group: 'Equation Shapes', adj: { adj1: 23520 }, path: (w, h, a) => { const x = w * 0.36745, y = h * 0.36745, t = Math.min(w, h) * pct(a.adj1) / 2, c = w / 2, m = h / 2; return poly(c - x, m - t, c - t, m - t, c - t, m - y, c + t, m - y, c + t, m - t, c + x, m - t, c + x, m + t, c + t, m + t, c + t, m + y, c - t, m + y, c - t, m + t, c - x, m + t) }, size: [80, 80] },
  mathMinus: { label: 'Minus', group: 'Equation Shapes', adj: { adj1: 23520 }, path: (w, h, a) => { const x = w * 0.36745, y = h * pct(a.adj1) / 2; return box(w / 2 - x, h / 2 - y, w / 2 + x, h / 2 + y) }, size: [80, 80] },
  mathMultiply: { label: 'Multiply', group: 'Equation Shapes', adj: { adj1: 23520 }, path: (w, h, a) => { const s = Math.min(w, h), t = s * pct(a.adj1) / 2, l = Math.hypot(w, h) * 0.51965 / 2, d = Math.hypot(w, h), u = w / d, v = h / d, c = w / 2, m = h / 2; const at = (dx: number, dy: number, along: number, off: number) => [c + dx * along - dy * off, m + dy * along + dx * off]
    const k = t / Math.max(0.01, 2 * u * v), top = [c, m - k * 2 * u * v / u], right = [c + k * 2 * u * v / v, m]
    return poly(...at(-u, -v, l, -t), ...at(-u, -v, l, t), ...top, ...at(u, -v, l, -t), ...at(u, -v, l, t), ...right, ...at(u, v, l, -t), ...at(u, v, l, t), c, 2 * m - top[1], ...at(-u, v, l, -t), ...at(-u, v, l, t), 2 * c - right[0], m) }, size: [80, 80] },
  mathEqual: { label: 'Equal', group: 'Equation Shapes', adj: { adj1: 23520, adj2: 11760 }, path: (w, h, a) => { const x = w * 0.36745, g = h * pct(a.adj2) / 2, y = h * pct(a.adj1), l = w / 2 - x, r = w / 2 + x, m = h / 2; return box(l, m - g - y, r, m - g) + box(l, m + g, r, m + g + y) }, size: [80, 80] },
  // ----- flowchart -----
  flowChartProcess: flow('Process', (w, h) => box(0, 0, w, h)),
  flowChartAlternateProcess: flow('Alternate Process', (w, h) => { const r = Math.min(w, h) / 6; return corners(w, h, r, r, r, r) }),
  flowChartDecision: flow('Decision', (w, h) => poly(0, h / 2, w / 2, 0, w, h / 2, w / 2, h), quarter, [120, 84]),
  flowChartInputOutput: flow('Data', grid(5, 5, 0, 5, 1, 0, 5, 0, 4, 5), (w, h) => ({ l: w / 5, t: 0, r: w * 4 / 5, b: h })),
  flowChartPredefinedProcess: flow('Predefined Process', (w, h) => [{ d: box(0, 0, w, h) }, { d: `M${f(w / 8)} 0L${f(w / 8)} ${f(h)}M${f(w * 7 / 8)} 0L${f(w * 7 / 8)} ${f(h)}`, fill: false }], (w, h) => ({ l: w / 8, t: 0, r: w * 7 / 8, b: h })),
  flowChartInternalStorage: flow('Internal Storage', (w, h) => [{ d: box(0, 0, w, h) }, { d: `M${f(w / 8)} 0L${f(w / 8)} ${f(h)}M0 ${f(h / 8)}L${f(w)} ${f(h / 8)}`, fill: false }], (w, h) => ({ l: w / 8, t: h / 8, r: w, b: h }), [84, 84]),
  flowChartDocument: flow('Document', (w, h) => { const x = w / 21600, y = h / 21600; return String(P().M(0, 0).L(w, 0, w, 17322 * y).C(10800 * x, 17322 * y, 10800 * x, 23922 * y, 0, 20172 * y).Z()) }, (w, h) => ({ l: 0, t: 0, r: w, b: h * 0.8 })),
  flowChartMultidocument: flow('Multidocument', (w, h) => { const x = (n: number) => n * w / 21600, y = (n: number) => n * h / 21600; return [
    { d: String(P().M(x(2972), y(1815)).L(x(2972), 0, w, 0, w, y(14392)).C(x(20800), y(14392), x(20000), y(14467), x(20000), y(14467)).L(x(20000), y(1815)).Z()) },
    { d: String(P().M(x(1532), y(3675)).L(x(1532), y(1815), x(20000), y(1815), x(20000), y(16252)).C(x(19298), y(16252), x(18595), y(16352), x(18595), y(16352)).L(x(18595), y(3675)).Z()) },
    { d: String(P().M(0, y(20782)).C(x(9298), y(23542), x(9298), y(18022), x(18595), y(18022)).L(x(18595), y(3675), 0, y(3675)).Z()) }] }, (w, h) => ({ l: 0, t: h * 0.17, r: w * 0.86, b: h * 0.83 })),
  flowChartTerminator: flow('Terminator', (w, h) => { const x = w * 3475 / 21600; return String(P().M(x, 0).L(w - x, 0).arc(x, h / 2, 270, 180).L(x, h).arc(x, h / 2, 90, 180).Z()) }, (w, h) => ({ l: w * 0.05, t: h * 0.15, r: w * 0.95, b: h * 0.85 }), [108, 44]),
  flowChartPreparation: flow('Preparation', grid(10, 10, 0, 5, 2, 0, 8, 0, 10, 5, 8, 10, 2, 10), (w, h) => ({ l: w / 5, t: 0, r: w * 4 / 5, b: h })),
  flowChartManualInput: flow('Manual Input', grid(5, 5, 0, 1, 5, 0, 5, 5, 0, 5), (w, h) => ({ l: 0, t: h / 5, r: w, b: h })),
  flowChartManualOperation: flow('Manual Operation', grid(5, 5, 0, 0, 5, 0, 4, 5, 1, 5), (w, h) => ({ l: w / 5, t: 0, r: w * 4 / 5, b: h })),
  flowChartConnector: flow('Connector', (w, h) => oval(w / 2, h / 2, w / 2, h / 2), ovalText, [64, 64]),
  flowChartOffpageConnector: flow('Off-page Connector', grid(10, 10, 0, 0, 10, 0, 10, 8, 5, 10, 0, 8), (w, h) => ({ l: 0, t: 0, r: w, b: h * 0.8 }), [72, 72]),
  flowChartPunchedCard: flow('Card', grid(5, 5, 0, 1, 1, 0, 5, 0, 5, 5, 0, 5), (w, h) => ({ l: 0, t: h / 5, r: w, b: h })),
  flowChartSummingJunction: flow('Summing Junction', (w, h) => { const x = w / 2 * IL, y = h / 2 * IL; return [{ d: oval(w / 2, h / 2, w / 2, h / 2) }, { d: `M${f(x)} ${f(y)}L${f(w - x)} ${f(h - y)}M${f(w - x)} ${f(y)}L${f(x)} ${f(h - y)}`, fill: false }] }, ovalText, [64, 64]),
  flowChartOr: flow('Or', (w, h) => [{ d: oval(w / 2, h / 2, w / 2, h / 2) }, { d: `M${f(w / 2)} 0L${f(w / 2)} ${f(h)}M0 ${f(h / 2)}L${f(w)} ${f(h / 2)}`, fill: false }], ovalText, [64, 64]),
  flowChartCollate: flow('Collate', grid(2, 2, 0, 0, 2, 0, 1, 1, 2, 2, 0, 2, 1, 1), quarter, [64, 84]),
  flowChartSort: flow('Sort', (w, h) => [{ d: poly(0, h / 2, w / 2, 0, w, h / 2, w / 2, h) }, { d: `M0 ${f(h / 2)}L${f(w)} ${f(h / 2)}`, fill: false }], quarter, [72, 84]),
  flowChartExtract: flow('Extract', grid(2, 2, 0, 2, 1, 0, 2, 2), (w, h) => ({ l: w / 4, t: h / 2, r: w * 3 / 4, b: h }), [84, 72]),
  flowChartMerge: flow('Merge', grid(2, 2, 0, 0, 2, 0, 1, 2), (w, h) => ({ l: w / 4, t: 0, r: w * 3 / 4, b: h / 2 }), [84, 72]),
  flowChartDelay: flow('Delay', (w, h) => String(P().M(0, 0).L(w / 2, 0).arc(w / 2, h / 2, 270, 180).L(0, h).Z()), (w, h) => ({ l: 0, t: h * 0.15, r: w * 0.85, b: h * 0.85 })),
  flowChartMagneticDisk: flow('Magnetic Disk', (w, h) => can(w, h, h / 6), (w, h) => ({ l: 0, t: h / 3, r: w, b: h * 5 / 6 }), [96, 84]),
  flowChartDisplay: flow('Display', (w, h) => String(P().M(0, h / 2).L(w / 6, 0, w * 5 / 6, 0).arc(w / 6, h / 2, 270, 180).L(w / 6, h).Z()), (w, h) => ({ l: w / 6, t: 0, r: w * 5 / 6, b: h })),
  // ----- stars and banners -----
  irregularSeal1: { label: 'Explosion 1', group: 'Stars and Banners', path: grid(21600, 21600, 10800, 5800, 14522, 0, 14155, 5325, 18380, 4457, 16702, 7315, 21097, 8137, 17607, 10475, 21600, 13290, 16837, 12942, 18145, 18095, 14020, 14457, 13247, 19737, 10532, 14935, 8485, 21600, 7715, 15627, 4762, 17617, 5667, 13937, 135, 14587, 3722, 11775, 0, 8615, 4627, 7617, 370, 2295, 7312, 6320, 8352, 2295), text: (w, h) => ({ l: w * 0.22, t: h * 0.29, r: w * 0.78, b: h * 0.64 }), size: [100, 100] },
  irregularSeal2: { label: 'Explosion 2', group: 'Stars and Banners', path: grid(21600, 21600, 11462, 4342, 14790, 0, 14525, 5777, 18007, 3172, 16380, 6532, 21600, 6645, 16985, 9402, 18270, 11290, 16380, 12310, 18877, 15632, 14640, 14350, 14942, 17370, 12180, 15935, 11612, 18842, 9872, 17370, 8700, 19712, 7527, 18125, 4917, 21600, 4805, 18240, 1285, 17825, 3330, 15370, 0, 12877, 3935, 11592, 1172, 8270, 5372, 7817, 4502, 3625, 8550, 6382, 9722, 1887), text: (w, h) => ({ l: w * 0.25, t: h * 0.3, r: w * 0.75, b: h * 0.7 }), size: [110, 100] },
  star4: { label: '4-Point Star', group: 'Stars and Banners', adj: { adj: 12500 }, path: star(4), text: starText(0.41), size: [90, 90] },
  star5: { label: '5-Point Star', group: 'Stars and Banners', adj: { adj: 19098 }, path: star(5, 1.05146, 1.10557), text: (w, h) => ({ l: w * 0.31, t: h * 0.38, r: w * 0.69, b: h * 0.76 }), size: [92, 88] },
  star6: { label: '6-Point Star', group: 'Stars and Banners', adj: { adj: 28868 }, path: star(6, 1.1547, 1), text: starText(0.25), size: [90, 100] },
  star7: { label: '7-Point Star', group: 'Stars and Banners', adj: { adj: 34601 }, path: star(7, 1.02572, 1.0521), text: starText(0.25), size: [92, 92] },
  star8: { label: '8-Point Star', group: 'Stars and Banners', adj: { adj: 37500 }, path: star(8), text: starText(0.235), size: [92, 92] },
  star10: { label: '10-Point Star', group: 'Stars and Banners', adj: { adj: 42533 }, path: star(10, 1.05146, 1), text: starText(0.2), size: [92, 92] },
  star12: { label: '12-Point Star', group: 'Stars and Banners', adj: { adj: 37500 }, path: star(12), text: starText(0.235), size: [92, 92] },
  star16: { label: '16-Point Star', group: 'Stars and Banners', adj: { adj: 37500 }, path: star(16), text: starText(0.235), size: [92, 92] },
  star24: { label: '24-Point Star', group: 'Stars and Banners', adj: { adj: 37500 }, path: star(24), text: starText(0.235), size: [92, 92] },
  star32: { label: '32-Point Star', group: 'Stars and Banners', adj: { adj: 37500 }, path: star(32), text: starText(0.235), size: [92, 92] },
  ribbon2: { label: 'Ribbon Up', group: 'Stars and Banners', adj: { adj1: 16667, adj2: 50000 }, path: (w, h, a) => ribbon(w, h, a, true), text: (w, h, a) => ({ l: w / 2 - w * pct(a.adj2) / 2, t: 0, r: w / 2 + w * pct(a.adj2) / 2, b: h - h * pct(a.adj1) }), size: [150, 50] },
  ribbon: { label: 'Ribbon Down', group: 'Stars and Banners', adj: { adj1: 16667, adj2: 50000 }, path: (w, h, a) => ribbon(w, h, a, false), text: (w, h, a) => ({ l: w / 2 - w * pct(a.adj2) / 2, t: h * pct(a.adj1), r: w / 2 + w * pct(a.adj2) / 2, b: h }), size: [150, 50] },
  wave: { label: 'Wave', group: 'Stars and Banners', adj: { adj1: 12500, adj2: 0 }, path: (w, h, a) => { const y = h * pct(a.adj1), d = y * 10 / 3, b = h - y; return String(P().M(0, y).C(w / 3, y - d, w * 2 / 3, y + d, w, y).L(w, b).C(w * 2 / 3, b + d, w / 3, b - d, 0, b).Z()) }, text: (w, h, a) => ({ l: 0, t: h * pct(a.adj1) * 2, r: w, b: h - h * pct(a.adj1) * 2 }), size: [120, 60] },
  // ----- callouts -----
  wedgeRectCallout: { label: 'Rectangular Callout', group: 'Callouts', adj: { adj1: -20833, adj2: 62500 }, path: (w, h, a) => wedge(w, h, a, 0) },
  wedgeRoundRectCallout: { label: 'Rounded Callout', group: 'Callouts', adj: { adj1: -20833, adj2: 62500, adj3: 16667 }, path: (w, h, a) => wedge(w, h, a, Math.min(w, h) * pct(a.adj3)) },
  wedgeEllipseCallout: { label: 'Oval Callout', group: 'Callouts', adj: { adj1: -20833, adj2: 62500 }, path: (w, h, a) => { const dx = w * pct(a.adj1), dy = h * pct(a.adj2), ang = Math.atan2(dy * w, dx * h) / RAD, at = (deg: number) => [w / 2 + w / 2 * Math.cos(deg * RAD), h / 2 + h / 2 * Math.sin(deg * RAD)], s = at(ang + 11), e = at(ang - 11); return `M${f(w / 2 + dx)} ${f(h / 2 + dy)}L${f(s[0])} ${f(s[1])}A${f(w / 2)} ${f(h / 2)} 0 1 1 ${f(e[0])} ${f(e[1])}Z` }, text: ovalText },
  cloudCallout: { label: 'Thought Bubble', group: 'Callouts', adj: { adj1: -20833, adj2: 62500 }, path: (w, h, a) => { const s = Math.min(w, h), dx = w * pct(a.adj1), dy = h * pct(a.adj2), len = Math.hypot(dx, dy) || 1, ang = Math.atan2(dy * w, dx * h), edge = Math.hypot(w / 2 * Math.cos(ang), h / 2 * Math.sin(ang)), gap = Math.max(0, len - edge); const dots = [[s / 12, gap * 0.25], [s / 18, gap * 0.62], [s / 36, gap]].map(([r, d]) => oval(w / 2 + dx / len * (edge + d), h / 2 + dy / len * (edge + d), r, r)).join(''); return [{ d: dots + cloudBody(w, h) }, cloudLines(w, h)] }, text: (w, h) => ({ l: w * 0.14, t: h * 0.15, r: w * 0.79, b: h * 0.8 }), size: [120, 80] },
  borderCallout1: { label: 'Line Callout', group: 'Callouts', adj: { adj1: 18750, adj2: -8333, adj3: 112500, adj4: -38333 }, path: (w, h, a) => [{ d: box(0, 0, w, h) }, { d: `M${f(w * pct(a.adj2))} ${f(h * pct(a.adj1))}L${f(w * pct(a.adj4))} ${f(h * pct(a.adj3))}`, fill: false }] }
}
function ribbon(w: number, h: number, a: Adj, up: boolean): GeometryPath[] {
  const dy = h * pct(a.adj1), l = w / 2 - w * pct(a.adj2) / 2, r = w - l, e = w / 8, fold = w / 32 * 2
  const y = (v: number) => up ? v : h - v
  return [
    { d: poly(0, y(dy), l + fold, y(dy), l + fold, y(h), 0, y(h), e / 1, y((dy + h) / 2)) + poly(w, y(dy), r - fold, y(dy), r - fold, y(h), w, y(h), w - e, y((dy + h) / 2)) },
    { d: poly(l, y(h - dy), l + fold, y(h - dy), l + fold, y(h)) + poly(r, y(h - dy), r - fold, y(h - dy), r - fold, y(h)), tone: 'darkenLess' },
    { d: poly(l, y(0), r, y(0), r, y(h - dy), l, y(h - dy)) }
  ]
}

/** Kinds of the first releases that keep their own drawing (see shapeSvg) but are written as DrawingML presets. */
export const LEGACY_KINDS = ['rect', 'roundRect', 'ellipse', 'line', 'arrow', 'triangle', 'textBox']
export const SHAPE_KINDS: string[] = [...new Set([...LEGACY_KINDS, ...Object.keys(SHAPES), 'custom'])]
export const isLineKind = (kind: string): boolean => ['line', 'arrow', 'straightConnector1', 'bentConnector3', 'curvedConnector3'].includes(kind)
/** Open outlines have no fill. */
export const isOpenKind = (kind: string): boolean => isLineKind(kind) || !!SHAPES[kind]?.open
export const defaultShapeSize = (kind: string): [number, number] => SHAPES[kind]?.size ?? (kind === 'textBox' ? [180, 72] : [120, 72])
export const shapeLabel = (kind: string): string => SHAPES[kind]?.label ?? ({ textBox: 'Text Box', arrow: 'Arrow', line: 'Line', custom: 'Freeform' } as Record<string, string>)[kind] ?? 'Shape'

export function shapePaths(kind: string, w: number, h: number, options?: ShapeOptions | null): GeometryPath[] {
  if (options?.path?.length) return options.path.map(p => ({ d: scalePath(p.d, w / (p.w || w || 1), h / (p.h || h || 1)) }))
  const def = SHAPES[kind] ?? SHAPES.rect
  const out = def.path(w, h, { ...def.adj, ...options?.adjust })
  return typeof out === 'string' ? [{ d: out, ...(def.open ? { fill: false } : {}) }] : out
}
export function shapeTextRect(kind: string, w: number, h: number, options?: ShapeOptions | null): TextRect {
  const def = options?.path?.length ? undefined : SHAPES[kind]
  return def?.text?.(w, h, { ...def.adj, ...options?.adjust }) ?? { l: 0, t: 0, r: w, b: h }
}
/** Scale the coordinates of a path made of absolute M/L/C/Q/A/Z commands. */
export function scalePath(d: string, sx: number, sy: number): string {
  return d.replace(/([MLCQAZ])([^MLCQAZ]*)/g, (_m, c: string, body: string) => {
    const n = (body.match(/-?[\d.]+(?:e-?\d+)?/gi) ?? []).map(Number)
    if (c === 'A') return `A${f(n[0] * sx)} ${f(n[1] * sy)} ${n[2]} ${n[3]} ${n[4]} ${f(n[5] * sx)} ${f(n[6] * sy)}`
    return c + n.map((v, i) => f(v * (i % 2 ? sy : sx))).join(' ')
  })
}
/** DrawingML arc as SVG, for custom geometry import. Returns the new current point too. */
export function arcSegment(x: number, y: number, rx: number, ry: number, start: number, sweep: number): { d: string; x: number; y: number } {
  const d = String(P().M(x, y).arc(rx, ry, start, sweep)).replace(/^M[^A]*/, ''), n = d.match(/-?[\d.]+/g) ?? []
  return { d, x: Number(n.at(-2) ?? x), y: Number(n.at(-1) ?? y) }
}
export const validPath = (d: unknown): boolean => typeof d === 'string' && d.length <= 200000 && /^[MLCQAZ0-9eE\s.,+-]*$/.test(d)
