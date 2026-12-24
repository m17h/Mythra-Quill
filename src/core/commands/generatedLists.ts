/** Entries of generated lists (`toc` nodes): contents, figures, index, bibliography. */
import { TextSelection, type Command, type Transaction } from 'prosemirror-state'
import type { Node as PMNode } from 'prosemirror-model'
import { schema, type BlockJSON } from '../model/schema'
import { docAttrs, findBlockById, newId, paragraphText } from '../model/document'
import { computeListLabels } from '../model/numbering'
import { findStyle } from '../model/styles'
import { applyTocLook, lineStyleId, withListStyles } from '../refs/listStyles'
import { optionsOf, sequenceName, labelOfSequence, type ListKind, type ListOptions, type TocOptions } from '../refs/listCodes'
import { buildIndex, buildIndexMark, parseIndexMark, type IndexMark, type IndexOptions, type ListEntry, type MarkedEntry, type PageRef } from '../refs/indexEntries'
import { parseFieldCode, referenceTarget, type FieldContext } from './fields'
import { insertBlock } from './insert'
import { bibliographyEntries } from './citations'
import { paragraphAt, sectionAt } from './query'

export type { ListEntry } from '../refs/indexEntries'
export type { ListKind, ListOptions, TocOptions, FiguresOptions } from '../refs/listCodes'
export type { IndexMark, IndexOptions } from '../refs/indexEntries'
export { buildIndexMark, parseIndexMark } from '../refs/indexEntries'
export { TOC_LOOKS } from '../refs/listStyles'
export { listCode, optionsOf as listOptions } from '../refs/listCodes'

type PageContext = Pick<FieldContext, 'pageOf' | 'pageOfPos' | 'displayPageOfPos'>
const pageLabel = (ctx: PageContext, pos: number): number | string | null => ctx.displayPageOfPos?.(pos) ?? (ctx.pageOfPos ?? ctx.pageOf)?.(pos) ?? null
const deleted = (n: PMNode) => n.marks.some(m => m.type.name === 'deletion')

/** Headings (and chosen styles) for a table of contents, tables included, numbering as "1.1<tab>Title". */
export function contentsEntries(doc: PMNode, levels = 3, options: TocOptions = {}, ctx: PageContext = {}): ListEntry[] {
  const { styles } = docAttrs(doc), out: ListEntry[] = [], levelOf = new Map<string, number>()
  const styleLevel = (id: string): number => {
    let level = levelOf.get(id)
    if (level !== undefined) return level
    level = 0
    const own = options.styleLevels?.[id]
    if (own) level = own
    else if (options.headings !== false || options.outline !== false) {
      const seen = new Set<string>()
      for (let s = findStyle(styles, id); s && !seen.has(s.id); s = findStyle(styles, s.basedOn)) {
        seen.add(s.id)
        const heading = /^Heading([1-9])$/.exec(s.id)
        if (s.para?.outlineLevel === undefined) continue
        if (s.para.outlineLevel <= 8 && (heading && s.id === id ? options.headings !== false : options.outline !== false)) level = s.para.outlineLevel + 1
        break
      }
      if (level < (options.from ?? 1) || level > levels) level = 0
    }
    levelOf.set(id, level)
    return level
  }
  let labels: ReturnType<typeof computeListLabels> | null = null
  doc.descendants((n, pos) => {
    if (n.type.name === 'table_row' && n.attrs.revision?.type === 'delete') return false
    if (n.type.name !== 'paragraph') return true
    const direct = n.attrs.outlineLevel as number | null
    let level = styleLevel(n.attrs.styleId)
    if (direct !== null && !options.styleLevels?.[n.attrs.styleId] && options.outline !== false) level = direct <= 8 && direct + 1 >= (options.from ?? 1) && direct + 1 <= levels ? direct + 1 : 0
    if (!level) return false
    let text = paragraphText(n).replace(/\s*\n\s*/g, ' ').trim()
    if (!text) return false
    const style = findStyle(styles, n.attrs.styleId)
    if (n.attrs.numId || style?.para?.numId) { labels ??= computeListLabels(doc); const l = labels.get(pos); if (l && l.level.format !== 'bullet' && l.label) text = `${l.label}\t${text}` }
    out.push({ text, level, target: n.attrs.id, page: pageLabel(ctx, pos) })
    return false
  })
  return out
}

/** Caption labels in use (SEQ identifiers), with Word's three first. */
export function captionLabels(doc: PMNode): string[] {
  const out = ['Figure', 'Table', 'Equation'], seen = new Set(out.map(s => s.toLowerCase()))
  doc.descendants(n => { if (n.type.name === 'field' && n.attrs.fieldType === 'SEQ') { const label = labelOfSequence(parseFieldCode(n.attrs.instruction).argument); if (label && !seen.has(label.toLowerCase())) { seen.add(label.toLowerCase()); out.push(label) } } return true })
  return out
}
/** Captions with a SEQ number of one label. */
export function figureEntries(doc: PMNode, label: string, captionOnly = false, ctx: PageContext = {}): ListEntry[] {
  const out: ListEntry[] = [], name = sequenceName(label).toLowerCase()
  doc.descendants((n, pos) => {
    if (n.type.name === 'table_row' && n.attrs.revision?.type === 'delete') return false
    if (n.type.name !== 'paragraph') return true
    let at = -1
    n.forEach((c, _o, i) => { if (at < 0 && c.type.name === 'field' && c.attrs.fieldType === 'SEQ' && !deleted(c) && parseFieldCode(c.attrs.instruction).argument.toLowerCase() === name) at = i })
    if (at < 0) return false
    const text = (captionOnly ? paragraphText(n.copy(n.content.cut(offsetAfter(n, at)))).replace(/^[\s:.–—-]+/, '') : paragraphText(n)).replace(/\s*\n\s*/g, ' ').trim()
    if (text) out.push({ text, level: 1, target: n.attrs.id, page: pageLabel(ctx, pos) })
    return false
  })
  return out
}
const offsetAfter = (n: PMNode, index: number): number => { let o = 0; for (let i = 0; i <= index; i++) o += n.child(i).nodeSize; return o }

/** Every XE field, those inside footnotes at their reference mark. */
export function indexMarks(doc: PMNode, ctx: PageContext = {}): (MarkedEntry & { pos: number; nested: boolean })[] {
  const out: (MarkedEntry & { pos: number; nested: boolean })[] = [], physical = (pos: number) => (ctx.pageOfPos ?? ctx.pageOf)?.(pos) ?? null
  const ref = (pos: number): PageRef => { const label = pageLabel(ctx, pos); return { page: physical(pos), label: label === null ? '' : String(label) } }
  const add = (instruction: string, pos: number, nested: boolean) => {
    const mark = parseIndexMark(instruction)
    if (!mark) return
    let at = ref(pos)
    if (mark.bookmark) { const t = referenceTarget(doc, mark.bookmark); if (t) { const from = ref(t.from), to = ref(t.to); at = { ...from, endPage: to.page, endLabel: to.label } } }
    out.push({ mark, at, pos, nested })
  }
  const walk = (json: BlockJSON[] | undefined, pos: number) => { for (const n of json ?? []) { if ((n as { type?: string }).type === 'field' && (n as unknown as { attrs?: { fieldType?: string; instruction?: string } }).attrs?.fieldType === 'XE') add((n as unknown as { attrs: { instruction: string } }).attrs.instruction, pos, true); walk((n as { content?: BlockJSON[] }).content, pos) } }
  doc.descendants((n, pos) => {
    if (n.type.name === 'field') { if (n.attrs.fieldType === 'XE' && !deleted(n)) add(n.attrs.instruction, pos, false) } else if (n.type.name === 'footnote' && !deleted(n)) walk(n.attrs.content, pos)
    return !(n.type.name === 'table_row' && n.attrs.revision?.type === 'delete')
  })
  return out
}

export function listEntries(doc: PMNode, list: { kind: ListKind; levels: number; options: unknown }, ctx: PageContext = {}): ListEntry[] {
  const o = optionsOf(list)
  switch (list.kind) {
    case 'figures': return figureEntries(doc, o.label ?? 'Figure', o.captionOnly, ctx)
    case 'index': return buildIndex(indexMarks(doc, ctx), o)
    case 'bibliography': return bibliographyEntries(doc)
    default: return contentsEntries(doc, list.levels, o, ctx)
  }
}
const sameEntries = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
/** Recompute every generated list (or those of `kinds`) and add the styles their lines need. */
export function refreshLists(tr: Transaction, ctx: PageContext = {}, kinds?: ListKind[]): Transaction {
  const doc = tr.doc, needed = new Set<string>()
  doc.descendants((n, pos) => {
    if (n.type.name !== 'toc') return !n.isTextblock
    const kind = n.attrs.kind as ListKind
    if (kinds && !kinds.includes(kind)) return false
    // A bibliography in a Word-only style keeps the text Word produced.
    const next = listEntries(doc, n.attrs as { kind: ListKind; levels: number; options: unknown }, ctx)
    const entries = kind === 'bibliography' && !next.length && docAttrs(doc).settings.bibliography?.style.startsWith('word:') ? n.attrs.entries as ListEntry[] : next
    for (const e of entries) needed.add(lineStyleId(kind, e))
    if (!sameEntries(entries, n.attrs.entries)) tr.setNodeAttribute(pos, 'entries', entries)
    return false
  })
  ensureStyles(tr, needed)
  return tr
}
function ensureStyles(tr: Transaction, ids: Iterable<string>): void {
  const sheet = docAttrs(tr.doc).styles, next = withListStyles(sheet, ids)
  if (next !== sheet) tr.setDocAttribute('styles', next)
}

export interface ContentsSettings { title?: string; levels?: number; leader?: string; showPageNumbers?: boolean; hyperlinks?: boolean; options?: ListOptions | null }

/** Insert a table of contents with custom levels, styles, leader and look. */
export const insertContents = (s: ContentsSettings = {}, ctx: PageContext = {}): Command => (state, dispatch) => {
  const levels = clampLevel(s.levels ?? 3), options = s.options ?? null
  const node = schema.nodes.toc.create({ id: newId('toc'), kind: 'toc', levels, options, title: s.title ?? 'Contents', leader: s.leader ?? 'dot', showPageNumbers: s.showPageNumbers !== false, hyperlinks: s.hyperlinks !== false, entries: contentsEntries(state.doc, levels, optionsOf({ options }), ctx) })
  return insertBlock(node)(state, dispatch && (tr => { finishContents(tr, options); dispatch(tr) }))
}
function finishContents(tr: Transaction, options: ListOptions | null): void {
  const look = options?.look
  if (look) { const sheet = docAttrs(tr.doc).styles, next = applyTocLook(sheet, look); if (next !== sheet) tr.setDocAttribute('styles', next) }
  refreshStylesOnly(tr)
}
function refreshStylesOnly(tr: Transaction): void { const ids = new Set<string>(); tr.doc.descendants(n => { if (n.type.name === 'toc') for (const e of n.attrs.entries as ListEntry[]) ids.add(lineStyleId(n.attrs.kind, e)); return !n.isTextblock }); ensureStyles(tr, ids) }
const clampLevel = (n: number) => { if (!Number.isInteger(n) || n < 1 || n > 9) throw new Error('Levels must be a whole number from 1 to 9.'); return n }

/** Change an existing list (Modify / Options dialogs), refreshing its entries. */
export const setListAttrs = (id: string, patch: ContentsSettings, ctx: PageContext = {}): Command => (state, dispatch) => {
  const found = findBlockById(state.doc, id)
  if (found?.node.type.name !== 'toc') return false
  if (patch.levels !== undefined) clampLevel(patch.levels)
  if (dispatch) {
    const attrs = { ...found.node.attrs, ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) } as { kind: ListKind; levels: number; options: ListOptions | null }
    const tr = state.tr.setNodeMarkup(found.pos, undefined, { ...attrs, entries: listEntries(state.doc, attrs, ctx) })
    if (attrs.kind === 'index' && patch.options) setIndexColumns(tr, id, patch.options.columns ?? 1)
    if (attrs.kind === 'toc') finishContents(tr, patch.options ?? null); else refreshStylesOnly(tr)
    dispatch(tr)
  }
  return true
}

export interface FiguresSettings { label?: string; captionOnly?: boolean; leader?: string; showPageNumbers?: boolean; hyperlinks?: boolean }
export const insertTableOfFigures = (s: FiguresSettings = {}, ctx: PageContext = {}): Command => (state, dispatch) => {
  const label = s.label?.trim() || 'Figure', options: ListOptions = { label, ...(s.captionOnly ? { captionOnly: true } : {}) }
  const node = schema.nodes.toc.create({ id: newId('toc'), kind: 'figures', levels: 1, options, title: '', leader: s.leader ?? 'dot', showPageNumbers: s.showPageNumbers !== false, hyperlinks: s.hyperlinks !== false, entries: figureEntries(state.doc, label, s.captionOnly, ctx) })
  return insertBlock(node)(state, dispatch && (tr => { ensureStyles(tr, ['TableofFigures']); dispatch(tr) }))
}

const oneColumn = { count: 1, space: 36, separator: false }
/** Two or more columns put the index in its own continuous section, as Word does. */
export const insertIndex = (options: IndexOptions & { leader?: string } = {}, ctx: PageContext = {}): Command => (state, dispatch) => {
  const { leader, ...rest } = options, columns = rest.columns ?? 2
  if (!Number.isInteger(columns) || columns < 1 || columns > 4) throw new Error('An index can have 1 to 4 columns.')
  const para = paragraphAt(state), section = sectionAt(state)
  if (!para || !section || columns > 1 && state.doc.resolve(para.pos).depth !== 1) return false
  const opts: IndexOptions = { ...rest, columns }
  const node = schema.nodes.toc.create({ id: newId('toc'), kind: 'index', levels: 9, options: opts, title: '', leader: leader ?? 'dot', hyperlinks: false, entries: buildIndex(indexMarks(state.doc, ctx), opts) })
  return insertBlock(node)(state, dispatch && (tr => { setIndexColumns(tr, node.attrs.id, columns); refreshStylesOnly(tr); dispatch(tr) }))
}
/** Give the index its own columned section, or change / dissolve the one it has. */
function setIndexColumns(tr: Transaction, id: string, columns: number): void {
  const found = findBlockById(tr.doc, id)
  if (!found) return
  const $pos = tr.doc.resolve(found.pos)
  if ($pos.depth !== 1) return
  const section = $pos.parent, sectionPos = $pos.before(), alone = section.childCount === 1, cols = { ...oneColumn, count: columns }
  if (alone) { tr.setNodeAttribute(sectionPos, 'columns', cols); return }
  if (columns < 2) return
  const index = $pos.index(), before = section.content.cut(0, $pos.parentOffset), after = section.content.cut($pos.parentOffset + found.node.nodeSize)
  // The first part keeps the section's own start; the later parts inherit headers and page numbering.
  const rest = { ...section.attrs, headers: {}, footers: {}, titlePage: false, pageNumberStart: null, breakType: 'continuous' }
  const empty = () => schema.nodes.paragraph.create({ id: newId('p') })
  const S = schema.nodes.section, parts: PMNode[] = []
  if (index > 0) parts.push(S.create(section.attrs, before))
  parts.push(S.create({ ...(index > 0 ? rest : section.attrs), id: index > 0 ? newId('s') : section.attrs.id, columns: cols }, found.node))
  parts.push(S.create({ ...rest, id: newId('s') }, after.childCount ? after : empty()))
  tr.replaceWith(sectionPos, sectionPos + section.nodeSize, parts)
  tr.setSelection(TextSelection.near(tr.doc.resolve(sectionPos + parts.slice(0, -1).reduce((n, p) => n + p.nodeSize, 0) + 2)))
}

/** Put an XE field after the selection (Mark Entry). The selection is kept so Mark All can follow. */
export const markIndexEntry = (mark: IndexMark): Command => (state, dispatch) => {
  const instruction = buildIndexMark(mark), $to = state.selection.$to
  if (!$to.parent.inlineContent) return false
  if (dispatch) dispatch(state.tr.insert(state.selection.to, schema.nodes.field.create({ fieldType: 'XE', instruction, result: '' })))
  return true
}
/** Mark the first exact match in every paragraph, as Word's Mark All does. Paragraphs already marked are skipped. */
export const markAllIndexEntries = (text: string, mark: IndexMark): Command => (state, dispatch) => {
  const instruction = buildIndexMark(mark), at: number[] = []
  if (!text.trim()) return false
  state.doc.descendants((n, pos) => {
    if (n.type.name === 'table_row' && n.attrs.revision?.type === 'delete') return false
    if (n.type.name !== 'paragraph') return true
    let line = '', marked = false; const map: number[] = []
    n.forEach((c, o) => { if (c.isText && !deleted(c)) for (let i = 0; i < c.text!.length; i++) { line += c.text![i]; map.push(pos + 1 + o + i) } else if (c.type.name === 'field' && c.attrs.fieldType === 'XE') { if (c.attrs.instruction === instruction) marked = true } else { line += '\ufffc'; map.push(pos + 1 + o) } })
    if (marked) return false
    for (let i = line.indexOf(text); i >= 0; i = line.indexOf(text, i + 1)) {
      const word = (c: string | undefined) => !!c && /[\p{L}\p{N}_]/u.test(c)
      if (word(line[i - 1]) && word(text[0]) || word(line[i + text.length]) && word(text[text.length - 1])) continue
      at.push(map[i + text.length - 1] + 1); break
    }
    return false
  })
  if (!at.length) return false
  if (dispatch) { const tr = state.tr; for (const pos of at.reverse()) tr.insert(pos, schema.nodes.field.create({ fieldType: 'XE', instruction, result: '' })); dispatch(tr) }
  return true
}
export const setIndexMark = (pos: number, mark: IndexMark): Command => (state, dispatch) => {
  if (state.doc.nodeAt(pos)?.attrs.fieldType !== 'XE') return false
  if (dispatch) dispatch(state.tr.setNodeAttribute(pos, 'instruction', buildIndexMark(mark)))
  return true
}

/** Lists in the document, for menus and tools. */
export function generatedLists(doc: PMNode): { id: string; kind: ListKind; pos: number; entries: ListEntry[]; options: ListOptions }[] {
  const out: ReturnType<typeof generatedLists> = []
  doc.descendants((n, pos) => { if (n.type.name === 'toc') out.push({ id: n.attrs.id, kind: n.attrs.kind, pos, entries: n.attrs.entries, options: optionsOf(n.attrs) }); return !n.isTextblock })
  return out
}
