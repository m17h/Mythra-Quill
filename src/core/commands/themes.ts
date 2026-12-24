/** Document themes: one transaction restyles styles, direct formatting, tables, shapes, charts and generated pictures. */
import type { Command, Transaction } from 'prosemirror-state'
import type { Mark, Node as PMNode } from 'prosemirror-model'
import { docAttrs } from '../model/document'
import { type BlockJSON, type DocTheme, type SectionAttrs } from '../model/schema'
import type { StyleSheet } from '../model/styles'
import { accentsOf, checkTheme, recolor, themeColorMap, themeOf, THEMES, type ThemeColors } from '../model/themes'
import { drawSource } from '../model/generated'
import { TRACK_SKIP_STEPS } from './trackChanges'

/** Mark every step from `first` on as untracked (theme and layout changes are never revisions, as in Word). */
export function untracked(tr: Transaction, first = 0): Transaction {
  const known = (tr.getMeta(TRACK_SKIP_STEPS) ?? []) as number[]
  return tr.setMeta(TRACK_SKIP_STEPS, [...known, ...Array.from({ length: tr.steps.length - first }, (_, i) => first + i)])
}
/** Styles that use the heading font when a theme has the same font for headings and body. */
const HEADING_ROLE = /^(Heading[12]|Title|TOCHeading)$/
interface Remap { colors: Map<string, string>; font(name: string, heading?: boolean): string; accents: { from: string[]; to: string[] }; from: DocTheme['colors']; to: DocTheme['colors'] }
function remapper(from: DocTheme, to: DocTheme): Remap {
  const same = from.fonts.heading === from.fonts.body
  return {
    colors: themeColorMap(from, to), accents: { from: accentsOf(from), to: accentsOf(to) }, from: from.colors, to: to.colors,
    font: (name, heading) => same ? name === from.fonts.body ? heading ? to.fonts.heading : to.fonts.body : name : name === from.fonts.heading ? to.fonts.heading : name === from.fonts.body ? to.fonts.body : name
  }
}
function objectAttrs(type: string, attrs: Record<string, unknown>, m: Remap): Record<string, unknown> {
  let next = recolor(attrs, m.colors)
  if (type === 'image' && next.source !== attrs.source) {
    const source = next.source as { kind?: string; font?: string }
    const drawn = source.kind === 'diagram' && source.font ? { ...source, font: m.font(source.font) } : source, src = drawSource(drawn)
    next = src ? { ...next, source: drawn, src } : { ...next, source: attrs.source }
  } else if (type === 'image' && (attrs.source as { kind?: string; font?: string } | null)?.kind === 'diagram') {
    const source = attrs.source as { font: string }, font = m.font(source.font)
    if (font !== source.font) { const drawn = { ...source, font }, src = drawSource(drawn); if (src) next = { ...next, source: drawn, src } }
  }
  if (type === 'shape') { const t = next.textStyle as { font?: string } | null; if (t?.font && m.font(t.font) !== t.font) next = { ...next, textStyle: { ...t, font: m.font(t.font) } } }
  // A chart without colours of its own is drawn in the theme's accents, so record the new ones.
  if (type === 'chart') { const o = next.options as { colors?: string[] } | null; if (!o?.colors?.length) next = { ...next, options: { ...o, colors: m.accents.to } } }
  return next
}
/** Theme change on block JSON (headers, footers, notes). */
function blockJSON<T>(value: T, m: Remap): T {
  const visit = (n: Record<string, unknown>): Record<string, unknown> => {
    const type = String(n.type), out: Record<string, unknown> = { ...n }
    if (n.attrs) out.attrs = ['image', 'shape', 'chart'].includes(type) ? objectAttrs(type, n.attrs as Record<string, unknown>, m) : recolor(n.attrs, m.colors)
    if (Array.isArray(n.marks)) out.marks = n.marks.map((k: { type: string; attrs?: Record<string, unknown> }) => markJSON(k, m))
    if (Array.isArray(n.content)) out.content = n.content.map(visit)
    return out
  }
  if (!Array.isArray(value)) return value
  const next = (value as Record<string, unknown>[]).map(visit)
  return JSON.stringify(next) === JSON.stringify(value) ? value : next as T
}
function markJSON(k: { type: string; attrs?: Record<string, unknown> }, m: Remap): { type: string; attrs?: Record<string, unknown> } {
  if (k.type === 'font_family' && typeof k.attrs?.name === 'string') return { ...k, attrs: { ...k.attrs, name: m.font(k.attrs.name) } }
  return k.attrs ? { ...k, attrs: recolor(k.attrs, m.colors) } : k
}
const variants = (set: Record<string, BlockJSON[] | undefined>, m: Remap) => { let changed = false; const out = Object.fromEntries(Object.entries(set ?? {}).map(([k, v]) => { const n = blockJSON(v, m); if (n !== v) changed = true; return [k, n] })); return changed ? out : set }

function restyle(sheet: StyleSheet, m: Remap): StyleSheet {
  const run = <T extends { fontFamily?: string } | undefined>(r: T, heading: boolean): T => r?.fontFamily ? { ...r, fontFamily: m.font(r.fontFamily, heading) } : r
  // Link styles follow the link colours even when another colour of the theme has the same value.
  const link = (d: StyleSheet['styles'][number], i: number) => { const k = d.id === 'Hyperlink' ? 'hyperlink' : d.id === 'FollowedHyperlink' ? 'followedHyperlink' : null; return k && sheet.styles[i].run?.color?.toLowerCase() === m.from[k].toLowerCase() ? { ...d, run: { ...d.run, color: m.to[k].toLowerCase() } } : d }
  const s = recolor(sheet, m.colors)
  return { defaults: { ...s.defaults, run: run(s.defaults.run, false) }, styles: s.styles.map(link).map(d => d.run?.fontFamily ? { ...d, run: run(d.run, HEADING_ROLE.test(d.id)) } : d) }
}

/** Change the document theme. `patch` may replace the whole theme, only its colours, or only its fonts. */
export function applyThemeTr(tr: Transaction, patch: Partial<DocTheme>): Transaction {
  const first = tr.steps.length, attrs = docAttrs(tr.doc), from = themeOf(attrs.settings)
  const to = checkTheme({ name: patch.name ?? from.name, colors: { ...from.colors, ...patch.colors }, fonts: { ...from.fonts, ...patch.fonts } }), m = remapper(from, to)
  const settings = { ...recolor({ ...attrs.settings, theme: null }, m.colors), theme: to }
  tr.setDocAttribute('styles', restyle(attrs.styles, m)).setDocAttribute('settings', settings)
  const changes: [pos: number, node: PMNode, attrs: Record<string, unknown>][] = [], markChanges: [from: number, to: number, old: Mark, next: Mark][] = []
  tr.doc.descendants((n, pos) => {
    const type = n.type.name
    for (const k of n.marks) {
      const next = type === 'text' || n.isInline ? markJSON({ type: k.type.name, attrs: k.attrs }, m).attrs : null
      if (next && JSON.stringify(next) !== JSON.stringify(k.attrs)) markChanges.push([pos, pos + n.nodeSize, k, k.type.create(next)])
    }
    if (n.isText) return false
    let next: Record<string, unknown>
    if (type === 'section') { const a = n.attrs as SectionAttrs; next = { ...a, headers: variants(a.headers as Record<string, BlockJSON[]>, m), footers: variants(a.footers as Record<string, BlockJSON[]>, m), pageBorders: recolor(a.pageBorders, m.colors) }; if (Object.entries(next).every(([k, v]) => v === n.attrs[k])) next = n.attrs }
    else if (type === 'footnote') { const content = blockJSON(n.attrs.content, m); next = content === n.attrs.content ? n.attrs : { ...n.attrs, content } }
    else next = ['image', 'shape', 'chart'].includes(type) ? objectAttrs(type, n.attrs, m) : recolor(n.attrs, m.colors)
    if (next !== n.attrs) changes.push([pos, n, next])
    return true
  })
  // Attribute and mark steps never move positions, so they can be applied in order.
  for (const [pos, node, next] of changes) for (const [k, v] of Object.entries(next)) if (v !== node.attrs[k]) tr.setNodeAttribute(pos, k, v)
  for (const [a, b, old, next] of markChanges) tr.removeMark(a, b, old).addMark(a, b, next)
  return untracked(tr, first)
}
export const applyTheme = (patch: Partial<DocTheme>): Command => (state, dispatch) => { if (dispatch) dispatch(applyThemeTr(state.tr, patch)); return true }
export function themeByName(name: string): DocTheme {
  const t = THEMES.find(x => x.name.toLowerCase() === name.trim().toLowerCase())
  if (!t) throw new Error(`Unknown theme: ${name}. Available: ${THEMES.map(x => x.name).join(', ')}.`)
  return t
}
export type { ThemeColors }
