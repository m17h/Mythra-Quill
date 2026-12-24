/** Sources, citations and bibliographies. Changing a source or the style reformats everything in one step. */
import type { Command, EditorState, Transaction } from 'prosemirror-state'
import type { Mark, Node as PMNode } from 'prosemirror-model'
import { schema, type BibSource, type BlockJSON } from '../model/schema'
import { docAttrs, newId } from '../model/document'
import { buildCitation, parseCitation, type CitationCode, type CitationItem } from '../refs/citation'
import { createBibliography, headingFor, isNoteStyle, resultToRuns, runsToResult, type Bibliography } from '../refs/engine'
import { bibliographyOf, isForeignStyle, isKnownStyle, normalizeSource, uniqueTag } from '../refs/sources'
import { withListStyles } from '../refs/listStyles'
import type { ListEntry } from '../refs/indexEntries'
import { insertBlock } from './insert'

export { buildCitation, parseCitation, type CitationCode, type CitationItem } from '../refs/citation'
export { resultToRuns } from '../refs/engine'
export * from '../refs/sources'

interface JsonNode { type: string; attrs?: Record<string, unknown>; content?: JsonNode[]; marks?: unknown[]; text?: string }
const isCitation = (n: { type: unknown; attrs?: Record<string, unknown> }) => n.attrs?.fieldType === 'CITATION'
const isDeleted = (n: PMNode) => n.marks.some(m => m.type.name === 'deletion')

export interface CitationRef { pos: number; /** In the body, or inside a footnote/endnote whose mark is at `pos`. */ inNote: boolean; code: CitationCode; result: string }
/** Every citation in reading order; those in notes count at the note's reference mark. */
export function collectCitations(doc: PMNode): CitationRef[] {
  const out: CitationRef[] = []
  const add = (attrs: Record<string, unknown>, pos: number, inNote: boolean) => { const code = parseCitation(String(attrs.instruction ?? '')); if (code) out.push({ pos, inNote, code, result: String(attrs.result ?? '') }) }
  const walk = (nodes: JsonNode[] | undefined, pos: number) => { for (const n of nodes ?? []) { if (n.type === 'field' && isCitation(n)) add(n.attrs!, pos, true); walk(n.content, pos) } }
  doc.descendants((n, pos) => {
    if (n.type.name === 'table_row' && n.attrs.revision?.type === 'delete') return false
    if (isDeleted(n)) return false
    if (n.type.name === 'field' && isCitation(n)) add(n.attrs, pos, false)
    else if (n.type.name === 'footnote') walk(n.attrs.content as unknown as JsonNode[], pos)
    return !n.isLeaf
  })
  return out
}
export const citedTags = (doc: PMNode): string[] => collectCitations(doc).flatMap(c => c.code.items.map(i => i.tag))
const formatter = (doc: PMNode): Bibliography => { const { style, sources } = bibliographyOf(docAttrs(doc).settings); return createBibliography(style, sources, citedTags(doc)) }

export function bibliographyEntries(doc: PMNode): ListEntry[] {
  const { style } = bibliographyOf(docAttrs(doc).settings)
  if (isForeignStyle(style)) return []
  return formatter(doc).entries().map(e => ({ text: e.text, level: 1, target: null, page: null, ...(e.runs.some(r => r.italic || r.link) ? { runs: e.runs } : {}) }))
}
/** Text a citation would show if inserted now (dialog preview, tools). */
export function previewCitation(doc: PMNode, code: CitationCode): { result: string; format: string | null } | null {
  const { style, sources } = bibliographyOf(docAttrs(doc).settings)
  const runs = createBibliography(isForeignStyle(style) ? 'apa' : style, sources, [...citedTags(doc), ...code.items.map(i => i.tag)]).cite(code)
  return runs && runsToResult(runs)
}

/** Reformat all citations (body and notes) and bibliographies for the document in `tr`. */
export function refreshCitations(tr: Transaction): Transaction {
  const doc = tr.doc, { style, sources } = bibliographyOf(docAttrs(doc).settings)
  if (!isForeignStyle(style)) {
    const bib = formatter(doc)
    const next = (attrs: Record<string, unknown>): { result: string; format: string | null } | null => {
      const code = parseCitation(String(attrs.instruction ?? '')), runs = code && bib.cite(code)
      if (!runs) return null
      const r = runsToResult(runs)
      return r.result === attrs.result && r.format === (attrs.format ?? null) ? null : r
    }
    const walk = (nodes: JsonNode[]): JsonNode[] => { let changed = false; const out = nodes.map(n => { if (n.type === 'field' && isCitation(n)) { const r = next(n.attrs!); if (r) { changed = true; return { ...n, attrs: { ...n.attrs, ...r } } } return n } if (!n.content) return n; const content = walk(n.content); if (content !== n.content) { changed = true; return { ...n, content } } return n }); return changed ? out : nodes }
    doc.descendants((n, pos) => {
      if (n.type.name === 'table_row' && n.attrs.revision?.type === 'delete') return false
      if (isDeleted(n)) return false
      if (n.type.name === 'field' && isCitation(n)) { const r = next(n.attrs); if (r) { tr.setNodeAttribute(pos, 'result', r.result); tr.setNodeAttribute(pos, 'format', r.format) } }
      else if (n.type.name === 'footnote') { const content = walk(n.attrs.content as unknown as JsonNode[]); if (content !== n.attrs.content as unknown) tr.setNodeAttribute(pos, 'content', content) }
      return !n.isLeaf
    })
  }
  if (!isForeignStyle(style) || sources.length) {
    const entries = isForeignStyle(style) ? null : bibliographyEntries(tr.doc)
    if (entries) tr.doc.descendants((n, pos) => { if (n.type.name === 'toc' && n.attrs.kind === 'bibliography' && JSON.stringify(n.attrs.entries) !== JSON.stringify(entries)) tr.setNodeAttribute(pos, 'entries', entries); return !n.isTextblock })
  }
  return tr
}
/** Refresh outside undo history (Update Fields, printing). */
export const updateCitations = (): Command => (state, dispatch) => {
  if (dispatch) { const tr = refreshCitations(state.tr.setMeta('addToHistory', false).setMeta('quill:origin', 'system')); if (tr.docChanged) dispatch(tr) }
  return true
}

const setBibliography = (tr: Transaction, patch: Partial<{ style: string; sources: BibSource[] }>): Transaction => {
  const settings = docAttrs(tr.doc).settings
  return tr.setDocAttribute('settings', { ...settings, bibliography: { ...bibliographyOf(settings), ...patch } })
}
/** Add a source, or replace the one tagged `replaceTag` (citations follow a changed tag). */
export const saveSource = (input: Partial<BibSource>, replaceTag?: string): Command => (state, dispatch) => {
  const { sources } = bibliographyOf(docAttrs(state.doc).settings), old = replaceTag ? sources.find(s => s.tag.toLowerCase() === replaceTag.toLowerCase()) : undefined
  if (replaceTag && !old) throw new Error(`Source not found: ${replaceTag}`)
  const others = sources.filter(s => s !== old), source = normalizeSource(input, others.map(s => s.tag))
  if (others.some(s => s.tag.toLowerCase() === source.tag.toLowerCase())) throw new Error(`The tag "${source.tag}" is already used by another source.`)
  if (dispatch) {
    const tr = setBibliography(state.tr, { sources: old ? sources.map(s => s === old ? source : s) : [...sources, source] })
    if (old && old.tag !== source.tag) renameTag(tr, old.tag, source.tag)
    dispatch(refreshCitations(tr))
  }
  return true
}
/** Add several sources (import, copy from the master list); clashing tags are numbered unless `replace`. */
export const addSources = (list: readonly Partial<BibSource>[], replace = false): Command => (state, dispatch) => {
  if (!list.length) return false
  const sources = [...bibliographyOf(docAttrs(state.doc).settings).sources]
  for (const input of list) {
    const s = normalizeSource(input, sources.map(x => x.tag)), at = sources.findIndex(x => x.tag.toLowerCase() === s.tag.toLowerCase())
    if (at < 0) sources.push(s); else if (replace) sources[at] = { ...s, tag: sources[at].tag }; else sources.push({ ...s, tag: uniqueTag(s.tag, sources.map(x => x.tag)) })
  }
  if (dispatch) dispatch(refreshCitations(setBibliography(state.tr, { sources })))
  return true
}
/** Cited sources cannot be deleted, as in Word. */
export const deleteSources = (tags: readonly string[]): Command => (state, dispatch) => {
  const wanted = new Set(tags.map(t => t.toLowerCase())), { sources } = bibliographyOf(docAttrs(state.doc).settings), cited = new Set(citedTags(state.doc).map(t => t.toLowerCase()))
  const gone = sources.filter(s => wanted.has(s.tag.toLowerCase()))
  if (!gone.length) return false
  const used = gone.find(s => cited.has(s.tag.toLowerCase()))
  if (used) throw new Error(`"${used.tag}" is cited in the document. Remove its citations first.`)
  if (dispatch) dispatch(refreshCitations(setBibliography(state.tr, { sources: sources.filter(s => !gone.includes(s)) })))
  return true
}
function renameTag(tr: Transaction, from: string, to: string): void {
  const rename = (instruction: unknown): string | null => { const code = parseCitation(String(instruction ?? '')); if (!code?.items.some(i => i.tag.toLowerCase() === from.toLowerCase())) return null; return buildCitation({ ...code, items: code.items.map(i => i.tag.toLowerCase() === from.toLowerCase() ? { ...i, tag: to } : i) }) }
  const walk = (nodes: JsonNode[]): JsonNode[] => nodes.map(n => { const r = n.type === 'field' && isCitation(n) ? rename(n.attrs!.instruction) : null; return r ? { ...n, attrs: { ...n.attrs, instruction: r } } : n.content ? { ...n, content: walk(n.content) } : n })
  tr.doc.descendants((n, pos) => {
    if (n.type.name === 'field' && isCitation(n)) { const r = rename(n.attrs.instruction); if (r) tr.setNodeAttribute(pos, 'instruction', r) }
    else if (n.type.name === 'footnote' && JSON.stringify(n.attrs.content).includes('CITATION')) tr.setNodeAttribute(pos, 'content', walk(n.attrs.content as unknown as JsonNode[]))
  })
}

const citationField = (code: CitationCode, shown: { result: string; format: string | null } | null, marks: readonly Mark[] = []): PMNode => schema.nodes.field.create({ fieldType: 'CITATION', instruction: buildCitation(code), result: shown?.result ?? `(${code.items.map(i => i.tag).join('; ')})`, format: shown?.format ?? null }, null, marks)
const noteFor = (field: PMNode): PMNode => schema.nodes.footnote.create({ id: newId('note'), kind: 'footnote', content: [schema.nodes.paragraph.create({ styleId: 'FootnoteText' }, [field.type.create(field.attrs), schema.text('.')]).toJSON() as BlockJSON] })
/** The document being edited is itself a note (nested editor) when it has no settings of its own to change. */
export interface InsertCitationOptions { /** Keep the citation inline even in a notes style (already inside a footnote). */ inline?: boolean; /** Main document, when `state` is a nested note editor. */ mainDoc?: PMNode; /** Sources to add to the document first. */ sources?: Partial<BibSource>[] }

export const insertCitation = (code: CitationCode, opts: InsertCitationOptions = {}): Command => (state, dispatch) => {
  if (!code.items.length || !state.selection.$from.parent.inlineContent) return false
  if (dispatch) {
    const tr = state.tr
    if (opts.sources?.length) { const { sources } = bibliographyOf(docAttrs(tr.doc).settings), have = new Set(sources.map(s => s.tag.toLowerCase())); setBibliography(tr, { sources: [...sources, ...opts.sources.map(s => normalizeSource(s, have)).filter(s => !have.has(s.tag.toLowerCase()))] }) }
    const known = new Set(bibliographyOf(docAttrs(opts.mainDoc ?? tr.doc).settings).sources.map(s => s.tag.toLowerCase())), missing = code.items.find(i => !known.has(i.tag.toLowerCase()))
    if (missing) throw new Error(`Source not found: ${missing.tag}`)
    const marks = (state.storedMarks ?? state.selection.$from.marks()).filter(m => m.type.name !== 'link')
    const field = citationField(code, previewCitation(opts.mainDoc ?? tr.doc, code), marks)
    const asNote = !opts.inline && isNoteStyle(bibliographyOf(docAttrs(opts.mainDoc ?? tr.doc).settings).style)
    if (asNote) tr.replaceSelectionWith(noteFor(field), true)
    else {
      // A space before the citation when it follows a word, as Word adds.
      tr.deleteSelection()
      const before = tr.selection.$from.nodeBefore
      if (before && (before.isText ? /[^\s([{“‘"'—–-]$/.test(before.text!) : before.type.name === 'field')) tr.insert(tr.selection.from, schema.text(' ', marks))
      tr.replaceSelectionWith(field, false)
    }
    dispatch((opts.mainDoc ? tr : refreshCitations(tr)).scrollIntoView())
  }
  return true
}
/** Placeholder: a tag to fill in later through Edit Source. */
export const insertCitationPlaceholder = (name: string, opts: InsertCitationOptions = {}): Command => (state, dispatch) => {
  const base = opts.mainDoc ?? state.doc, { sources } = bibliographyOf(docAttrs(base).settings), stem = name.replace(/[\s"\\]/g, '') || 'Placeholder1'
  const existing = sources.find(s => s.tag.toLowerCase() === stem.toLowerCase())
  return insertCitation({ items: [{ tag: existing?.tag ?? stem }] }, { ...opts, sources: existing ? undefined : [{ tag: stem, type: 'Misc', authors: [], title: '', fields: {} }] })(state, dispatch)
}
export const nextPlaceholder = (doc: PMNode): string => { const tags = new Set(bibliographyOf(docAttrs(doc).settings).sources.map(s => s.tag.toLowerCase())); for (let i = 1; ; i++) if (!tags.has(`placeholder${i}`)) return `Placeholder${i}` }
/** Change the citation at `pos`. An empty code removes it. */
export const setCitation = (pos: number, code: CitationCode): Command => (state, dispatch) => {
  const node = state.doc.nodeAt(pos)
  if (!node || !isCitation(node)) return false
  if (dispatch) dispatch(refreshCitations(code.items.length ? state.tr.setNodeAttribute(pos, 'instruction', buildCitation(code)) : state.tr.delete(pos, pos + node.nodeSize)))
  return true
}
/** Replace a citation with ordinary text (Convert citation to static text). */
export const citationToText = (pos: number): Command => (state, dispatch) => {
  const node = state.doc.nodeAt(pos)
  if (!node || !isCitation(node) || !node.attrs.result) return false
  if (dispatch) dispatch(state.tr.replaceWith(pos, pos + node.nodeSize, resultToRuns(node.attrs.result, node.attrs.format).filter(r => r.text).map(r => schema.text(r.text, r.italic ? schema.marks.italic.create().addToSet(node.marks) : node.marks))))
  return true
}

/** Switch the citation style. Moving to or from a notes style turns inline citations into footnotes and back. */
export const setCitationStyle = (style: string): Command => (state, dispatch) => {
  if (!isKnownStyle(style)) throw new Error(`Unknown citation style: ${style}`)
  if (dispatch) {
    const tr = setBibliography(state.tr, { style })
    if (isNoteStyle(style)) citationsToNotes(tr); else notesToCitations(tr)
    retitleBibliographies(tr, bibliographyOf(docAttrs(state.doc).settings).style, style)
    dispatch(refreshCitations(tr))
  }
  return true
}
function citationsToNotes(tr: Transaction): void {
  const at: number[] = []
  tr.doc.descendants((n, pos) => { if (n.type.name === 'field' && isCitation(n) && !isDeleted(n)) at.push(pos); return !n.isLeaf })
  for (const pos of at.reverse()) {
    const node = tr.doc.nodeAt(pos)!, $pos = tr.doc.resolve(pos), before = $pos.nodeBefore, after = $pos.parent.maybeChild($pos.index() + 1)
    // "text (Smith 2020)." becomes "text.¹": drop the space and set the mark after the punctuation.
    const space = before?.isText && /\s$/.test(before.text!) ? 1 : 0, punct = after?.isText ? /^[.,;:?!]+[”’"]?/.exec(after.text!)?.[0] ?? '' : ''
    const from = pos - space, to = pos + node.nodeSize + punct.length
    tr.replaceWith(from, to, [...(punct ? [schema.text(punct, after!.marks)] : []), noteFor(node)])
  }
}
function soleCitation(content: unknown): JsonNode | null {
  const blocks = content as JsonNode[]
  if (blocks?.length !== 1 || blocks[0].type !== 'paragraph') return null
  const inline = (blocks[0].content ?? []).filter(n => !(n.type === 'text' && !n.text?.trim()))
  return inline.length && inline[0].type === 'field' && isCitation(inline[0]) && (inline.length === 1 || inline.length === 2 && inline[1].type === 'text' && /^\s*\.\s*$/.test(inline[1].text!)) ? inline[0] : null
}
function notesToCitations(tr: Transaction): void {
  const at: { pos: number; field: JsonNode }[] = []
  tr.doc.descendants((n, pos) => { if (n.type.name === 'footnote' && !isDeleted(n)) { const field = soleCitation(n.attrs.content); if (field) at.push({ pos, field }) } return !n.isLeaf })
  for (const { pos, field } of at.reverse()) {
    const node = tr.doc.nodeAt(pos)!, before = tr.doc.resolve(pos).nodeBefore, punct = before?.isText ? /[.,;:]+$/.exec(before.text!)?.[0] ?? '' : '', from = pos - punct.length
    const lead = from > tr.doc.resolve(pos).start() && !(before?.isText && /\s$/.test(before.text!.slice(0, before.text!.length - punct.length))) ? [schema.text(' ')] : []
    tr.replaceWith(from, pos + node.nodeSize, [...lead, schema.nodes.field.create(field.attrs), ...(punct ? [schema.text(punct, before!.marks)] : [])])
  }
}
/** A heading Quill put above the list follows the style (References -> Works Cited). */
function retitleBibliographies(tr: Transaction, from: string, to: string): void {
  if (headingFor(from) === headingFor(to)) return
  const at: number[] = []
  tr.doc.descendants((n, pos) => { if (n.type.name === 'toc' && n.attrs.kind === 'bibliography') { const $p = tr.doc.resolve(pos), h = $p.nodeBefore; if (h?.type.name === 'paragraph' && h.textContent === headingFor(from) && h.childCount === 1) at.push(pos - h.nodeSize) } return !n.isTextblock })
  for (const pos of at.reverse()) { const h = tr.doc.nodeAt(pos)!; tr.replaceWith(pos + 1, pos + 1 + h.content.size, schema.text(headingFor(to), h.firstChild!.marks)) }
}

/** Insert a bibliography, with a heading paragraph unless `heading` is null. */
export const insertBibliography = (heading?: string | null): Command => (state, dispatch) => {
  const { style } = bibliographyOf(docAttrs(state.doc).settings), title = heading === undefined ? headingFor(style) : heading
  const list = schema.nodes.toc.create({ id: newId('toc'), kind: 'bibliography', levels: 1, title: '', showPageNumbers: false, entries: bibliographyEntries(state.doc) })
  const nodes = title ? [schema.nodes.paragraph.create({ id: newId('p'), styleId: 'Heading1' }, schema.text(title)), list] : [list]
  return insertBlock(nodes)(state, dispatch && (tr => {
    const sheet = docAttrs(tr.doc).styles, next = withListStyles(sheet, ['Bibliography'])
    if (next !== sheet) tr.setDocAttribute('styles', next)
    if (!docAttrs(tr.doc).settings.bibliography) setBibliography(tr, {})
    dispatch(refreshCitations(tr))
  }))
}

/** Citation at or next to the selection. */
export function citationAt(state: EditorState, pos?: number): { pos: number; node: PMNode; code: CitationCode } | null {
  const $p = pos === undefined ? state.selection.$from : state.doc.resolve(pos), at = $p.pos
  for (const p of [at, at - ($p.nodeBefore?.nodeSize ?? 0)]) { const node = p >= 0 ? state.doc.nodeAt(p) : null; if (node?.type.name === 'field' && isCitation(node)) { const code = parseCitation(node.attrs.instruction); if (code) return { pos: p, node, code } } }
  return null
}
