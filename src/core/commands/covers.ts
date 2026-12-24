/** Cover pages: a first section built from ordinary paragraphs and shapes, marked by a hidden bookmark. */
import { TextSelection, type Command } from 'prosemirror-state'
import type { Node as PMNode } from 'prosemirror-model'
import { schema, type DocMetadata, type DocTheme, type ObjectEffects, type SectionAttrs } from '../model/schema'
import { defaultSectionAttrs, docAttrs, newId } from '../model/document'
import { luminance, readableOn, shadeColor, themeOf, tintColor } from '../model/themes'
import { untracked } from './themes'

/** Word hides bookmarks that start with an underscore; the name survives .docx round trips. */
export const COVER_BOOKMARK = '_QuillCover'
interface Page { w: number; h: number; t: DocTheme }
interface TextOptions { size: number; color?: string; bold?: boolean; heading?: boolean; before?: number; after?: number; align?: 'left' | 'center' | 'right'; spacing?: number; caps?: boolean; left?: number; right?: number; line?: number }
interface CoverDef { id: string; label: string; margins: (p: Page) => [top: number, right: number, bottom: number, left: number]; build: (p: Page, x: CoverText) => { shapes: PMNode[]; blocks: PMNode[] } }
export interface CoverText { title: string; subtitle: string; author: string; date: string }

const shape = (kind: string, x: number, y: number, w: number, h: number, fill: string, extra: { stroke?: string; strokeWidth?: number; rotation?: number; effects?: ObjectEffects } = {}): PMNode => schema.nodes.shape.create({
  id: newId('shape'), kind, width: w, height: h, fill, stroke: 'none', strokeWidth: 0, text: '', wrap: 'behind', ...extra,
  position: { h: { relative: 'page', offset: x }, v: { relative: 'page', offset: y }, behindText: true }
})
const text = (p: Page, value: string, o: TextOptions, styleId = 'NoSpacing'): PMNode => {
  const m = schema.marks, marks = [m.font_size.create({ size: o.size }), m.font_family.create({ name: o.heading ? p.t.fonts.heading : p.t.fonts.body })]
  if (o.color) marks.push(m.text_color.create({ color: o.color }))
  if (o.bold) marks.push(m.bold.create())
  if (o.caps) marks.push(m.caps.create())
  if (o.spacing) marks.push(m.char_spacing.create({ value: o.spacing }))
  return schema.nodes.paragraph.create({ id: newId('p'), styleId, align: o.align ?? 'left', spaceBefore: o.before ?? 0, spaceAfter: o.after ?? 0, lineSpacing: o.line ?? 1, lineRule: 'auto', indentLeft: o.left ?? null, indentRight: o.right ?? null }, value ? schema.text(value, marks) : undefined)
}
/** Titles shrink as they get longer so they stay on two or three lines. */
const titleSize = (s: string, max: number) => Math.max(24, Math.round(max * Math.min(1, Math.sqrt(26 / Math.max(26, s.length)))))
const title = (p: Page, x: CoverText, o: Omit<TextOptions, 'size' | 'heading'> & { max: number }) => text(p, x.title, { ...o, heading: true, size: titleSize(x.title, o.max), line: 0.95 }, 'Title')
const dark = (p: Page) => p.t.colors.dark2
const byline = (x: CoverText) => [x.author, x.date].filter(Boolean).join('  |  ')

export const COVERS: CoverDef[] = [
  { id: 'horizon', label: 'Horizon', margins: p => [p.h * 0.12, 60, 48, 60], build: (p, x) => {
    const c = p.t.colors.accent1, on = readableOn(c)
    return { shapes: [shape('rect', 0, 0, p.w, p.h * 0.56, c), shape('rect', 0, p.h * 0.56, p.w, 9, p.t.colors.accent2)], blocks: [
      text(p, x.date, { size: 13, color: on, spacing: 1.2, caps: true, before: 0 }), title(p, x, { max: 48, color: on, before: p.h * 0.19, after: 10 }), text(p, x.subtitle, { size: 18, color: on }),
      text(p, x.author, { size: 15, color: dark(p), bold: true, before: p.h * 0.2 })] } } },
  { id: 'sidebar', label: 'Sidebar', margins: p => [p.h * 0.3, 54, 54, p.w * 0.34 + 36], build: (p, x) => ({ shapes: [shape('rect', 0, 0, p.w * 0.3, p.h, dark(p)), shape('rect', p.w * 0.3, 0, 10, p.h, p.t.colors.accent1), shape('rect', p.w * 0.3 - 74, p.h * 0.72, 74, 74, p.t.colors.accent2)], blocks: [
    title(p, x, { max: 44, color: shadeColor(p.t.colors.accent1, 0.75), after: 12 }), text(p, x.subtitle, { size: 17, color: '#404040', after: 0 }), text(p, x.author, { size: 14, bold: true, before: p.h * 0.24, color: dark(p) }), text(p, x.date, { size: 13, color: '#595959', before: 4 })] }) },
  { id: 'frame', label: 'Frame', margins: p => [p.h * 0.31, 96, 80, 96], build: (p, x) => ({ shapes: [shape('rect', 34, 34, p.w - 68, p.h - 68, 'none', { stroke: p.t.colors.accent1, strokeWidth: 2.25 }), shape('rect', 42, 42, p.w - 84, p.h - 84, 'none', { stroke: p.t.colors.accent1, strokeWidth: 0.75 }), shape('rect', p.w / 2 - 36, p.h * 0.31 - 22, 72, 3, p.t.colors.accent2)], blocks: [
    title(p, x, { max: 42, align: 'center', color: dark(p), after: 14 }), text(p, x.subtitle, { size: 17, align: 'center', color: '#404040' }), text(p, x.author, { size: 14, align: 'center', before: p.h * 0.26, color: dark(p), spacing: 1, caps: true }), text(p, x.date, { size: 13, align: 'center', before: 6, color: '#595959' })] }) },
  { id: 'bold', label: 'Bold', margins: p => [p.h * 0.1, 60, 40, 60], build: (p, x) => { const c = shadeColor(p.t.colors.accent1, luminance(p.t.colors.accent1) > 0.2 ? 0.7 : 0.9); return { shapes: [shape('rect', 0, 0, p.w, p.h, c), shape('rect', 60, p.h * 0.47, 96, 7, p.t.colors.accent2)], blocks: [
    text(p, x.author, { size: 14, color: '#ffffff', spacing: 1.2, caps: true }), title(p, x, { max: 58, color: '#ffffff', before: p.h * 0.4, after: 12 }), text(p, x.subtitle, { size: 20, color: tintColor(c, 0.25) }), text(p, x.date, { size: 14, color: '#ffffff', before: p.h * 0.1 })] } } },
  { id: 'angles', label: 'Angles', margins: p => [p.h * 0.16, 72, 40, 72], build: (p, x) => ({ shapes: [
    shape('rtTriangle', 0, p.h * 0.5, p.w, p.h * 0.5, p.t.colors.accent1), shape('rtTriangle', 0, p.h * 0.66, p.w * 0.78, p.h * 0.34, dark(p)), shape('rtTriangle', p.w * 0.62, p.h * 0.84, p.w * 0.38, p.h * 0.16, p.t.colors.accent2, { effects: { flipH: true } })], blocks: [
    title(p, x, { max: 50, color: dark(p), after: 12 }), text(p, x.subtitle, { size: 19, color: shadeColor(p.t.colors.accent1, 0.8) }), text(p, x.author, { size: 14, bold: true, color: dark(p), before: 48 }), text(p, x.date, { size: 13, color: '#595959', before: 4 })] }) },
  { id: 'circles', label: 'Circles', margins: p => [p.h * 0.47, 66, 48, 66], build: (p, x) => { const o = (v: number) => ({ effects: { opacity: v } }), s = p.w * 0.56; return { shapes: [
    shape('ellipse', p.w - s * 0.82, -s * 0.24, s, s, p.t.colors.accent1, o(0.85)), shape('ellipse', p.w - s * 1.3, s * 0.34, s * 0.55, s * 0.55, p.t.colors.accent2, o(0.75)), shape('ellipse', p.w - s * 0.52, s * 0.62, s * 0.36, s * 0.36, p.t.colors.accent4, o(0.75))], blocks: [
    title(p, x, { max: 48, color: dark(p), after: 10 }), text(p, x.subtitle, { size: 18, color: '#404040' }), text(p, x.author, { size: 14, bold: true, color: shadeColor(p.t.colors.accent1, 0.8), before: p.h * 0.17 }), text(p, x.date, { size: 13, color: '#595959', before: 4 })] } } },
  { id: 'classic', label: 'Classic', margins: p => [p.h * 0.24, 84, 60, 84], build: (p, x) => ({ shapes: [shape('rect', 84, p.h * 0.24 - 24, p.w - 168, 1.5, dark(p)), shape('rect', 84, p.h * 0.86, p.w - 168, 1.5, dark(p))], blocks: [
    title(p, x, { max: 40, color: dark(p), after: 16 }), text(p, x.subtitle, { size: 18, color: '#595959' }), text(p, byline(x), { size: 13, color: dark(p), before: p.h * 0.36 })] }) },
  { id: 'mosaic', label: 'Mosaic', margins: p => [p.h * 0.5, 60, 40, 60], build: (p, x) => { const u = p.w / 6, c = p.t.colors, k = [[0, 0, 2, 2, c.accent1], [2, 0, 1, 1, c.accent2], [3, 0, 3, 1, dark(p)], [2, 1, 1, 1, tintColor(c.accent1, 0.4)], [3, 1, 1, 2, c.accent1], [4, 1, 2, 2, tintColor(c.accent2, 0.75)], [0, 2, 1, 1, c.accent4], [1, 2, 2, 1, dark(p)]] as [number, number, number, number, string][]; return { shapes: k.map(([a, b, w, h, f]) => shape('rect', a * u, b * u, w * u + 0.5, h * u + 0.5, f)), blocks: [
    title(p, x, { max: 46, color: dark(p), after: 10 }), text(p, x.subtitle, { size: 18, color: '#404040' }), text(p, byline(x), { size: 14, color: shadeColor(c.accent1, 0.8), bold: true, before: p.h * 0.14 })] } } }
]
export function coverText(meta: DocMetadata, now = new Date(), language = 'en-US'): CoverText {
  let date: string
  try { date = now.toLocaleDateString(language || 'en-US', { year: 'numeric', month: 'long', day: 'numeric' }) } catch { date = now.toDateString() }
  return { title: meta.title.trim() || '[Document title]', subtitle: meta.subject.trim() || '[Document subtitle]', author: meta.author.trim() || '[Author name]', date }
}
/** Build the cover section for a page size and theme. */
export function buildCover(id: string, base: SectionAttrs, theme: DocTheme, x: CoverText): PMNode {
  const def = COVERS.find(c => c.id === id); if (!def) throw new Error(`Unknown cover page: ${id}. Available: ${COVERS.map(c => c.id).join(', ')}.`)
  const page: Page = { w: base.pageWidth, h: base.pageHeight, t: theme }, [top, right, bottom, left] = def.margins(page), { shapes, blocks } = def.build(page, x)
  const first = blocks[0], anchored = first.copy(first.content.append(schema.nodes.paragraph.create(null, [schema.nodes.bookmark.create({ name: COVER_BOOKMARK, kind: 'point' }), ...shapes]).content))
  return schema.nodes.section.create({ ...defaultSectionAttrs(), id: newId('s'), pageWidth: base.pageWidth, pageHeight: base.pageHeight, orientation: base.orientation, margins: { top, right, bottom, left, header: 36, footer: 36, gutter: 0 }, headers: {}, footers: {} }, [anchored, ...blocks.slice(1)])
}
export function hasCover(doc: PMNode): boolean {
  let found = false
  if (doc.childCount > 1) doc.firstChild!.descendants(n => { if (n.type.name === 'bookmark' && n.attrs.name === COVER_BOOKMARK) found = true; return !found })
  return found
}
/** Insert a cover before the document, or replace the current one. */
export const insertCover = (id: string, x?: Partial<CoverText>): Command => (state, dispatch) => {
  const attrs = docAttrs(state.doc), replacing = hasCover(state.doc), body = state.doc.child(replacing ? 1 : 0)
  // Without a title in the document properties, use the title typed at the top of the document.
  let typed = ''
  body.forEach((b, _o, i) => { if (!typed && i < 6 && b.attrs.styleId === 'Title') typed = b.textContent.trim().slice(0, 200) })
  const cover = buildCover(id, body.attrs as SectionAttrs, themeOf(attrs.settings), { ...coverText(attrs.metadata, new Date(), attrs.settings.language), ...(typed && !attrs.metadata.title.trim() ? { title: typed } : {}), ...x })
  if (dispatch) {
    const tr = state.tr, end = replacing ? state.doc.firstChild!.nodeSize : 0
    tr.replaceWith(0, end, cover)
    const at = cover.nodeSize
    if (body.attrs.breakType === 'continuous') tr.setNodeAttribute(at, 'breakType', 'nextPage')
    // Numbering starts on the first page after the cover, like a printed report.
    if (!replacing && body.attrs.pageNumberStart === null) tr.setNodeAttribute(at, 'pageNumberStart', 1)
    tr.setSelection(TextSelection.near(tr.doc.resolve(1)))
    dispatch(untracked(tr).scrollIntoView())
  }
  return true
}
export const removeCover: Command = (state, dispatch) => {
  if (!hasCover(state.doc)) return false
  if (dispatch) {
    const tr = state.tr.delete(0, state.doc.firstChild!.nodeSize)
    if (tr.doc.firstChild!.attrs.pageNumberStart === 1) tr.setNodeAttribute(0, 'pageNumberStart', null)
    tr.setSelection(TextSelection.near(tr.doc.resolve(1)))
    dispatch(untracked(tr).scrollIntoView())
  }
  return true
}
/** Word's Blank Page: a page break before and after an empty paragraph, as one step. */
export const insertBlankPage: Command = (state, dispatch) => {
  const $from = state.selection.$from
  if ($from.depth < 2 || $from.node(1).type.name !== 'section' || $from.node(2).type.name !== 'paragraph') return false
  if (dispatch) {
    const tr = state.tr.deleteSelection(), $pos = tr.selection.$from, br = () => schema.nodes.page_break.create(), empty = () => schema.nodes.paragraph.create({ id: newId('p'), styleId: 'Normal' })
    let at: number
    if ($pos.parentOffset === 0) at = $pos.before(2)
    else if ($pos.parentOffset === $pos.parent.content.size) at = $pos.after(2)
    else { tr.split($pos.pos, 1, [{ type: schema.nodes.paragraph, attrs: { ...$pos.parent.attrs, id: newId('p') } }]); at = tr.selection.$from.before(2) }
    const after = tr.doc.resolve(at).nodeAfter, nodes = [br(), empty(), br(), ...(after ? [] : [empty()])]
    tr.insert(at, nodes).setSelection(TextSelection.create(tr.doc, at + 2))
    dispatch(tr.scrollIntoView())
  }
  return true
}
