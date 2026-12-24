/** DOM-free document tool dispatcher. Every write (including a batch) commits one transaction. */
import { closeHistory, undo, redo } from 'prosemirror-history'
import { EditorState, TextSelection, type Command, type Transaction, type Plugin } from 'prosemirror-state'
import { CellSelection, TableMap } from 'prosemirror-tables'
import type { Node as PMNode } from 'prosemirror-model'
import { schema, FORMAT_MARKS, type BlockJSON } from '../model/schema'
import { createDocument, docAttrs, documentOutline, documentStats, findBlockById, newId, paragraphText, sections, textWithTabs } from '../model/document'
import type { NumberingDef } from '../model/numbering'
import { ORIGIN } from '../model/state'
import * as commands from '../commands'
import { textStatistics } from '../proofing/readability'
import { isEnglish } from '../proofing/languages'
import { importMarkdown } from '../io/markdown'
import { isToolName, toolRegistry, isReadTool, type ToolName, type TextAnchor } from './schemas'
import { boundedResult, resolveAnchor, validateNode } from './addressing'
import { assertAttrs, contentNode, formatMark, styleId } from './definitions'
import { mutateForms, mutateMerge, readForms, readMerge, type MergeHost } from './forms'
import { protectionViolation } from '../protection/protect'
import { readDesign, readGraphics, runDesign, runGraphics, type IconLibrary } from './visual'
import { advancedSearch, isAdvancedFind, runAdvancedReplace } from './find'
import { runOutlineSection } from './outline'
import { mutateReferences, readReferences } from './references'
import { ACCESSIBILITY_RULES, applyAccessibilityFixes, checkAccessibility } from '../accessibility'
import { compareDocuments } from '../compare'

export interface ToolContext {
  /** Documents compare_document can use: 'saved' and those attached to the chat. */
  documents?: Record<string, PMNode>
  getState(): EditorState
  dispatch(tr: Transaction): void
  replaceDocument(doc: PMNode): void
  dirty?: boolean
  filePath?: string | null
  fileName?: string
  /** Icon outlines for the graphics tool; load them (see needsIcons) before calling executeTool. */
  icons?: IconLibrary
  layout?: { pageCount: number; pageOfPos(pos: number): number | null; displayPageOfPos?(pos: number): string | null }
  merge?: MergeHost
}
export type ToolResult = Record<string, unknown>
interface Guard { doc: PMNode; history: unknown; action: 'undo' | 'redo' }
const guards = new WeakMap<Plugin, Guard>()
function historySlot(state: EditorState): { plugin: Plugin; value: unknown } | null {
  for (const plugin of state.plugins) {
    const value: unknown = plugin.getState(state)
    if (value && typeof value === 'object' && 'done' in value && 'undone' in value) return { plugin, value }
  }
  return null
}
/** The editor would silently drop a change that editing restrictions forbid; a tool needs to hear why. */
function assertAllowed(ctx: ToolContext, tr: Transaction): void {
  const reason = protectionViolation(ctx.getState(), tr)
  if (reason) throw new Error(`${reason} No changes were made. Only the user can lift the restriction; do not try to work around it.`)
}
/** Synthetic past timestamp separates later typing without a second bookkeeping dispatch. */
export function commitClaude(ctx: ToolContext, tr: Transaction): void {
  if (!tr.docChanged && !tr.selectionSet && !tr.storedMarksSet) return
  const changed = tr.docChanged
  assertAllowed(ctx, tr)
  ctx.dispatch(closeHistory(tr).setTime(1).setMeta(ORIGIN, 'claude'))
  if (changed) {
    const state = ctx.getState(), slot = historySlot(state)
    if (slot) guards.set(slot.plugin, { doc: state.doc, history: slot.value, action: 'undo' })
  }
}
const must = <T>(value: T | null | undefined, message: string): T => { if (value === null || value === undefined) throw new Error(message); return value }
const paginated = <T>(items: T[], offset: number, limit: number): ToolResult => ({ items: items.slice(offset, offset + limit), total: items.length, offset, nextOffset: offset + limit < items.length ? offset + limit : null })
function blockById(doc: PMNode, id: string) { return must(findBlockById(doc, id), `Block not found: ${id}`) }
function anchorForRange(state: EditorState, from: number, to: number): TextAnchor | null {
  if (from < 0 || to > state.doc.content.size) return null
  const first = commands.paragraphAt(state, from), last = commands.paragraphAt(state, to)
  if (!first || !last) return null
  return { block: first.node.attrs.id, start: from - first.pos - 1, end: to - last.pos - 1, ...(first.pos === last.pos ? {} : { endBlock: last.node.attrs.id }) }
}
function selectionInfo(state: EditorState): ToolResult {
  const start = commands.paragraphAt(state), end = commands.paragraphAt(state, state.selection.to)
  const text = commands.selectedText(state)
  return { empty: state.selection.empty, text: text.slice(0, 2000), textLength: text.length, textTruncated: text.length > 2000, target: anchorForRange(state, state.selection.from, state.selection.to), start: start ? { block: start.node.attrs.id, start: state.selection.from - start.pos - 1 } : null, end: end ? { block: end.node.attrs.id, end: state.selection.to - end.pos - 1 } : null, formatting: commands.formattingAt(state) }
}
function blockSummary(node: PMNode, opts: { formatting: boolean; textOffset: number; textLimit: number }): ToolResult {
  const base: ToolResult = { id: node.attrs.id ?? null, type: node.type.name }
  if (node.type.name === 'paragraph') {
    const text = paragraphText(node)
    Object.assign(base, { style: node.attrs.styleId, attrs: node.attrs, text: text.slice(opts.textOffset, opts.textOffset + opts.textLimit), textOffset: opts.textOffset, textLength: text.length, nextTextOffset: opts.textOffset + opts.textLimit < text.length ? opts.textOffset + opts.textLimit : null, contentSize: node.content.size })
    const inline: ToolResult[] = []
    node.forEach((n, offset) => {
      if (n.isText) { if (opts.formatting && offset + n.nodeSize > opts.textOffset && offset < opts.textOffset + opts.textLimit) inline.push({ type: 'text', start: offset, end: offset + n.nodeSize, text: n.text!.slice(Math.max(0, opts.textOffset - offset), Math.max(0, opts.textOffset + opts.textLimit - offset)), marks: n.marks.map(m => ({ type: m.type.name, attrs: m.attrs })) }) }
      else inline.push({ type: n.type.name, start: offset, end: offset + n.nodeSize, attrs: n.type.name === 'image' ? { ...n.attrs, src: undefined, dataCharacters: String(n.attrs.src).length, ...(n.attrs.source?.kind === 'icon' ? { source: { ...n.attrs.source, node: undefined } } : {}) } : n.attrs })
    })
    if (inline.length) base.inline = inline
  } else if (node.type.name === 'table') {
    const map = TableMap.get(node), cells: ToolResult[] = []
    for (let r = 0; r < node.childCount; r++) node.child(r).forEach((c, _offset, col) => {
      if (cells.length < 200) cells.push({ row: r, col, attrs: c.attrs, blocks: Array.from({ length: c.childCount }, (_, i) => blockSummary(c.child(i), opts)) })
    })
    Object.assign(base, { attrs: node.attrs, rows: map.height, cols: map.width, cells, cellsTruncated: node.childCount * map.width > cells.length })
  } else base.attrs = node.attrs
  return base
}

/** Commands run against the current shared Transaction doc, never dispatching partial batches. */
class Operation {
  constructor(readonly tr: Transaction, readonly ctx: ToolContext) {}
  get state(): EditorState { return EditorState.create({ doc: this.tr.doc, selection: this.tr.selection, storedMarks: this.tr.storedMarks }) }
  select(target?: TextAnchor): void {
    if (!target) return
    const r = resolveAnchor(this.tr.doc, target)
    this.tr.setSelection(TextSelection.create(this.tr.doc, r.from, r.to))
  }
  run(command: Command): void {
    const state = this.state
    const ok = command(state, next => {
      const offset = this.tr.steps.length
      for (const step of next.steps) this.tr.step(step)
      const skip = next.getMeta(commands.TRACK_SKIP_STEPS) as number[] | undefined
      if (skip) this.tr.setMeta(commands.TRACK_SKIP_STEPS, [...(this.tr.getMeta(commands.TRACK_SKIP_STEPS) ?? []), ...skip.map(i => i + offset)])
      if (next.selectionSet) this.tr.setSelection(next.selection.getBookmark().resolve(this.tr.doc))
      if (next.storedMarksSet) this.tr.setStoredMarks(next.storedMarks)
      if (next.getMeta(commands.TRACK_RESOLUTION)) this.tr.setMeta(commands.TRACK_RESOLUTION, true)
    })
    if (!ok) throw new Error('Operation is not applicable at this selection. Check target ids, table coordinates or revision id.')
  }
  get doc(): PMNode { return this.tr.doc }
  insertAt(location?: { block?: string; where: 'before' | 'after' | 'start' | 'end' }): number {
    if (!location?.block) return location?.where === 'start' || location?.where === 'before' ? 1 : this.doc.content.size - 1
    const found = blockById(this.doc, location.block)
    return location.where === 'before' || location.where === 'start' ? found.pos : found.pos + found.node.nodeSize
  }
}
function read(ctx: ToolContext, name: ToolName, raw: unknown): ToolResult {
  const state = ctx.getState(), doc = state.doc
  switch (name) {
    case 'get_document_overview': {
      const attrs = docAttrs(doc), allSections = sections(doc), outline = documentOutline(doc)
      return { metadata: attrs.metadata, settings: { ...{ ...attrs.settings, bibliography: attrs.settings.bibliography ? { style: attrs.settings.bibliography.style, sources: attrs.settings.bibliography.sources.length } : undefined }, protection: attrs.settings.protection ? { mode: attrs.settings.protection.mode } : null }, stats: documentStats(doc), pages: ctx.layout?.pageCount ?? null, sections: allSections.slice(0, 50).map(s => s.attrs), sectionCount: allSections.length, sectionsTruncated: allSections.length > 50, outline: outline.slice(0, 50), outlineCount: outline.length, outlineTruncated: outline.length > 50, trackChanges: attrs.settings.trackChanges, comments: attrs.comments.length, revisions: commands.listChanges(doc).length, selection: selectionInfo(state) }
    }
    case 'get_selection': return selectionInfo(state)
    case 'references': return readReferences(doc, ctx.layout)
    case 'read_outline': {
      const a = toolRegistry.read_outline.schema.parse(raw)
      return paginated(documentOutline(doc).map(e => ({ id: e.id, text: e.text, level: e.level, style: e.styleId, page: ctx.layout?.pageOfPos(e.pos) ?? null })), a.offset, a.limit)
    }
    case 'read_blocks': {
      const a = toolRegistry.read_blocks.schema.parse(raw), all: PMNode[] = []
      if (a.ids) for (const id of a.ids) all.push(blockById(doc, id).node)
      else doc.forEach(section => section.forEach(block => all.push(block)))
      const result = paginated(all, a.offset, a.limit)
      return { ...result, items: undefined, blocks: all.slice(a.offset, a.offset + a.limit).map(n => blockSummary(n, a)) }
    }
    case 'search_text': {
      const a = toolRegistry.search_text.schema.parse(raw)
      if (isAdvancedFind(a)) return paginated(advancedSearch(doc, a.query, a, pos => ctx.layout?.pageOfPos(pos) ?? null), a.offset, a.limit)
      if (!a.query) throw new Error('Give a query, or a format to look for.')
      const matches = commands.findAll(doc, a.query, a).map(r => {
        const p = must(commands.paragraphAt(state, r.from), 'Match paragraph missing')
        return { target: { block: p.node.attrs.id, start: r.from - p.pos - 1, end: r.to - p.pos - 1 }, text: doc.textBetween(r.from, r.to), page: ctx.layout?.pageOfPos(r.from) ?? null }
      })
      return paginated(matches, a.offset, a.limit)
    }
    case 'manage_styles': { const a = toolRegistry.manage_styles.schema.parse(raw); return paginated(docAttrs(doc).styles.styles, a.offset, a.limit) }
    case 'document_design': return readDesign(doc)
    case 'graphics': return readGraphics(doc, raw, ctx.icons)
    case 'page_setup': { const a = toolRegistry.page_setup.schema.parse(raw); return { sections: sections(doc).filter(s => !a.section || s.attrs.id === a.section).map(s => s.attrs) } }
    case 'headers_footers': {
      const a = toolRegistry.headers_footers.schema.parse(raw), all = sections(doc), index = all.findIndex(s => s.attrs.id === a.section)
      if (index < 0) throw new Error(`Section not found: ${a.section}`)
      return { blocks: commands.effectiveHeaderFooter(doc, index, a.kind, a.variant), linkedToPrevious: all[index].attrs[a.kind][a.variant] === undefined }
    }
    case 'comments': { const a = toolRegistry.comments.schema.parse(raw); return paginated(commands.listComments(doc).map(c => ({ ...c, target: anchorForRange(state, c.from, c.to) })), a.offset, a.limit) }
    case 'accessibility': {
      const a = toolRegistry.accessibility.schema.parse(raw), issues = checkAccessibility(doc).filter(i => !a.rule || i.rule === a.rule)
      return paginated(issues.map(i => ({ id: i.id, rule: i.rule, severity: ACCESSIBILITY_RULES[i.rule].severity, title: ACCESSIBILITY_RULES[i.rule].title, detail: i.detail, automaticFix: i.fix ?? null, target: anchorForRange(state, i.from, i.to) })), a.offset, a.limit)
    }
    case 'compare_document': {
      const a = toolRegistry.compare_document.schema.parse(raw), other = ctx.documents?.[a.with]
      if (!other) throw new Error(a.with === 'saved' ? 'This document has no saved version to compare with.' : `No attached document named "${a.with}". Available: ${Object.keys(ctx.documents ?? {}).join(', ') || 'none'}.`)
      const { doc: result, summary } = compareDocuments(other, doc, { author: 'Comparison', formatting: a.formatting })
      const near = (pos: number) => { const $p = result.resolve(pos); for (let d = $p.depth; d > 0; d--) if ($p.node(d).type.name === 'paragraph') return paragraphText($p.node(d)).slice(0, 120); return '' }
      return { summary, ...paginated(commands.listChanges(result).map(c => ({ kind: c.kind, text: c.text.slice(0, 500), description: c.description, ...(c.story ? { where: c.story } : { paragraph: near(c.from) }) })), a.offset, a.limit) }
    }
    case 'track_changes': { const a = toolRegistry.track_changes.schema.parse(raw); const r = a.target ? resolveAnchor(doc, a.target) : {}; return paginated(commands.filterChanges(commands.listChanges(doc), { ...r, id: a.id, author: a.author }).map(c => ({ ...c, target: anchorForRange(state, c.from, c.to) })), a.offset, a.limit) }
    case 'proofing': {
      const a = toolRegistry.proofing.schema.parse(raw), r = a.target ? resolveAnchor(doc, a.target) : null, language = docAttrs(doc).settings.language
      return { language, ...textStatistics(r ? doc.cut(r.from, r.to) : doc, { includeNotes: a.includeNotes, includeTextBoxes: a.includeNotes, english: isEnglish(language) }) }
    }
    case 'inspect_document': return { found: commands.inspectDocument(doc) }
    case 'notes': { const a = toolRegistry.notes.schema.parse(raw); return paginated(commands.listNotes(doc).map(n => ({ ...n, pos: undefined, target: anchorForRange(state, n.pos, n.pos + 1), blocks: doc.nodeAt(n.pos)!.attrs.content })), a.offset, a.limit) }
    case 'table_operation': {
      const a = toolRegistry.table_operation.schema.parse(raw), table = blockById(doc, must(a.table, 'table id required')).node
      if (table.type.name !== 'table') throw new Error('Expected a table id.')
      const rows: ToolResult[] = []
      for (let i = a.offset; i < Math.min(table.childCount, a.offset + a.limit); i++) {
        const cells: ToolResult[] = []; table.child(i).forEach(c => cells.push({ attrs: c.attrs, blocks: Array.from({ length: c.childCount }, (_, j) => blockSummary(c.child(j), { formatting: true, textOffset: 0, textLimit: 2000 })) }))
        rows.push({ row: i, attrs: table.child(i).attrs, cells })
      }
      return { id: table.attrs.id, attrs: table.attrs, rows, total: table.childCount, offset: a.offset, nextOffset: a.offset + a.limit < table.childCount ? a.offset + a.limit : null }
    }
    case 'content_controls': return readForms(state)
    case 'mail_merge': return readMerge(state, ctx.merge ?? {}, toolRegistry.mail_merge.schema.parse(raw))
    default: throw new Error(`No read implementation for ${name}`)
  }
}

function mutate(op: Operation, name: ToolName, raw: unknown): ToolResult {
  switch (name) {
    case 'propose_edit': {
      const a = toolRegistry.propose_edit.schema.parse(raw), r = resolveAnchor(op.doc, a.target)
      const edits = commands.rewritePassage(op.tr, r.from, r.to, a.text)
      op.tr.setMeta(commands.TRACK_FORCE, true)
      return { id: a.target.block, edits, tracked: true }
    }
    case 'accessibility': {
      const a = toolRegistry.accessibility.schema.parse(raw)
      if (!a.ids && !a.rule) throw new Error('fix requires ids or rule from an accessibility check.')
      const issues = checkAccessibility(op.doc).filter(i => i.fix && (a.ids ? a.ids.includes(i.id) : i.rule === a.rule))
      if (!issues.length) throw new Error('No matching issue has an automatic fix. Check again for current ids.')
      return { fixed: applyAccessibilityFixes(op.tr, issues), remaining: checkAccessibility(op.doc).length }
    }
    case 'insert_paragraphs': {
      const a = toolRegistry.insert_paragraphs.schema.parse(raw)
      const nodes = a.paragraphs.map(p => contentNode(op.doc, { type: 'paragraph', ...p }))
      op.tr.insert(op.insertAt({ block: a.after, where: 'after' }), nodes)
      return { message: `Inserted ${nodes.length} paragraph(s)`, ids: nodes.map(n => n.attrs.id) }
    }
    case 'insert_content': {
      const a = toolRegistry.insert_content.schema.parse(raw)
      if (Boolean(a.content) === (a.markdown !== undefined)) throw new Error('Provide exactly one of content or markdown.')
      let nodes: PMNode[]
      if (a.markdown !== undefined) {
        const imported = importMarkdown(a.markdown), defs = docAttrs(imported).numbering, renames = new Map(defs.filter(d => d.id.startsWith('md-list-')).map(d => [d.id, newId('num')]))
        for (const def of defs) if (renames.has(def.id)) op.run(commands.setNumberingDef({ ...def, id: renames.get(def.id)! }))
        nodes = []
        const remap = (n: PMNode): PMNode => {
          if (n.isText) return n
          const children: PMNode[] = []; n.forEach(c => children.push(remap(c)))
          return n.type.create({ ...n.attrs, ...(n.attrs.numId && renames.has(n.attrs.numId) ? { numId: renames.get(n.attrs.numId) } : {}) }, children, n.marks)
        }
        imported.forEach(section => section.forEach(n => nodes.push(validateNode(remap(n)))))
      } else nodes = a.content!.map(item => contentNode(op.doc, item))
      op.tr.insert(op.insertAt(a.location), nodes)
      return { ids: nodes.map(n => n.attrs.id).filter(Boolean), inserted: nodes.length }
    }
    case 'replace_text': {
      const a = toolRegistry.replace_text.schema.parse(raw)
      if (isAdvancedFind(a) || a.replacementFormat) return runAdvancedReplace(op, a)
      if (a.all) {
        const query = must(a.find ?? a.target?.find, 'find text required for all replacements')
        let matches = commands.findAll(op.doc, query, a)
        if (a.target) { const r = resolveAnchor(op.doc, a.target); matches = matches.filter(m => m.from >= r.from && m.to <= r.to) }
        if (matches.length > 10000) throw new Error('Replacement exceeds 10000 matches; narrow the target.')
        for (const m of [...matches].reverse()) op.tr.insertText(a.replacement, m.from, m.to)
        return { replaced: matches.length }
      }
      const target = must(a.target, 'target anchor required unless all=true'), r = resolveAnchor(op.doc, target)
      op.tr.insertText(a.replacement, r.from, r.to); return { id: target.block, replaced: 1 }
    }
    case 'edit_block': {
      const a = toolRegistry.edit_block.schema.parse(raw), b = blockById(op.doc, a.block)
      if (b.node.type.name !== 'paragraph') throw new Error('edit_block requires a paragraph id.')
      op.tr.replaceWith(b.pos + 1, b.pos + b.node.nodeSize - 1, textWithTabs(a.text))
      return { id: a.block }
    }
    case 'delete_blocks': { const a = toolRegistry.delete_blocks.schema.parse(raw); op.run(commands.deleteBlocks(a.ids)); return { deleted: a.ids } }
    case 'outline_section': return runOutlineSection(op, toolRegistry.outline_section.schema.parse(raw))
    case 'move_block': { const a = toolRegistry.move_block.schema.parse(raw); op.run(commands.moveBlock(a.block, a.direction)); return { id: a.block } }
    case 'format_text': {
      const a = toolRegistry.format_text.schema.parse(raw); op.select(a.target)
      for (const m of a.marks) {
        if (![...FORMAT_MARKS, 'link'].includes(m.type)) throw new Error(`Not a formatting mark: ${m.type}`)
        op.run(m.remove ? commands.removeFormat(m.type) : commands.setFormat(m.type, formatMark(m.type, m.attrs).attrs))
      }
      return { id: a.target.block }
    }
    case 'format_paragraphs': {
      const a = toolRegistry.format_paragraphs.schema.parse(raw)
      let restartDef: string | undefined
      for (const id of a.blocks) {
        const b = blockById(op.doc, id)
        if (b.node.type.name !== 'paragraph') throw new Error(`Expected paragraph id: ${id}`)
        op.select({ block: id })
        if (a.style) op.run(commands.applyStyle(styleId(op.doc, a.style)))
        const attrs: Record<string, unknown> = { ...a.attrs, ...(a.suppressLineNumbers !== undefined ? { suppressLineNumbers: a.suppressLineNumbers } : {}) }
        if (a.list === 'none') Object.assign(attrs, { numId: null, numLevel: 0 })
        else if (a.list) Object.assign(attrs, { numId: a.list === 'ordered' ? 'decimal' : a.list, numLevel: a.level ?? 0 })
        if (a.level !== undefined) attrs.numLevel = a.level
        if (restartDef) attrs.numId = restartDef
        assertAttrs(b.node, attrs)
        if (typeof attrs.numId === 'string' && !docAttrs(op.doc).numbering.some(d => d.id === attrs.numId)) throw new Error(`Numbering definition not found: ${attrs.numId}`)
        op.run(commands.setParagraphAttrs(attrs))
        if (a.restart !== undefined && !restartDef) { op.run(commands.restartNumbering(a.restart)); restartDef = blockById(op.doc, id).node.attrs.numId }
      }
      return { ids: a.blocks }
    }
    case 'manage_styles': {
      const a = toolRegistry.manage_styles.schema.parse(raw); op.select(a.target)
      if (a.action === 'create') { const def = must(a.definition, 'definition required'); op.run(commands.createStyle(def)); return { id: def.id } }
      if (a.action === 'new_from_selection') { op.run(commands.newStyleFromSelection(must(a.name, 'name required'))); return { id: docAttrs(op.doc).styles.styles.at(-1)!.id } }
      if (a.action === 'numbering') { const def = must(a.numbering, 'numbering required') as unknown as NumberingDef; op.run(commands.setNumberingDef(def)); return { id: def.id } }
      const id = must(a.id, 'style id required')
      if (a.action === 'update') op.run(commands.updateStyle(id, must(a.patch, 'patch required')))
      else if (a.action === 'delete') op.run(commands.deleteStyle(id))
      else if (a.action === 'from_selection') op.run(commands.updateStyleFromSelection(id))
      return { id }
    }
    case 'page_setup': {
      const a = toolRegistry.page_setup.schema.parse(raw); op.select(a.target)
      if (a.action === 'section_break') { op.run(commands.insertSectionBreak(a.breakType)); return { sections: sections(op.doc).map(s => s.attrs.id) } }
      if (a.scope === 'from_here') {
        if (a.all || a.section) throw new Error('from_here uses target/cursor, not all or section.')
        op.run(commands.insertSectionBreak('continuous'))
      }
      const all = sections(op.doc), targets = a.all ? all : a.section ? all.filter(s => s.attrs.id === a.section) : all.filter(s => s.pos === commands.sectionAt(op.state)?.pos)
      if (!targets.length) throw new Error('Section not found.')
      for (const s of targets) {
        const patch = { ...a.attrs, ...(a.lineNumbers !== undefined ? { lineNumbers: a.lineNumbers } : {}), ...(a.vAlign ? { vAlign: a.vAlign } : {}) }
        if (a.preset) { const sides = { normal: [72, 72], narrow: [36, 36], moderate: [72, 54], wide: [72, 144] }[a.preset]; patch.margins = { ...s.attrs.margins, top: sides[0], bottom: sides[0], left: sides[1], right: sides[1] } }
        if (a.orientation) Object.assign(patch, { orientation: a.orientation, pageWidth: a.orientation === 'landscape' ? Math.max(s.attrs.pageWidth, s.attrs.pageHeight) : Math.min(s.attrs.pageWidth, s.attrs.pageHeight), pageHeight: a.orientation === 'landscape' ? Math.min(s.attrs.pageWidth, s.attrs.pageHeight) : Math.max(s.attrs.pageWidth, s.attrs.pageHeight) })
        if (patch.margins) patch.margins = { ...s.attrs.margins, ...patch.margins as object }
        if (patch.columns) patch.columns = { ...s.attrs.columns, ...patch.columns as object }
        assertAttrs(s.node, patch); op.tr.setNodeMarkup(s.pos, undefined, { ...s.node.attrs, ...patch })
        if (a.columns) {
          const selection = op.tr.selection
          op.tr.setSelection(TextSelection.near(op.doc.resolve(s.pos + 2)))
          op.run(commands.setColumns(a.columns))
          op.tr.setSelection(selection.getBookmark().resolve(op.doc))
        }
      }
      return { sections: targets.map(s => s.attrs.id) }
    }
    case 'headers_footers': {
      const a = toolRegistry.headers_footers.schema.parse(raw)
      if (a.action === 'set') for (const b of must(a.blocks, 'blocks required for set')) validateNode(schema.nodeFromJSON(b))
      op.run(commands.setHeaderFooter(a.section, a.kind, a.variant, a.action === 'link_previous' ? undefined : a.blocks as BlockJSON[]))
      return { id: a.section }
    }
    case 'table_operation': return tableOperation(op, raw)
    case 'comments': {
      const a = toolRegistry.comments.schema.parse(raw); op.select(a.target)
      if (a.action === 'add') { op.run(commands.addComment(must(a.text, 'text required'), a.author)); return { id: docAttrs(op.doc).comments.at(-1)!.id, block: a.target?.block } }
      const id = must(a.id, 'comment id required')
      if (a.action === 'reply') op.run(commands.replyToComment(id, must(a.text, 'text required'), a.author))
      else if (a.action === 'edit') op.run(commands.editComment(id, must(a.text, 'text required')))
      else if (a.action === 'resolve') op.run(commands.resolveComment(id, a.resolved))
      else if (a.action === 'delete') op.run(commands.deleteComment(id))
      return { id }
    }
    case 'track_changes': {
      const a = toolRegistry.track_changes.schema.parse(raw); op.select(a.target)
      if (a.action === 'enable' || a.action === 'disable') op.run(commands.setSettings({ trackChanges: a.action === 'enable' }))
      else {
        if (!a.id && !a.all && !a.target && !a.author) throw new Error('Revision decision requires id, author, all=true or target.')
        const r = a.target ? resolveAnchor(op.doc, a.target) : {}
        op.run(commands.resolveTrackedChanges(a.action === 'accept', { ...r, id: a.id, author: a.author }))
      }
      return { trackChanges: docAttrs(op.doc).settings.trackChanges, remaining: commands.listChanges(op.doc).length }
    }
    case 'inspect_document': {
      const a = toolRegistry.inspect_document.schema.parse(raw); if (!a.items) throw new Error('remove requires items, e.g. ["comments","hidden"].')
      op.run(commands.removeInspected(a.items)); return { removed: a.items, remaining: commands.inspectDocument(op.doc).filter(r => r.count).map(r => ({ item: r.item, count: r.count })) }
    }
    case 'notes': {
      const a = toolRegistry.notes.schema.parse(raw); op.select(a.target)
      if (a.action === 'insert') { const before = new Set(commands.listNotes(op.doc).map(n => n.id)); op.run(commands.insertNote(a.kind, a.text)); return { id: commands.listNotes(op.doc).find(n => !before.has(n.id))?.id, block: a.target?.block } }
      if (a.action === 'convert') { op.run(commands.convertNotes(a.kind, must(a.to, 'to kind required'))); return { converted: true } }
      const note = must(commands.listNotes(op.doc).find(n => n.id === a.id), `Note not found: ${a.id}`)
      if (a.action === 'delete') op.tr.delete(note.pos, note.pos + 1)
      else { const blocks = a.blocks ?? [schema.nodes.paragraph.create(null, textWithTabs(a.text ?? '')).toJSON()]; for (const b of blocks) validateNode(schema.nodeFromJSON(b)); op.run(commands.setNoteContent(note.pos, blocks)) }
      return { id: note.id }
    }
    case 'fields_and_toc': {
      const a = toolRegistry.fields_and_toc.schema.parse(raw); op.select(a.target)
      if (a.action === 'field') op.run(commands.insertField(must(a.fieldType, 'fieldType required'), a.options))
      else if (a.action === 'update_fields') op.run(commands.updateFields({ numPages: op.ctx.layout?.pageCount, fileName: op.ctx.filePath ?? op.ctx.fileName, pageOf: op.ctx.layout ? pos => op.ctx.layout!.pageOfPos(pos) : undefined, displayPageOfPos: op.ctx.layout?.displayPageOfPos }))
      else if (a.action === 'toc') op.run(commands.insertToc({ levels: a.levels, title: a.title }))
      else if (a.action === 'update_toc') op.run(commands.updateToc(op.ctx.layout ? pos => op.ctx.layout!.pageOfPos(pos) : undefined, op.ctx.layout?.displayPageOfPos))
      else if (a.action === 'caption') op.run(commands.insertCaption(a.label, a.text ?? '', a.position))
      else if (a.action === 'bookmark') op.run(commands.insertBookmark(must(a.name, 'bookmark name required')))
      else op.run(commands.insertCrossReference({ kind: a.referenceKind, target: must(a.name, 'reference name/id required'), reference: a.reference, hyperlink: a.hyperlink }))
      return { block: a.target?.block, updated: true }
    }
    case 'references': return mutateReferences(op, toolRegistry.references.schema.parse(raw), op.ctx.layout)
    case 'insert_object': {
      const a = toolRegistry.insert_object.schema.parse(raw); op.select(a.target)
      if (a.action !== 'insert') {
        const pos = op.tr.selection.from, node = op.doc.nodeAt(pos)
        if (!node || !node.isInline || node.isText) throw new Error('Anchor must start at an inline object (use read_blocks inline offsets).')
        if (a.action === 'delete') op.tr.delete(pos, pos + node.nodeSize)
        else { assertAttrs(node, a.options ?? {}); op.run(commands.setNodeAttrsAt(pos, a.options ?? {})) }
      } else if (a.type === 'shape') op.run(commands.insertShape(a.kind ?? 'rect', a.options))
      else if (a.type === 'chart') op.run(commands.insertChart(a.options))
      else if (a.type === 'equation') op.run(commands.insertEquation(a.latex ?? '', a.display))
      else if (a.type === 'horizontal_rule') op.run(commands.insertHorizontalRule())
      else if (a.type === 'image') { const attrs = a.options ?? {}; validateNode(schema.nodes.image.create(attrs)); op.run(commands.insertImage(attrs as { src: string })) }
      else throw new Error('Object type required.')
      return { block: a.target?.block, updated: true }
    }
    case 'content_controls': return mutateForms(op, toolRegistry.content_controls.schema.parse(raw))
    case 'mail_merge': return mutateMerge(op, toolRegistry.mail_merge.schema.parse(raw))
    case 'sort': {
      const a = toolRegistry.sort.schema.parse(raw); op.select(a.target)
      if (a.kind === 'paragraphs') op.run(commands.sortParagraphs({ by: a.by, order: a.order, caseSensitive: a.caseSensitive, ignoreHeaderRow: a.ignoreHeaderRow }))
      else {
        if (a.table) { const table = blockById(op.doc, a.table); if (table.node.type.name !== 'table') throw new Error('Expected table id.'); op.tr.setSelection(TextSelection.near(op.doc.resolve(table.pos + 3))) }
        op.run(commands.sortTable({ keys: a.keys ?? [{ column: 0, type: a.by, order: a.order }], hasHeader: a.hasHeader, caseSensitive: a.caseSensitive }))
      }
      return { sorted: true }
    }
    case 'document_design': return runDesign(op, raw)
    case 'graphics': return runGraphics(op, raw, op.ctx.icons)
    case 'change_case': { const a = toolRegistry.change_case.schema.parse(raw); op.select(a.target); op.run(commands.changeCase(a.mode)); return { id: a.target.block } }
    case 'proofing': {
      const a = toolRegistry.proofing.schema.parse(raw)
      const range = a.target ? resolveAnchor(op.doc, a.target) : undefined
      if (a.action === 'set_language') { const lang = must(a.language, 'language required'); op.run(range ? commands.setProofing({ lang }, range) : commands.setDocumentLanguage(lang)) }
      else op.run(commands.setProofing({ noProof: a.off }, must(range, 'target required')))
      return { updated: true }
    }
    case 'set_metadata': { const a = toolRegistry.set_metadata.schema.parse(raw); if (a.metadata) op.run(commands.setMetadata(a.metadata)); if (a.settings) op.run(commands.setSettings(a.settings)); return { updated: true } }
    default: throw new Error(`Not a mutating operation: ${name}`)
  }
}

function tableOperation(op: Operation, raw: unknown): ToolResult {
  const a = toolRegistry.table_operation.schema.parse(raw); op.select(a.target)
  if (a.action === 'create') { op.run(commands.insertTable(must(a.rows, 'rows required'), must(a.cols, 'cols required'))); return { id: commands.ancestorOfType(op.state, 'table')?.node.attrs.id } }
  const found = blockById(op.doc, must(a.table, 'table id required'))
  if (found.node.type.name !== 'table') throw new Error('Expected table id.')
  const map = TableMap.get(found.node), start = found.pos + 1
  const cellPos = (row: number, col: number): number => {
    if (row < 0 || row >= map.height || col < 0 || col >= map.width) throw new Error(`Table coordinate out of bounds (${map.height} rows, ${map.width} columns).`)
    return start + map.map[row * map.width + col]
  }
  const pos = cellPos(a.row, a.col), cell = op.doc.nodeAt(pos)!
  op.tr.setSelection(TextSelection.near(op.doc.resolve(pos + 1)))
  if (a.action === 'merge') op.tr.setSelection(CellSelection.create(op.doc, pos, cellPos(a.endRow ?? a.row, a.endCol ?? a.col)))
  if (a.action === 'set_cell') {
    const blocks = a.blocks?.map(b => validateNode(schema.nodeFromJSON(b))) ?? [schema.nodes.paragraph.create({ id: newId('p') }, textWithTabs(a.text ?? ''))]
    if (!blocks.length || blocks.some(n => !n.isBlock)) throw new Error('Cell must contain at least one block.')
    op.tr.replaceWith(pos + 1, pos + cell.nodeSize - 1, blocks)
  } else if (['table_attrs', 'row_attrs', 'cell_attrs'].includes(a.action)) {
    const attrs = a.attrs ?? {}, node = a.action === 'table_attrs' ? found.node : a.action === 'row_attrs' ? commands.ancestorOfType(op.state, 'table_row')!.node : cell
    assertAttrs(node, attrs)
    op.run(a.action === 'table_attrs' ? commands.setTableAttrs(attrs) : a.action === 'row_attrs' ? commands.setRowAttrs(attrs) : commands.setCellAttrs(attrs))
  } else {
    const map: Partial<Record<typeof a.action, Command>> = { add_row_before: commands.addRowBefore, add_row_after: commands.addRowAfter, add_column_before: commands.addColumnBefore, add_column_after: commands.addColumnAfter, delete_row: commands.deleteRow, delete_column: commands.deleteColumn, delete_table: commands.deleteTable, merge: commands.mergeCells, split: commands.splitCell, header_row: commands.toggleHeaderRow, distribute: commands.distributeColumns }
    op.run(must(map[a.action], `Unknown table action: ${a.action}`))
  }
  return { id: a.table, action: a.action }
}

export function executeTool(ctx: ToolContext, name: string, raw: unknown): ToolResult {
  if (!isToolName(name)) throw new Error(`Unknown Mythra Quill tool: ${name}`)
  const args = toolRegistry[name].schema.parse(raw) as Record<string, unknown>
  if (isReadTool(name, args)) return boundedResult(read(ctx, name, args))
  const state = ctx.getState()
  if (name === 'create_new_document') {
    const empty = state.doc.childCount === 1 && state.doc.firstChild?.childCount === 1 && state.doc.firstChild.firstChild?.type.name === 'paragraph' && state.doc.firstChild.firstChild.content.size === 0
    if (!empty && ctx.dirty !== false) throw new Error('Save the current document before starting a new one. Unsaved nonempty work is protected.')
    ctx.replaceDocument(createDocument()); return { created: true }
  }
  if (name === 'undo' || name === 'redo') {
    const slot = historySlot(state), guard = slot && guards.get(slot.plugin)
    if (!slot || !guard || guard.action !== name || guard.doc !== state.doc || guard.history !== slot.value) throw new Error(`Cannot ${name}: latest document/history step is not a Claude-owned step, or the user edited since.`)
    const ok = (name === 'undo' ? undo : redo)(state, tr => { assertAllowed(ctx, tr); ctx.dispatch(tr.setMeta(ORIGIN, 'claude')) })
    if (!ok) throw new Error(`Nothing to ${name}.`)
    const next = ctx.getState(), nextSlot = historySlot(next)!
    guards.set(nextSlot.plugin, { doc: next.doc, history: nextSlot.value, action: name === 'undo' ? 'redo' : 'undo' })
    return { [name]: true }
  }
  if (name === 'select_range') {
    const a = toolRegistry.select_range.schema.parse(args), r = resolveAnchor(state.doc, a.target)
    ctx.dispatch(state.tr.setSelection(TextSelection.create(state.doc, r.from, r.to)).scrollIntoView().setMeta('addToHistory', false).setMeta(ORIGIN, 'claude'))
    return { id: a.target.block, selected: true }
  }
  const op = new Operation(state.tr, ctx)
  let result: ToolResult
  if (name === 'apply_operations') {
    const a = toolRegistry.apply_operations.schema.parse(args)
    const prepared = a.operations.map(item => {
      if (!isToolName(item.tool)) throw new Error(`Unknown Mythra Quill tool: ${item.tool}`)
      const child = toolRegistry[item.tool].schema.parse(item.args) as Record<string, unknown>
      if (isReadTool(item.tool, child) || ['apply_operations', 'undo', 'redo', 'select_range', 'create_new_document'].includes(item.tool) || item.tool === 'inspect_document' || (item.tool === 'track_changes' && ['accept', 'reject'].includes(String(child.action)))) throw new Error(`Tool ${item.tool} is not allowed in apply_operations.`)
      return { tool: item.tool, args: child }
    })
    result = { results: prepared.map(item => mutate(op, item.tool, item.args)), operations: prepared.length }
  } else result = mutate(op, name, args)
  op.doc.check()
  // Addressed edits should not unexpectedly move the user's caret. Map the original selection.
  if (!op.tr.selectionSet) op.tr.setSelection(state.selection.map(op.doc, op.tr.mapping))
  if (name === 'fields_and_toc' && ['update_fields', 'update_toc'].includes(String(args.action)) || name === 'references' && args.action === 'update_all') op.tr.setMeta('addToHistory', false).setMeta(commands.TRACK_RESOLUTION, true)
  commitClaude(ctx, op.tr)
  return boundedResult(result)
}
export { toolRegistry, toolNames, isReadTool } from './schemas'
export { needsIcons, type IconLibrary } from './visual'


