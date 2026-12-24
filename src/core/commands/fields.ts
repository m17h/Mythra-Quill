import type { Command } from 'prosemirror-state'
import type { Node as PMNode } from 'prosemirror-model'
import { schema, type BlockJSON } from '../model/schema'
import { docAttrs, paragraphText, sections } from '../model/document'
import type { HeaderFooterVariant } from './headerFooter'
import { insertText } from './insert'
import { computeListLabels, formatNumber } from '../model/numbering'
import { assertObjectAttrs } from './objects'
import { formatDate } from '../model/dates'
import { controlText } from '../model/controls'
export { formatDate }
import { refreshCitations } from './citations'
import { refreshLists } from './generatedLists'
import { refreshFormulas } from './tableFormulas'

export interface FieldContext {
  page?: number; numPages?: number; sectionPages?: number; fileName?: string; now?: Date; doc?: PMNode; sequence?: number
  reference?: (name: string) => string | undefined
  pageOf?: (pos: number) => number | null
  pageOfPos?: (pos: number) => number | null
  displayPageOfPos?: (pos: number) => string | null
  sectionPagesOfPos?: (pos: number) => number | null
  pos?: number
  /** Internal cycle guard for nested REF fields. */
  referenceStack?: readonly string[]
}
export interface FieldCode { type: string; argument: string; switches: Record<string, string> }
/** Parse Word instructions without losing quoted identifiers or switch case (ROMAN vs roman). */
export function parseFieldCode(instruction: string): FieldCode {
  const tokens = instruction.match(/"[^"]*"|\\[@*a-zA-Z]+|[^\s]+/g) ?? []
  const type = (tokens.shift() ?? '').toUpperCase(), switches: Record<string, string> = {}
  let argument = ''
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    if (token.startsWith('\\')) {
      const key = token.slice(1).toLowerCase()
      switches[key] = ['@', '*', 'r'].includes(key) && tokens[i + 1] && !tokens[i + 1].startsWith('\\') ? tokens[++i].replace(/^"|"$/g, '') : ''
    } else if (!argument) argument = token.replace(/^"|"$/g, '')
  }
  return { type, argument, switches }
}
/** SEQ identifiers are case-insensitive; switches do not create separate counters. */
export function nextSequence(code: FieldCode, counters: Map<string, number>): number {
  const name = code.argument.toLowerCase() || 'seq'
  const reset = code.switches.r !== undefined ? Number(code.switches.r) : undefined
  const value = reset !== undefined && Number.isFinite(reset) ? Math.trunc(reset) : (counters.get(name) ?? 0) + ('c' in code.switches ? 0 : 1)
  counters.set(name, value)
  return value
}
function fieldStats(doc: PMNode): { words: number; characters: number } {
  let words = 0, characters = 0
  doc.descendants(n => {
    if (n.type.name === 'table_row' && n.attrs.revision?.type === 'delete') return false
    if (n.type.name !== 'paragraph') return true
    const text = paragraphText(n)
    words += (text.match(/[^\s\u2014\u2013]+/g) ?? []).length; characters += text.length
    return false
  })
  return { words, characters }
}
const referenceError = 'Error! Reference source not found.'
function visibleText(doc: PMNode, from: number, to: number, ctx: FieldContext = {}): string {
  let text = '', lastParagraph = -1
  doc.nodesBetween(from, to, (node, pos) => {
    if (node.type.name === 'paragraph') { if (lastParagraph >= 0) text += '\n'; lastParagraph = pos }
    if (node.marks.some(m => m.type.name === 'deletion')) return false
    if (node.isText) text += node.text!.slice(Math.max(0, from - pos), Math.min(node.nodeSize, to - pos))
    else if (node.type.name === 'field') text += fieldResult(node, { ...ctx, doc, pos, page: (ctx.pageOfPos ?? ctx.pageOf)?.(pos) ?? ctx.page })
    else if (node.type.name === 'tab') text += '\t'
    else if (node.type.name === 'content_control') text += controlText(node.attrs)
    else if (node.type.name === 'hard_break') text += '\n'
    return !node.isInline
  })
  return text
}
export function referenceTarget(doc: PMNode, name: string, allowPoint = false): { from: number; to: number; node?: PMNode; number?: string } | null {
  let start: number | undefined, end: number | undefined, target: { from: number; to: number; node?: PMNode; number?: string } | null = null
  const notes = new Map<string, number>()
  doc.descendants((node, pos) => {
    if (node.type.name === 'bookmark' && node.attrs.name.toLowerCase() === name.toLowerCase()) {
      if (node.attrs.kind === 'start') start = pos + node.nodeSize
      else if (node.attrs.kind === 'end') end = pos
      else if (allowPoint) start = end = pos
      else start = end = undefined // point bookmarks have no REF text
    }
    if (node.type.name === 'footnote') notes.set(node.attrs.kind, (notes.get(node.attrs.kind) ?? 0) + 1)
    if (node.attrs.id === name) target = { from: pos, to: pos + node.nodeSize, node, ...(node.type.name === 'footnote' ? { number: String(notes.get(node.attrs.kind)) } : {}) }
  })
  if (start !== undefined && end !== undefined && end >= start) {
    const anchor = doc.nodeAt(start)
    if (anchor?.type.name === 'footnote' && end === start + anchor.nodeSize) {
      let number = 0
      doc.descendants((n, pos) => { if (n.type.name === 'footnote' && n.attrs.kind === anchor.attrs.kind && pos <= start!) number++ })
      return { from: start, to: end, node: anchor, number: String(number) }
    }
    return { from: start, to: end }
  }
  return target
}
export function fieldResult(node: PMNode, ctx: FieldContext = {}): string {
  const attrs = node.attrs, metadata = ctx.doc ? docAttrs(ctx.doc).metadata : undefined
  const code = parseFieldCode(attrs.instruction || attrs.fieldType), type = String(attrs.fieldType).toUpperCase()
  const picture = code.switches['@'] ?? attrs.format
  switch (type) {
    case 'PAGE': return ctx.pos !== undefined && ctx.displayPageOfPos?.(ctx.pos) || (ctx.page === undefined ? attrs.result || '1' : String(ctx.page))
    case 'NUMPAGES': return ctx.numPages === undefined ? attrs.result || '1' : String(ctx.numPages)
    case 'SECTIONPAGES': return ctx.sectionPages === undefined ? attrs.result || '1' : String(ctx.sectionPages)
    case 'DATE': case 'TIME': return formatDate(ctx.now ?? new Date(), picture ?? (type === 'TIME' ? 'h:mm am/pm' : 'M/d/yyyy'))
    case 'AUTHOR': return metadata?.author ?? attrs.result
    case 'TITLE': return metadata?.title ?? attrs.result
    case 'FILENAME': return ctx.fileName === undefined ? attrs.result : 'p' in code.switches ? ctx.fileName : ctx.fileName.split(/[\\/]/).at(-1) ?? ''
    case 'NUMWORDS': return ctx.doc ? String(fieldStats(ctx.doc).words) : attrs.result
    case 'NUMCHARS': return ctx.doc ? String(fieldStats(ctx.doc).characters) : attrs.result
    case 'SEQ': {
      if (ctx.sequence === undefined) return attrs.result || '1'
      const f = code.switches['*'] ?? 'ARABIC', lower = f === f.toLowerCase()
      return formatNumber(ctx.sequence, f.toUpperCase() === 'ROMAN' ? lower ? 'lowerRoman' : 'upperRoman' : f.toUpperCase() === 'ALPHABETIC' ? lower ? 'lowerLetter' : 'upperLetter' : 'decimal')
    }
    case 'REF': case 'PAGEREF': case 'NOTEREF': {
      const custom = ctx.reference?.(code.argument)
      if (custom !== undefined) return custom
      if (ctx.referenceStack?.includes(code.argument.toLowerCase())) return referenceError
      const refCtx = { ...ctx, referenceStack: [...(ctx.referenceStack ?? []), code.argument.toLowerCase()] }
      const target = ctx.doc ? referenceTarget(ctx.doc, code.argument, type === 'PAGEREF') : null
      if (!target || !ctx.doc) return referenceError
      if ('p' in code.switches) return target.from < (ctx.pos ?? 0) ? 'above' : 'below'
      if (type === 'PAGEREF') return ctx.displayPageOfPos?.(target.from) ?? String((ctx.pageOfPos ?? ctx.pageOf)?.(target.from) ?? '?')
      if (target.number) return target.number
      if ('n' in code.switches) {
        let seq: string | undefined
        target.node?.descendants(n => { if (n.type.name === 'field' && n.attrs.fieldType === 'SEQ' && seq === undefined) seq = n.attrs.result })
        return seq ?? computeListLabels(ctx.doc).get(ctx.doc.resolve(target.from).parent.type.name === 'paragraph' ? ctx.doc.resolve(target.from).before() : target.from)?.label ?? visibleText(ctx.doc, target.from, target.to, refCtx)
      }
      return visibleText(ctx.doc, target.from, target.to, refCtx)
    }
    case 'XE': return ''
    default: return attrs.result ?? ''
  }
}
export const insertField = (fieldType: string, opts: Record<string, unknown> = {}): Command => (state, dispatch) => {
  const node = schema.nodes.field.create({ fieldType: fieldType.toUpperCase(), instruction: fieldType.toUpperCase(), ...opts })
  assertObjectAttrs(node)
  const result = fieldResult(node, { doc: state.doc, pos: state.selection.from })
  const code = parseFieldCode(node.attrs.instruction)
  const marks = [...(state.storedMarks ?? state.selection.$from.marks()).filter(m => m.type.name !== 'link')]
  if (['REF', 'PAGEREF', 'NOTEREF'].includes(code.type) && 'h' in code.switches) marks.push(schema.marks.link.create({ href: '#' + code.argument }))
  if (!state.selection.$from.parent.inlineContent) return false
  if (dispatch) dispatch(state.tr.replaceSelectionWith(node.type.create({ ...node.attrs, result }, null, marks), false).scrollIntoView())
  return true
}
export const insertPageNumber = (_where?: string): Command => insertField('PAGE')
/** Page Number > Top / Bottom of Page: a centered number in the header or footer shown at the cursor's section. Does nothing when it already has one. */
export const insertPageNumberIn = (kind: 'headers' | 'footers'): Command => (state, dispatch) => {
  const all = sections(state.doc), index = Math.max(0, all.findLastIndex(s => s.pos < state.selection.from + 1)), tr = state.tr, page = schema.nodes.field.create({ fieldType: 'PAGE', instruction: 'PAGE', result: '1' })
  const variants: HeaderFooterVariant[] = docAttrs(state.doc).settings.evenAndOddHeaders ? ['default', 'even'] : ['default']
  for (const variant of variants) {
    // The section that owns the text (Link to Previous), or this one when there is none yet.
    let owner = index; while (owner >= 0 && all[owner].attrs[kind][variant] === undefined) owner--
    const target = all[owner < 0 ? index : owner], blocks = target?.attrs[kind][variant] ?? []
    if (!target || /"fieldType":"PAGE"/.test(JSON.stringify(blocks))) continue
    const last = blocks.at(-1), empty = last?.type === 'paragraph' && !(last.content as unknown[] | undefined)?.length
    const line = schema.nodes.paragraph.create({ styleId: kind === 'headers' ? 'Header' : 'Footer', align: 'center' }, page).toJSON() as BlockJSON
    const set = tr.doc.nodeAt(target.pos)!.attrs[kind] as Record<string, BlockJSON[]>
    tr.setNodeAttribute(target.pos, kind, { ...set, [variant]: [...(empty ? blocks.slice(0, -1) : blocks), line] })
  }
  if (!tr.docChanged) return false
  if (dispatch) dispatch(tr)
  return true
}
export const insertDateTime = (format: string, asField: boolean): Command => asField ? insertField('DATE', { format }) : insertText(formatDate(new Date(), format))
export const updateFields = (ctx: FieldContext = {}): Command => (state, dispatch) => {
  if (!dispatch) return true
  const tr = state.tr.setMeta('addToHistory', false).setMeta('quill:origin', 'system'), counters = new Map<string, number>()
  const pageOf = ctx.pageOfPos ?? ctx.pageOf
  const sectionPages = (pos: number): number | undefined => {
    const supplied = ctx.sectionPagesOfPos?.(pos) ?? ctx.sectionPages
    if (supplied !== undefined && supplied !== null) return supplied
    const $pos = state.doc.resolve(pos), section = $pos.node(1)
    if (!section || !pageOf) return undefined
    const first = pageOf($pos.start(1)), last = pageOf($pos.end(1) - 1)
    return first !== null && last !== null ? Math.max(1, last - first + 1) : undefined
  }
  // Sequence pass comes first, so forward references see freshly recalculated caption numbers.
  state.doc.descendants((n, pos) => {
    if (n.type.name === 'table_row' && n.attrs.revision?.type === 'delete') return false
    if (n.type.name !== 'field' || String(n.attrs.fieldType).toUpperCase() !== 'SEQ' || n.marks.some(m => m.type.name === 'deletion')) return true
    const sequence = nextSequence(parseFieldCode(n.attrs.instruction), counters)
    const result = fieldResult(n, { ...ctx, doc: tr.doc, sequence, pos })
    if (result !== n.attrs.result) tr.setNodeAttribute(pos, 'result', result)
    return false
  })
  const snapshot = tr.doc
  snapshot.descendants((n, pos) => {
    if (n.type.name === 'table_row' && n.attrs.revision?.type === 'delete') return false
    if (n.type.name !== 'field' || n.marks.some(m => m.type.name === 'deletion')) return true
    if (!['SEQ', 'REF', 'PAGEREF', 'NOTEREF'].includes(String(n.attrs.fieldType).toUpperCase())) {
      const result = fieldResult(n, { ...ctx, page: pageOf?.(pos) ?? ctx.page, sectionPages: sectionPages(pos), doc: snapshot, pos })
      if (result !== n.attrs.result) tr.setNodeAttribute(pos, 'result', result)
    }
    const code = parseFieldCode(n.attrs.instruction)
    if (['REF', 'PAGEREF', 'NOTEREF'].includes(code.type) && 'h' in code.switches) tr.addMark(pos, pos + n.nodeSize, state.schema.marks.link.create({ href: '#' + code.argument }))
    return false
  })
  refreshFormulas(tr)
  refreshCitations(tr)
  // References see fresh metadata/date/sequence results, including forward captions.
  const references = tr.doc
  references.descendants((node, pos) => {
    if (node.type.name === 'table_row' && node.attrs.revision?.type === 'delete') return false
    if (node.type.name === 'field' && ['REF', 'PAGEREF', 'NOTEREF'].includes(String(node.attrs.fieldType).toUpperCase())) {
      const result = fieldResult(node, { ...ctx, doc: references, pos })
      if (result !== node.attrs.result) tr.setNodeAttribute(pos, 'result', result)
    }
  })
  // Headers, footers and note bodies are schema JSON attributes, not PM descendants.
  // Their PAGE cache uses the anchor/section page; the renderer supplies per-page values at display time.
  const refreshStory = (blocks: BlockJSON[], context: FieldContext): BlockJSON[] => {
    const storyCounters = new Map<string, number>()
    const visit = (node: PMNode): PMNode => {
      let attrs = node.attrs, marks = node.marks
      const children: PMNode[] = []; node.forEach(child => children.push(visit(child)))
      if (node.type.name === 'field') {
        const code = parseFieldCode(node.attrs.instruction)
        const sequence = code.type === 'SEQ' ? nextSequence(code, storyCounters) : undefined
        attrs = { ...attrs, result: fieldResult(node, { ...context, doc: tr.doc, sequence }) }
        if (['REF', 'PAGEREF', 'NOTEREF'].includes(code.type) && 'h' in code.switches) marks = state.schema.marks.link.create({ href: '#' + code.argument }).addToSet(marks)
      }
      return node.isText ? node : node.type.create(attrs, children, marks)
    }
    return blocks.map(block => visit(state.schema.nodeFromJSON(block)).toJSON() as BlockJSON)
  }
  state.doc.descendants((node, pos) => {
    if (node.type.name === 'section') {
      for (const key of ['headers', 'footers']) {
        const stories = node.attrs[key] as Record<string, BlockJSON[]>, updated: Record<string, BlockJSON[]> = {}
        for (const [variant, blocks] of Object.entries(stories)) updated[variant] = refreshStory(blocks, { ...ctx, pos: pos + 1, page: pageOf?.(pos + 1) ?? ctx.page, sectionPages: sectionPages(pos + 1) })
        if (JSON.stringify(stories) !== JSON.stringify(updated)) tr.setNodeAttribute(pos, key, updated)
      }
    } else if (node.type.name === 'footnote') {
      const blocks = node.attrs.content as BlockJSON[]
      const updated = refreshStory(blocks, { ...ctx, pos, page: pageOf?.(pos) ?? ctx.page, sectionPages: sectionPages(pos) })
      if (JSON.stringify(blocks) !== JSON.stringify(updated)) tr.setNodeAttribute(pos, 'content', updated)
    }
    return !node.isInline
  })
  refreshLists(tr, ctx)
  if (tr.docChanged) dispatch(tr)
  return true
}
