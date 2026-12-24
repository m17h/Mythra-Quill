/**
 * Diagrams (Quill's SmartArt): an indented outline drawn as SVG. The source is stored on the image node and
 * inside the SVG, so a diagram can always be edited again. PURE: the same source gives the same picture.
 */
import { shapePaths, scalePath } from './shapeGeometry'
import { escXml, fitSize, sourceMetadata, svgDataUrl, textWidth, wrapText } from './svg'
import { accentsOf, isHex, luminance, mixColor, readableOn, shadeColor, tintColor } from './themes'
import { fontStack } from './styles'
import type { DocTheme } from './schema'

export const DIAGRAM_LAYOUTS = [
  { id: 'process', label: 'Process', hint: 'Steps from left to right' },
  { id: 'chevrons', label: 'Chevron Process', hint: 'Steps as linked arrows' },
  { id: 'cycle', label: 'Cycle', hint: 'Steps that repeat' },
  { id: 'hierarchy', label: 'Organization Chart', hint: 'Levels from indented lines' },
  { id: 'pyramid', label: 'Pyramid', hint: 'Foundation at the bottom' },
  { id: 'list', label: 'List', hint: 'Headings with details' },
  { id: 'matrix', label: 'Matrix', hint: 'Four quadrants' },
  { id: 'timeline', label: 'Timeline', hint: 'Events along a line' },
  { id: 'venn', label: 'Venn', hint: 'Overlapping sets' },
  { id: 'radial', label: 'Hub and Spokes', hint: 'First line in the centre' }
] as const
export type DiagramLayout = typeof DIAGRAM_LAYOUTS[number]['id']
export type DiagramStyle = 'filled' | 'soft' | 'outline'
export interface DiagramItem { text: string; level: number }
export interface DiagramSource { kind: 'diagram'; layout: DiagramLayout; items: DiagramItem[]; style: DiagramStyle; multicolor: boolean; colors: string[]; ink: string; font: string; width: number; height: number }
export const DIAGRAM_STYLES: { id: DiagramStyle; label: string }[] = [{ id: 'filled', label: 'Filled' }, { id: 'soft', label: 'Soft' }, { id: 'outline', label: 'Outline' }]

const DEFAULT_ITEMS: Record<DiagramLayout, string> = {
  process: 'Plan\nBuild\nTest\nLaunch', chevrons: 'Research\nDesign\nDeliver\nReview', cycle: 'Plan\nDo\nCheck\nAct', hierarchy: 'Director\n\tOperations\n\t\tSupport\n\t\tLogistics\n\tFinance\n\tMarketing',
  pyramid: 'Vision\nStrategy\nTactics\nDaily work', list: 'Goals\n\tWhat we want to achieve\nScope\n\tWhat is included\n\tWhat is not\nTeam\n\tWho is involved', matrix: 'Strengths\nWeaknesses\nOpportunities\nThreats',
  timeline: 'January\n\tKick-off\nMarch\n\tFirst draft\nJune\n\tReview\nSeptember\n\tLaunch', venn: 'Desirable\nFeasible\nViable', radial: 'Customer\nSales\nSupport\nProduct\nMarketing\nDelivery'
}
export const defaultDiagramText = (layout: DiagramLayout): string => DEFAULT_ITEMS[layout]
export function parseOutline(text: string): DiagramItem[] {
  const items: DiagramItem[] = []
  for (const line of text.replace(/\r/g, '').split('\n')) {
    const body = line.trim().replace(/^[-*•]\s+/, ''); if (!body) continue
    const lead = /^[\t ]*/.exec(line)![0], depth = (lead.match(/\t/g)?.length ?? 0) + Math.floor(lead.replace(/\t/g, '').length / 2)
    items.push({ text: body.slice(0, 300), level: Math.min(depth, items.length ? items.at(-1)!.level + 1 : 0, 6) })
  }
  return items.slice(0, 60)
}
export const outlineText = (items: DiagramItem[]): string => items.map(i => '\t'.repeat(i.level) + i.text).join('\n')
export const DIAGRAM_SIZE: Record<DiagramLayout, [number, number]> = { process: [460, 150], chevrons: [460, 110], cycle: [340, 300], hierarchy: [460, 240], pyramid: [400, 270], list: [460, 230], matrix: [380, 280], timeline: [460, 180], venn: [360, 300], radial: [340, 310] }
export function diagramSource(layout: DiagramLayout, items: DiagramItem[], theme: DocTheme, opts: Partial<DiagramSource> = {}): DiagramSource {
  let [width, height] = DIAGRAM_SIZE[layout]
  const top = items.filter(i => !i.level).length, detail = items.some(i => i.level > 0)
  if (layout === 'process') height = top > 5 ? 190 : detail ? 150 : 86
  if (layout === 'chevrons') height = detail ? 130 : 66
  if (layout === 'timeline') height = top > 4 ? 180 : 110
  if (layout === 'list') height = Math.min(420, Math.max(130, top * 62))
  return { kind: 'diagram', layout, items: items.length ? items : parseOutline(DEFAULT_ITEMS[layout]), style: 'filled', multicolor: false, colors: accentsOf(theme), ink: theme.colors.dark2, font: theme.fonts.body, width, height, ...opts }
}
export function checkDiagram(s: unknown): DiagramSource {
  const d = s as DiagramSource
  if (!d || d.kind !== 'diagram' || !DIAGRAM_LAYOUTS.some(l => l.id === d.layout)) throw new Error('Unknown diagram layout.')
  if (!Array.isArray(d.items) || !d.items.length || d.items.length > 60 || d.items.some(i => !i || typeof i.text !== 'string' || i.text.length > 300 || !Number.isInteger(i.level) || i.level < 0 || i.level > 8)) throw new Error('A diagram needs 1-60 text items with levels.')
  if (!Array.isArray(d.colors) || !d.colors.length || !d.colors.every(isHex) || !isHex(d.ink)) throw new Error('Diagram colours must be #rrggbb.')
  if (!(d.width > 20 && d.width <= 2000 && d.height > 20 && d.height <= 2000)) throw new Error('Diagram size is out of range.')
  return d
}

interface Group { item: DiagramItem; children: DiagramItem[] }
const groupsOf = (items: DiagramItem[]): Group[] => { const out: Group[] = []; for (const item of items) { if (!item.level || !out.length) out.push({ item, children: [] }); else out.at(-1)!.children.push(item) } return out }
interface Skin { fill: string; stroke: string; text: string; accent: string }
const r = (n: number) => Math.round(n * 100) / 100
const roundBox = (x: number, y: number, w: number, h: number, s: Skin, rad = Math.min(w, h) * 0.12, sw = 1.25) => `<rect x="${r(x)}" y="${r(y)}" width="${r(w)}" height="${r(h)}" rx="${r(rad)}" fill="${s.fill}" stroke="${s.stroke}" stroke-width="${sw}"/>`
const preset = (kind: string, x: number, y: number, w: number, h: number, attrs: string, adjust?: Record<string, number>) => shapePaths(kind, w, h, adjust ? { adjust } : null).map(p => `<path d="${scalePath(p.d, 1, 1)}" transform="translate(${r(x)} ${r(y)})" ${attrs}/>`).join('')

class Drawing {
  parts: string[] = []
  constructor(readonly d: DiagramSource) {}
  skin(i: number, n: number): Skin {
    const { d } = this, accent = d.multicolor ? d.colors[i % d.colors.length] : d.colors[0]
    if (d.style === 'filled') { const fill = d.multicolor || n < 2 ? accent : mixColor(shadeColor(accent, 0.9), tintColor(accent, 0.72), i / Math.max(1, n - 1)); return { fill, stroke: '#ffffff', text: readableOn(fill), accent: fill } }
    if (d.style === 'soft') return { fill: tintColor(accent, 0.18), stroke: tintColor(accent, 0.45), text: d.ink, accent }
    return { fill: '#ffffff', stroke: accent, text: d.ink, accent }
  }
  add(...s: string[]): this { this.parts.push(...s); return this }
  /** Centred (or left aligned) text block; returns the height used. */
  text(t: string, x: number, y: number, w: number, h: number, size: number, color: string, o: { bold?: boolean; align?: 'middle' | 'start' | 'end'; v?: 'top' | 'middle' | 'bottom' } = {}): number {
    const lines = wrapText(t, w, size, o.bold), lh = size * 1.2, total = lines.length * lh, ax = o.align === 'start' ? x : o.align === 'end' ? x + w : x + w / 2
    const top = o.v === 'top' ? y : o.v === 'bottom' ? y + h - total : y + (h - total) / 2
    this.add(`<text font-size="${r(size)}" fill="${color}"${o.bold ? ' font-weight="600"' : ''} text-anchor="${o.align ?? 'middle'}">${lines.map((l, i) => `<tspan x="${r(ax)}" y="${r(top + lh * i + size * 0.95)}">${escXml(l)}</tspan>`).join('')}</text>`)
    return total
  }
}
const common = (texts: string[], w: number, h: number, max: number, bold = false) => Math.min(...texts.map(t => fitSize(t, w, h, max, 7, bold)), max)

/** A heading with optional detail lines inside a box. */
function fillBox(g: Drawing, group: Group, x: number, y: number, w: number, h: number, head: number, sub: number, color: string): void {
  if (!group.children.length) { g.text(group.item.text, x, y, w, h, head, color, { bold: true }); return }
  const headH = wrapText(group.item.text, w, head, true).length * head * 1.2, body = group.children.map(c => c.text).join('\n'), bodyH = wrapText(body, w, sub).length * sub * 1.2, gap = sub * 0.4, top = y + (h - headH - gap - bodyH) / 2
  g.text(group.item.text, x, top, w, headH, head, color, { bold: true, v: 'top' }); g.text(body, x, top + headH + gap, w, bodyH, sub, color, { v: 'top' })
}
const boxSizes = (groups: Group[], w: number, h: number, max: number): [number, number] => {
  const some = groups.some(x => x.children.length), head = common(groups.map(x => x.item.text), w, some ? h * 0.4 : h, max, true)
  return [head, Math.min(head * 0.85, common(groups.filter(x => x.children.length).map(x => x.children.map(c => c.text).join('\n')), w, h * 0.52, max * 0.85))]
}

const LAYOUTS: Record<DiagramLayout, (g: Drawing, W: number, H: number) => void> = {
  process(g, W, H) {
    const gs = groupsOf(g.d.items), perRow = gs.length <= 5 ? gs.length : Math.ceil(gs.length / Math.ceil(gs.length / 4)), rows = Math.ceil(gs.length / perRow)
    const gap = Math.min(36, W * 0.07), rowGap = 18, bw = (W - gap * (perRow - 1)) / perRow, bh = Math.min((H - rowGap * (rows - 1)) / rows, bw * (gs.some(x => x.children.length) ? 1.25 : 0.72)), y0 = (H - bh * rows - rowGap * (rows - 1)) / 2
    const [hs, ss] = boxSizes(gs, bw - 16, bh - 14, 18)
    gs.forEach((x, i) => {
      const col = i % perRow, row = Math.floor(i / perRow), bx = col * (bw + gap), by = y0 + row * (bh + rowGap), s = g.skin(i, gs.length)
      g.add(roundBox(bx, by, bw, bh, s)); fillBox(g, x, bx + 8, by + 7, bw - 16, bh - 14, hs, ss, s.text)
      if (i < gs.length - 1 && col < perRow - 1) g.add(preset('rightArrow', bx + bw + gap * 0.18, by + bh / 2 - gap * 0.32, gap * 0.64, gap * 0.64, `fill="${tintColor(s.accent, 0.55)}"`))
    })
  },
  chevrons(g, W, H) {
    const gs = groupsOf(g.d.items), n = gs.length, detail = gs.some(x => x.children.length), ch = detail ? Math.min(H * 0.45, 64) : Math.min(H, Math.max(44, W / n * 0.52)), tip = Math.min(ch / 2, W / n * 0.3) * 0.85, cw = (W + (n - 1) * (tip - 5)) / n, y = detail ? 0 : (H - ch) / 2
    const adj = tip / Math.min(cw, ch) * 100000, hs = common(gs.map(x => x.item.text), cw - tip * 2 - 4, ch - 8, 17, true), ss = common(gs.map(x => x.children.map(c => c.text).join('\n') || ' '), cw - tip - 10, H - ch - 10, 13)
    gs.forEach((x, i) => { const s = g.skin(i, n), cx = i * (cw - tip + 5); g.add(preset(i ? 'chevron' : 'homePlate', cx, y, cw, ch, `fill="${s.fill}" stroke="${g.d.style === 'filled' ? 'none' : s.stroke}" stroke-width="1.25"`, { adj })); g.text(x.item.text, cx + (i ? tip : 6), y, cw - tip * (i ? 2 : 1) - 6, ch, hs, s.text, { bold: true }); if (x.children.length) g.text(x.children.map(c => c.text).join('\n'), cx + (i ? tip : 4), y + ch + 8, cw - tip - 10, H - ch - 10, ss, g.d.ink, { align: 'start', v: 'top' }) })
  },
  cycle(g, W, H) {
    const gs = groupsOf(g.d.items), n = gs.length, bw = Math.min(W * 0.36, n > 5 ? W * 0.27 : W * 0.32), bh = Math.min(H * 0.24, bw * 0.62), rx = (W - bw) / 2, ry = (H - bh) / 2, cx = W / 2, cy = H / 2
    const [hs, ss] = boxSizes(gs, bw - 14, bh - 10, 17), at = (t: number) => [cx + rx * Math.cos(t), cy + ry * Math.sin(t)]
    if (n > 1) for (let i = 0; i < n; i++) {
      // Arc between neighbouring boxes, trimmed where it would run under them.
      const a0 = -Math.PI / 2 + 2 * Math.PI * i / n, a1 = a0 + 2 * Math.PI / n, clear = (t: number, c: number[]) => { const p = at(t); return Math.abs(p[0] - c[0]) > bw / 2 + 5 || Math.abs(p[1] - c[1]) > bh / 2 + 5 }
      let s = a0, e = a1; while (s < a1 && !clear(s, at(a0))) s += 0.02; while (e > s && !clear(e, at(a1))) e -= 0.02
      if (e - s < 0.08) continue
      const color = tintColor(g.skin(i, n).accent, 0.6), pts = Array.from({ length: 13 }, (_, k) => at(s + (e - s) * k / 12)), p = pts.at(-1)!, q = pts.at(-2)!, ang = Math.atan2(p[1] - q[1], p[0] - q[0]) * 180 / Math.PI
      g.add(`<path d="M${pts.slice(0, -1).map(v => v.map(r).join(' ')).join('L')}" fill="none" stroke="${color}" stroke-width="4" stroke-linecap="round"/><path d="M0 0L-13 -8L-13 8Z" transform="translate(${r(p[0])} ${r(p[1])}) rotate(${r(ang)})" fill="${color}"/>`)
    }
    gs.forEach((x, i) => { const [px, py] = n === 1 ? [cx, cy] : at(-Math.PI / 2 + 2 * Math.PI * i / n), s = g.skin(i, n); g.add(roundBox(px - bw / 2, py - bh / 2, bw, bh, s, bh * 0.25)); fillBox(g, x, px - bw / 2 + 7, py - bh / 2 + 5, bw - 14, bh - 10, hs, ss, s.text) })
  },
  hierarchy(g, W, H) {
    interface N { text: string; level: number; kids: N[]; x: number }
    const roots: N[] = [], stack: N[] = []
    for (const it of g.d.items) { const n: N = { text: it.text, level: it.level, kids: [], x: 0 }; stack.length = Math.min(stack.length, it.level); (stack.at(-1)?.kids ?? roots).push(n); n.level = stack.length; stack.push(n) }
    let leaves = 0, depth = 0; const all: N[] = []
    const place = (n: N) => { all.push(n); depth = Math.max(depth, n.level); n.kids.forEach(place); n.x = n.kids.length ? (n.kids[0].x + n.kids.at(-1)!.x) / 2 : leaves++ }
    roots.forEach(place)
    const slot = W / Math.max(1, leaves), bw = Math.min(150, slot * 0.88), level = H / (depth + 1), bh = Math.min(56, level * 0.62), cx = (n: N) => (n.x + 0.5) * slot, cy = (n: N) => n.level * ((H - bh) / Math.max(1, depth)) + (depth ? 0 : (H - bh) / 2)
    const size = common(all.map(n => n.text), bw - 10, bh - 8, 15, true), wire = tintColor(g.d.colors[0], 0.6)
    for (const n of all) for (const k of n.kids) { const mid = (cy(n) + bh + cy(k)) / 2; g.add(`<path d="M${r(cx(n))} ${r(cy(n) + bh)}V${r(mid)}H${r(cx(k))}V${r(cy(k))}" fill="none" stroke="${wire}" stroke-width="1.75"/>`) }
    for (const n of all) { const s = g.skin(n.level, depth + 1); g.add(roundBox(cx(n) - bw / 2, cy(n), bw, bh, s, 5)); g.text(n.text, cx(n) - bw / 2 + 5, cy(n) + 4, bw - 10, bh - 8, size, s.text, { bold: n.level === 0 }) }
  },
  pyramid(g, W, H) {
    const gs = groupsOf(g.d.items), n = gs.length, detail = gs.some(x => x.children.length), PW = detail ? W * 0.62 : W, h = H / n, gap = 3
    const hs = common(gs.map((x, i) => i ? x.item.text : ' '), PW * 0.42, h - 8, 17, true), ss = common(gs.map(x => x.children.map(c => c.text).join('\n') || ' '), W - PW - 6, h - 8, 13)
    gs.forEach((x, i) => {
      const s = g.skin(i, n), t = i * h, b = t + h - gap, half = (y: number) => PW / 2 * y / H, c = PW / 2, w = half(t + h * 0.62) * 2 - 8
      g.add(`<path d="M${r(c - half(t))} ${r(t)}L${r(c + half(t))} ${r(t)}L${r(c + half(b))} ${r(b)}L${r(c - half(b))} ${r(b)}Z" fill="${s.fill}" stroke="${g.d.style === 'filled' ? 'none' : s.stroke}" stroke-width="1.25" stroke-linejoin="round"/>`)
      const size = i ? hs : Math.min(hs, fitSize(x.item.text, w, h * 0.55, hs, 7, true)); g.text(x.item.text, c - w / 2, i ? t : t + h * 0.38, w, i ? h - gap : h * 0.6, size, s.text, { bold: true })
      if (x.children.length) g.add(`<path d="M${r(c + half(t + h / 2) + 4)} ${r(t + h / 2)}H${r(PW)}" stroke="${tintColor(s.accent, 0.5)}" stroke-dasharray="3 3"/>`).text(x.children.map(k => k.text).join('\n'), PW + 6, t, W - PW - 6, h - gap, ss, g.d.ink, { align: 'start' })
    })
  },
  list(g, W, H) {
    const gs = groupsOf(g.d.items), n = gs.length, gap = Math.min(10, H * 0.04), h = (H - gap * (n - 1)) / n, detail = gs.some(x => x.children.length), lw = detail ? W * 0.32 : W
    const hs = common(gs.map(x => x.item.text), lw - 20, h - 8, 18, true), ss = common(gs.map(x => x.children.map(c => '• ' + c.text).join('\n') || ' '), W - lw - 28, h - 10, 14)
    gs.forEach((x, i) => {
      const s = g.skin(i, n), y = i * (h + gap)
      if (detail) g.add(`<rect x="${r(lw - 8)}" y="${r(y)}" width="${r(W - lw + 8)}" height="${r(h)}" rx="6" fill="${tintColor(s.accent, 0.12)}"/>`)
      g.add(roundBox(0, y, lw, h, s, 6)); g.text(x.item.text, 10, y + 4, lw - 20, h - 8, hs, s.text, { bold: true })
      if (x.children.length) g.text(x.children.map(c => '• ' + c.text).join('\n'), lw + 14, y + 5, W - lw - 28, h - 10, ss, g.d.ink, { align: 'start' })
    })
  },
  matrix(g, W, H) {
    const gs = groupsOf(g.d.items), centre = gs.length > 4 ? gs[0] : null, q = (centre ? gs.slice(1) : gs).slice(0, 4), gap = 8, bw = (W - gap) / 2, bh = (H - gap) / 2, [hs, ss] = boxSizes(q, bw - 28, bh - 24, 19)
    q.forEach((x, i) => { const s = g.skin(i, 4), bx = i % 2 * (bw + gap), by = Math.floor(i / 2) * (bh + gap); g.add(roundBox(bx, by, bw, bh, s, 9)); fillBox(g, x, bx + 14, by + 12, bw - 28, bh - 24, hs, ss, s.text) })
    if (centre) { const cw = W * 0.34, ch = H * 0.22, s: Skin = { fill: '#ffffff', stroke: g.d.colors[0], text: g.d.ink, accent: g.d.colors[0] }; g.add(roundBox((W - cw) / 2, (H - ch) / 2, cw, ch, s, ch / 2, 2)); g.text(centre.item.text, (W - cw) / 2 + 10, (H - ch) / 2, cw - 20, ch, fitSize(centre.item.text, cw - 20, ch - 8, 15, 7, true), s.text, { bold: true }) }
  },
  timeline(g, W, H) {
    const gs = groupsOf(g.d.items), n = gs.length, y = H / 2, slot = W / n, alternate = n > 4, tw = Math.min(alternate ? slot * 1.75 : slot - 8, W), half = H / 2 - 18
    const hs = common(gs.map(x => x.item.text), tw, half * 0.35, 15, true), ss = common(gs.map(x => x.children.map(c => c.text).join('\n') || ' '), tw, half * 0.6, 12.5)
    g.add(preset('rightArrow', 0, y - 9, W, 18, `fill="${tintColor(g.d.colors[0], 0.35)}"`, { adj1: 34000, adj2: 70000 }))
    gs.forEach((x, i) => {
      const cx = slot * (i + 0.5) * 0.98, s = g.skin(i, n), up = alternate ? i % 2 === 0 : false, body = x.children.map(c => c.text).join('\n'), base = g.d.style === 'filled' && !g.d.multicolor ? g.d.colors[0] : s.accent, color = shadeColor(base, luminance(base) > 0.3 ? 0.6 : 0.85), left = Math.min(Math.max(0, cx - tw / 2), W - tw)
      g.add(`<circle cx="${r(cx)}" cy="${r(y)}" r="8" fill="${g.d.style === 'outline' ? '#ffffff' : s.accent}" stroke="${g.d.style === 'outline' ? s.accent : '#ffffff'}" stroke-width="2.5"/>`)
      if (alternate) {
        g.add(`<path d="M${r(cx)} ${r(up ? y - 9 : y + 9)}V${r(up ? y - 18 : y + 18)}" stroke="${tintColor(g.d.colors[0], 0.6)}" stroke-width="1.5"/>`)
        const hh = wrapText(x.item.text, tw, hs, true).length * hs * 1.2, bh = body ? wrapText(body, tw, ss).length * ss * 1.2 : 0, top = up ? y - 20 - hh - bh : y + 20
        g.text(x.item.text, left, top, tw, hh, hs, color, { bold: true, v: 'top' }); if (body) g.text(body, left, top + hh, tw, bh, ss, g.d.ink, { v: 'top' })
      } else { g.text(x.item.text, left, 0, tw, y - 16, hs, color, { bold: true, v: 'bottom' }); if (body) g.text(body, left, y + 18, tw, half, ss, g.d.ink, { v: 'top' }) }
    })
  },
  venn(g, W, H) {
    const gs = groupsOf(g.d.items).slice(0, 5), n = gs.length, rad = n === 1 ? Math.min(W, H) / 2 : n === 2 ? Math.min(H / 2, W * 0.3) : Math.min(W, H) * (n === 3 ? 0.292 : 0.27), off = n === 1 ? 0 : n === 2 ? rad * 0.62 : rad * (n === 3 ? 0.72 : 0.85), cy = H / 2 + (n === 3 ? rad * 0.18 : 0)
    const pos = (i: number, k = 1) => { const a = n === 2 ? Math.PI * (1 - i) : -Math.PI / 2 + 2 * Math.PI * i / n; return [W / 2 + off * k * Math.cos(a), cy + off * k * Math.sin(a)] }
    const size = common(gs.map(x => x.item.text), rad * 1.05, rad * 0.7, 18, true)
    gs.forEach((_x, i) => { const [cx, y] = pos(i), c = g.d.multicolor || g.d.style === 'filled' ? g.d.colors[i % g.d.colors.length] : g.d.colors[0]; g.add(`<circle cx="${r(cx)}" cy="${r(y)}" r="${r(rad)}" fill="${g.d.style === 'outline' ? 'none' : c}" fill-opacity="${g.d.style === 'soft' ? 0.18 : 0.42}" stroke="${g.d.style === 'filled' ? '#ffffff' : c}" stroke-width="1.75"/>`) })
    gs.forEach((x, i) => { const [cx, y] = pos(i, n === 1 ? 1 : n === 2 ? 1.6 : 1.5), body = [x.item.text, ...x.children.map(c => c.text)].join('\n'); g.text(body, cx - rad * 0.55, y - rad * 0.4, rad * 1.1, rad * 0.8, x.children.length ? Math.min(size, fitSize(body, rad * 1.1, rad * 0.8, size)) : size, g.d.ink, { bold: true }) })
  },
  radial(g, W, H) {
    const gs = groupsOf(g.d.items), hub = gs[0], rest = gs.slice(1), n = rest.length, rad = Math.min(W, H) * (n > 6 ? 0.125 : 0.155), hr = Math.min(W, H) * 0.165, ox = W / 2 - rad, oy = H / 2 - rad, at = (i: number) => { const a = -Math.PI / 2 + 2 * Math.PI * i / Math.max(1, n); return [W / 2 + ox * Math.cos(a), H / 2 + oy * Math.sin(a)] }
    const size = common(rest.map(x => x.item.text).concat(' '), rad * 1.6, rad * 1.1, 14, true), wire = tintColor(g.d.colors[0], 0.5)
    rest.forEach((_x, i) => { const [x, y] = at(i); g.add(`<path d="M${r(W / 2)} ${r(H / 2)}L${r(x)} ${r(y)}" stroke="${wire}" stroke-width="2.5"/>`) })
    rest.forEach((x, i) => { const [cx, cy] = at(i), s = g.skin(i + 1, n + 1); g.add(`<circle cx="${r(cx)}" cy="${r(cy)}" r="${r(rad)}" fill="${s.fill}" stroke="${s.stroke}" stroke-width="1.5"/>`); g.text(x.item.text, cx - rad * 0.8, cy - rad * 0.55, rad * 1.6, rad * 1.1, size, s.text, { bold: true }) })
    const s = g.skin(0, n + 1); g.add(`<circle cx="${r(W / 2)}" cy="${r(H / 2)}" r="${r(hr)}" fill="${s.fill}" stroke="${s.stroke}" stroke-width="2"/>`); g.text(hub.item.text, W / 2 - hr * 0.8, H / 2 - hr * 0.6, hr * 1.6, hr * 1.2, fitSize(hub.item.text, hr * 1.6, hr * 1.2, 18, 7, true), s.text, { bold: true })
  }
}
export function diagramSvg(d: DiagramSource): string {
  const W = d.width, H = d.height, g = new Drawing(d), pad = 2
  LAYOUTS[d.layout](g, W - pad * 2, H - pad * 2)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${r(W * 4 / 3)}" height="${r(H * 4 / 3)}" viewBox="0 0 ${r(W)} ${r(H)}" font-family="${escXml(fontStack(d.font))}">${sourceMetadata(d)}<g transform="translate(${pad} ${pad})">${g.parts.join('')}</g></svg>`
}
/** Image attributes of a diagram. */
export function diagramImage(d: DiagramSource): { src: string; alt: string; width: number; height: number; source: DiagramSource } {
  checkDiagram(d)
  const label = DIAGRAM_LAYOUTS.find(l => l.id === d.layout)!.label
  return { src: svgDataUrl(diagramSvg(d)), alt: `${label} diagram: ${d.items.map(i => i.text).join(', ')}`.slice(0, 1000), width: d.width, height: d.height, source: d }
}
export { textWidth }
