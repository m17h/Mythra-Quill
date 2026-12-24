/** The `references` Claude tool: sources, citations, bibliography, figures, index, contents and table formulas. */
import { z } from 'zod'
import { TextSelection, type EditorState, type Transaction } from 'prosemirror-state'
import type { Node as PMNode } from 'prosemirror-model'
import * as commands from '../commands'
import { docAttrs } from '../model/document'
import type { BibSource } from '../model/schema'
import { sourcesFromBibtex } from '../refs/bibtex'
import { looksLikeRis, sourcesFromRis } from '../refs/ris'

const short = z.string().max(2000), name = z.string().min(1).max(200)
const person = z.object({ last: name, first: z.string().max(200).optional(), middle: z.string().max(200).optional() }).strict()
const source = z.object({
  tag: z.string().regex(/^[^\s"\\]{1,100}$/).optional(), type: z.enum(commands.SOURCE_TYPES.map(t => t.type) as [string, ...string[]]).default('Misc'),
  authors: z.array(person).max(200).default([]), corporateAuthor: short.optional(), title: short.default(''), year: z.string().max(50).optional(),
  fields: z.record(name, short).default({})
}).strict()
const citationItem = z.object({ tag: name, pages: z.string().max(200).optional(), volume: z.string().max(200).optional(), prefix: short.optional(), suffix: short.optional(), suppressAuthor: z.boolean().optional(), suppressYear: z.boolean().optional(), suppressTitle: z.boolean().optional() }).strict()

export const referencesSchema = (anchor: z.ZodType<{ block: string }>) => z.object({
  action: z.enum(['list', 'add_sources', 'update_source', 'delete_sources', 'import_sources', 'set_style', 'cite', 'edit_citation', 'bibliography', 'table_of_figures', 'mark_index_entry', 'index', 'contents', 'formula', 'update_all']),
  target: anchor.optional(),
  sources: z.array(source).min(1).max(200).optional(), tags: z.array(name).min(1).max(200).optional(), data: z.string().max(500000).optional(),
  style: z.enum(commands.BIB_STYLES.map(s => s.id) as [string, ...string[]]).optional(),
  citations: z.array(citationItem).max(20).optional(), citation: z.number().int().min(0).optional(),
  heading: z.string().max(200).nullable().optional(),
  label: name.optional(), captionOnly: z.boolean().optional(),
  entry: z.array(name).min(1).max(7).optional(), crossReference: short.optional(), bookmark: name.optional(), bold: z.boolean().optional(), italic: z.boolean().optional(), markAll: z.string().min(1).max(1000).optional(),
  columns: z.number().int().min(1).max(4).optional(), runIn: z.boolean().optional(), rightAlign: z.boolean().optional(), letterHeadings: z.boolean().optional(),
  levels: z.number().int().min(1).max(9).optional(), fromLevel: z.number().int().min(1).max(9).optional(), styleLevels: z.record(name, z.number().int().min(1).max(9)).optional(), look: z.enum(commands.TOC_LOOKS.map(l => l.id) as [string, ...string[]]).optional(),
  leader: z.enum(['none', 'dot', 'hyphen', 'underscore']).optional(), showPageNumbers: z.boolean().optional(),
  expression: z.string().min(1).max(2000).optional(), numberFormat: z.string().max(200).optional()
}).strict()
export type ReferencesArgs = z.infer<ReturnType<typeof referencesSchema>>

export const REFERENCES_DESCRIPTION = 'Native bibliography, citations and generated lists, as Word\'s References tab. list: sources, style, citations (with index), generated lists, index entries and caption labels. add_sources/update_source (tags[0] names the old one)/delete_sources/import_sources (data = BibTeX or RIS). set_style: apa, mla, chicago, chicago-notes, ieee, harvard; reformats everything. cite: citations of source tags, put at the end of target; chicago-notes makes a footnote. edit_citation: citation index + new citations (empty removes). bibliography, table_of_figures (label), index, contents: inserted after the target paragraph. mark_index_entry: entry path at target, or markAll text. formula: Word table formula in the target cell paragraph, e.g. SUM(ABOVE), A1*B2, with numberFormat such as "#,##0.00". update_all refreshes every list, citation and formula.'

type Pages = { pageOfPos(pos: number): number | null; displayPageOfPos?(pos: number): string | null } | undefined
const pageContext = (l: Pages) => l ? { pageOfPos: (p: number) => l.pageOfPos(p), ...(l.displayPageOfPos ? { displayPageOfPos: l.displayPageOfPos } : {}) } : {}
const must = <T>(v: T | null | undefined, message: string): T => { if (v === null || v === undefined) throw new Error(message); return v }

export function readReferences(doc: PMNode, layout: Pages): Record<string, unknown> {
  const { style, sources } = commands.bibliographyOf(docAttrs(doc).settings)
  return {
    style, sources, citations: commands.collectCitations(doc).map((c, index) => ({ index, block: blockOf(doc, c.pos), inNote: c.inNote, text: c.result, items: c.code.items })),
    lists: commands.generatedLists(doc).map(l => ({ id: l.id, kind: l.kind, options: l.options, entryCount: l.entries.length, entries: l.entries.slice(0, 50).map(e => ({ text: e.text, level: e.level, page: e.page ?? undefined })) })),
    indexEntries: commands.indexMarks(doc, pageContext(layout)).slice(0, 200).map(m => ({ block: blockOf(doc, m.pos), ...m.mark })), captionLabels: commands.captionLabels(doc)
  }
}
function blockOf(doc: PMNode, pos: number): string | null { const $p = doc.resolve(pos); for (let d = $p.depth; d > 0; d--) if ($p.node(d).type.name === 'paragraph') return $p.node(d).attrs.id; return null }

interface Op { readonly tr: Transaction; readonly doc: PMNode; readonly state: EditorState; run(c: import('prosemirror-state').Command): void; select(target?: { block: string }): void }
export function mutateReferences(op: Op, a: ReferencesArgs, layout: Pages): Record<string, unknown> {
  const ctx = pageContext(layout)
  /** Put the cursor after the target so inserting never replaces its text. */
  const after = () => { op.select(a.target); const { to } = op.tr.selection; op.tr.setSelection(TextSelection.create(op.doc, to)) }
  const tagsBefore = commands.bibliographyOf(docAttrs(op.doc).settings).sources.map(s => s.tag)
  const newTags = () => commands.bibliographyOf(docAttrs(op.doc).settings).sources.map(s => s.tag).filter(t => !tagsBefore.includes(t))
  const list = (kind: string, run: () => void) => { const before = new Set(commands.generatedLists(op.doc).map(l => l.id)); after(); run(); const made = commands.generatedLists(op.doc).find(l => l.kind === kind && !before.has(l.id)); return { id: made?.id, entries: made?.entries.length ?? 0 } }
  switch (a.action) {
    case 'add_sources': op.run(commands.addSources(must(a.sources, 'sources required') as BibSource[])); return { tags: newTags() }
    case 'import_sources': {
      const data = must(a.data, 'data required: the text of a BibTeX or RIS file'), found = looksLikeRis(data) ? sourcesFromRis(data) : sourcesFromBibtex(data)
      if (!found.length) throw new Error('No BibTeX or RIS entries were found in data.')
      op.run(commands.addSources(found)); return { tags: newTags() }
    }
    case 'update_source': { const s = must(a.sources?.[0], 'sources[0] required'), tag = must(a.tags?.[0] ?? s.tag, 'tags[0] must name the source to change'); op.run(commands.saveSource({ ...s, tag: s.tag ?? tag } as BibSource, tag)); return { tag: s.tag ?? tag } }
    case 'delete_sources': op.run(commands.deleteSources(must(a.tags, 'tags required'))); return { deleted: a.tags }
    case 'set_style': op.run(commands.setCitationStyle(must(a.style, 'style required'))); return { style: a.style }
    case 'cite': { const items = must(a.citations?.length ? a.citations : null, 'citations required'); after(); op.run(commands.insertCitation({ items })); return { text: commands.previewCitation(op.doc, { items })?.result } }
    case 'edit_citation': {
      const at = must(commands.collectCitations(op.doc)[must(a.citation, 'citation index required')], `Citation not found: ${a.citation}. Use action list.`)
      if (at.inNote) throw new Error('That citation is inside a footnote or endnote. Change the note with the notes tool.')
      op.run(commands.setCitation(at.pos, { ...at.code, items: must(a.citations, 'citations required') })); return { updated: true }
    }
    case 'bibliography': return list('bibliography', () => op.run(commands.insertBibliography(a.heading)))
    case 'table_of_figures': return list('figures', () => op.run(commands.insertTableOfFigures({ label: a.label, captionOnly: a.captionOnly, leader: a.leader, showPageNumbers: a.showPageNumbers }, ctx)))
    case 'contents': return list('toc', () => op.run(commands.insertContents({ levels: a.levels, title: a.heading === null ? '' : a.heading, leader: a.leader, showPageNumbers: a.showPageNumbers, options: a.fromLevel || a.styleLevels || a.look ? { ...(a.fromLevel ? { from: a.fromLevel } : {}), ...(a.styleLevels ? { styleLevels: a.styleLevels } : {}), ...(a.look ? { look: a.look } : {}) } : null }, ctx)))
    case 'index': return list('index', () => op.run(commands.insertIndex({ columns: a.columns ?? 2, ...(a.runIn ? { runIn: true } : {}), ...(a.rightAlign ? { rightAlign: true } : {}), ...(a.letterHeadings ? { headings: true } : {}), leader: a.leader }, ctx)))
    case 'mark_index_entry': {
      const mark = { path: must(a.entry, 'entry required: [main, subentry, …]'), ...(a.crossReference ? { crossReference: a.crossReference } : {}), ...(a.bookmark ? { bookmark: a.bookmark } : {}), ...(a.bold ? { bold: true } : {}), ...(a.italic ? { italic: true } : {}) }
      const before = commands.indexMarks(op.doc).length
      if (a.markAll) op.run(commands.markAllIndexEntries(a.markAll, mark)); else { must(a.target, 'target or markAll required'); op.select(a.target); op.run(commands.markIndexEntry(mark)) }
      return { marked: commands.indexMarks(op.doc).length - before }
    }
    case 'formula': {
      must(a.target, 'target required: a paragraph id in the table cell'); after()
      if (!commands.isInTable(op.state)) throw new Error('A formula needs a target paragraph inside a table cell.')
      const expression = must(a.expression, 'expression required'), cell = commands.cellReference(op.state)
      op.run(commands.insertFormula(expression, a.numberFormat ?? null))
      return { cell, result: commands.formulaAt(op.state)?.node.attrs.result }
    }
    case 'update_all': op.run(commands.updateFields(ctx)); return { updated: true }
    default: throw new Error(`Unsupported references action: ${a.action}`)
  }
}
