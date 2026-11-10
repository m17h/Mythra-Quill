import type { Command } from 'prosemirror-state'
import type { Node as PMNode } from 'prosemirror-model'
import { schema } from '../model/schema'
import { docAttrs, documentStats } from '../model/document'
import { insertInline, insertText } from './insert'
import { assertObjectAttrs } from './objects'

export interface FieldContext { page?: number; numPages?: number; sectionPages?: number; fileName?: string; now?: Date; doc?: PMNode; sequence?: number; reference?: (name: string) => string | undefined; pageOf?: (pos: number) => number | null }
/** Word date tokens, including quoted literal text. Locale is deliberately stable across platforms. */
export function formatDate(date: Date, wordFormat: string): string {
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
  const pad = (v: number) => String(v).padStart(2, '0')
  const hour12 = date.getHours() % 12 || 12
  const tokens: Record<string, string> = { yyyy: String(date.getFullYear()), yy: pad(date.getFullYear() % 100), MMMM: months[date.getMonth()], MMM: months[date.getMonth()].slice(0, 3), MM: pad(date.getMonth() + 1), M: String(date.getMonth() + 1), dddd: days[date.getDay()], ddd: days[date.getDay()].slice(0, 3), dd: pad(date.getDate()), d: String(date.getDate()), HH: pad(date.getHours()), H: String(date.getHours()), hh: pad(hour12), h: String(hour12), mm: pad(date.getMinutes()), m: String(date.getMinutes()), ss: pad(date.getSeconds()), s: String(date.getSeconds()), 'am/pm': date.getHours() < 12 ? 'am' : 'pm', 'AM/PM': date.getHours() < 12 ? 'AM' : 'PM' }
  return wordFormat.replace(/"[^"]*"|'[^']*'|AM\/PM|am\/pm|yyyy|MMMM|dddd|MMM|ddd|yy|MM|dd|HH|hh|mm|ss|M|d|H|h|m|s/g, token => token.startsWith('"') || token.startsWith("'") ? token.slice(1, -1) : tokens[token])
}
export function fieldResult(node: PMNode, ctx: FieldContext = {}): string {
  const attrs = node.attrs, metadata = ctx.doc ? docAttrs(ctx.doc).metadata : undefined
  switch (String(attrs.fieldType).toUpperCase()) {
    case 'PAGE': return ctx.page === undefined ? attrs.result || '1' : String(ctx.page)
    case 'NUMPAGES': return ctx.numPages === undefined ? attrs.result || '1' : String(ctx.numPages)
    case 'SECTIONPAGES': return ctx.sectionPages === undefined ? attrs.result || '1' : String(ctx.sectionPages)
    case 'DATE': case 'TIME': return formatDate(ctx.now ?? new Date(), attrs.format ?? (attrs.fieldType === 'TIME' ? 'h:mm am/pm' : 'M/d/yyyy'))
    case 'AUTHOR': return metadata?.author ?? attrs.result
    case 'TITLE': return metadata?.title ?? attrs.result
    case 'FILENAME': return ctx.fileName ?? attrs.result
    case 'NUMWORDS': return ctx.doc ? String(documentStats(ctx.doc).words) : attrs.result
    case 'SEQ': return ctx.sequence === undefined ? attrs.result || '1' : String(ctx.sequence)
    case 'REF': case 'PAGEREF': return ctx.reference?.(String(attrs.instruction).replace(/^\S+\s+/, '').trim()) ?? attrs.result
    default: return attrs.result ?? ''
  }
}
export const insertField = (fieldType: string, opts: Record<string, unknown> = {}): Command => (state, dispatch) => {
  const node = schema.nodes.field.create({ fieldType: fieldType.toUpperCase(), instruction: fieldType.toUpperCase(), ...opts })
  assertObjectAttrs(node)
  const result = fieldResult(node, { doc: state.doc })
  return insertInline(node.type.create({ ...node.attrs, result }))(state, dispatch)
}
export const insertPageNumber = (_where?: string): Command => insertField('PAGE')
export const insertDateTime = (format: string, asField: boolean): Command => asField ? insertField('DATE', { format }) : insertText(formatDate(new Date(), format))
export const updateFields = (ctx: FieldContext = {}): Command => (state, dispatch) => {
  if (dispatch) {
    const tr = state.tr.setMeta('addToHistory', false).setMeta('quill:origin', 'system'), counters = new Map<string, number>()
    state.doc.descendants((n, pos) => {
      if (n.type.name !== 'field') return true
      let sequence: number | undefined
      if (n.attrs.fieldType === 'SEQ') { const name = n.attrs.instruction || 'SEQ'; sequence = (counters.get(name) ?? 0) + 1; counters.set(name, sequence) }
      const result = fieldResult(n, { ...ctx, page: ctx.pageOf?.(pos) ?? ctx.page, doc: state.doc, sequence })
      if (result !== n.attrs.result) tr.setNodeAttribute(pos, 'result', result)
      return false
    })
    if (tr.docChanged) dispatch(tr)
  }
  return true
}
