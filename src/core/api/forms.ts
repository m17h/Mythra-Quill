/** Content control and mail merge tools for Claude. Writes run inside the caller's single transaction. */
import type { Node as PMNode } from 'prosemirror-model'
import type { Command, EditorState } from 'prosemirror-state'
import type { z } from 'zod'
import { schema } from '../model/schema'
import { plainText } from '../model/document'
import { controlText, type ControlItem } from '../model/controls'
import { createControl, fillControl, insertContentControl, listControls, removeContentControl, setControlProperties, type ControlInfo, type ControlProperties } from '../commands/contentControls'
import { DEFAULT_ADDRESS_OPTIONS, DEFAULT_GREETING_OPTIONS, addressBlockCode, fieldLabel, greetingLineCode, ifCode, mergeFieldCode, skipIfCode } from '../mailmerge/fields'
import { hasMergeFields, mergeNow, usedFields, type MergeKind } from '../mailmerge/merge'
import { activeRows, columnOf, recipientsFromObjects, type RecipientList } from '../mailmerge/recipients'
import type { TextAnchor, toolRegistry } from './schemas'

type Args<K extends 'content_controls' | 'mail_merge'> = z.infer<(typeof toolRegistry)[K]['schema']>
type Result = Record<string, unknown>
/** What the app adds to the tool context for merging. */
export interface MergeHost {
  recipients?(): { list: RecipientList; name: string; kind: MergeKind } | null
  /** Show a merged document in a new window. */
  openMerged?(doc: PMNode, records: number): void
}
const summary = (c: ControlInfo): Result => ({ id: c.attrs.id, type: c.attrs.controlType, title: c.attrs.title, tag: c.attrs.tag, value: c.attrs.controlType === 'checkbox' ? c.attrs.checked : c.text, ...(c.attrs.items.length ? { items: c.attrs.items.map(i => i.text) } : {}), ...(c.attrs.controlType === 'date' ? { dateFormat: c.attrs.dateFormat } : {}), empty: c.attrs.controlType !== 'checkbox' && !c.text, placeholder: c.attrs.placeholder, multiLine: c.attrs.multiLine, locked: c.attrs.locked, contentLocked: c.attrs.contentLocked })
function find(doc: PMNode, key: string): ControlInfo {
  const all = listControls(doc), byId = all.find(c => c.attrs.id === key)
  if (byId) return byId
  const named = all.filter(c => c.attrs.tag === key || c.attrs.title === key)
  if (named.length === 1) return named[0]
  throw new Error(named.length ? `${named.length} controls are called "${key}". Use the id from action "list".` : `No content control "${key}". Use action "list" to see them.`)
}
export function readForms(state: EditorState): Result {
  const all = listControls(state.doc)
  return { controls: all.slice(0, 200).map(summary), total: all.length, truncated: all.length > 200 }
}
interface Op { doc: PMNode; run(command: Command): void; select(target?: TextAnchor): void }
const properties = (a: Args<'content_controls'>): ControlProperties => Object.fromEntries(Object.entries({ title: a.title, tag: a.tag, placeholder: a.placeholder, items: a.items as ControlItem[] | undefined, dateFormat: a.dateFormat, multiLine: a.multiLine, locked: a.locked, contentLocked: a.contentLocked }).filter(([, v]) => v !== undefined))
export function mutateForms(op: Op, a: Args<'content_controls'>): Result {
  switch (a.action) {
    case 'create': {
      if (!a.type) throw new Error('type required: text, checkbox, dropdown, combo or date.')
      op.select(a.target)
      const before = new Set(listControls(op.doc).map(c => c.attrs.id)), opts = { ...properties(a), ...(a.value !== undefined ? { value: a.value } : {}) }
      createControl(a.type, opts) // validates before the document is touched
      op.run(insertContentControl(a.type, opts))
      return summary(listControls(op.doc).find(c => !before.has(c.attrs.id))!)
    }
    case 'fill': {
      const values = a.values ?? (a.id !== undefined && a.value !== undefined ? [{ control: a.id, value: a.value }] : null)
      if (!values) throw new Error('Give values: [{ control, value }], or id and value.')
      const filled = values.map(v => { const c = find(op.doc, v.control); op.run(fillControl(c.pos, v.value)); return { control: v.control, value: controlText(op.doc.nodeAt(c.pos)?.attrs ?? {}) } })
      return { filled }
    }
    case 'properties': { const c = find(op.doc, a.id ?? ''); op.run(setControlProperties(c.pos, properties(a))); return summary(find(op.doc, String(c.attrs.id))) }
    case 'remove': { const c = find(op.doc, a.id ?? ''); if (c.attrs.locked) throw new Error('This control is locked against deletion. Set locked to false first.'); op.run(removeContentControl(c.pos)); return { removed: c.attrs.id } }
    default: throw new Error(`Unknown action ${a.action}`)
  }
}

const recipientsFor = (host: MergeHost, a: Args<'mail_merge'>): { list: RecipientList; kind: MergeKind } => {
  if (a.rows) return { list: recipientsFromObjects(a.rows), kind: a.type ?? 'letters' }
  const loaded = host.recipients?.()
  if (!loaded) throw new Error('No recipient list is loaded. Pass rows, or ask the user to choose one with Mailings > Select Recipients.')
  return { list: loaded.list, kind: a.type ?? loaded.kind }
}
export function readMerge(state: EditorState, host: MergeHost, a: Args<'mail_merge'>): Result {
  if (a.action === 'status') {
    const loaded = host.recipients?.(), used = usedFields(state.doc)
    return { fieldsUsed: used, hasMergeFields: hasMergeFields(state.doc), recipients: loaded ? { name: loaded.name, type: loaded.kind, fields: loaded.list.fields, records: loaded.list.rows.length, included: activeRows(loaded.list).length, unknownFields: used.filter(f => columnOf(loaded.list, f) < 0) } : null }
  }
  if (!hasMergeFields(state.doc)) throw new Error('The document has no merge fields yet. Insert some with action "insert_field".')
  const { list, kind } = recipientsFor(host, a)
  if (a.action === 'preview') { const m = mergeNow(state.doc, list, { kind: kind === 'directory' ? 'directory' : 'letters', range: { from: a.record - 1, to: a.record - 1 } }), text = plainText(m.doc); return { record: a.record, of: activeRows(list).length, text: text.slice(0, 20000), truncated: text.length > 20000 } }
  const total = activeRows(list).length, range = { from: (a.from ?? 1) - 1, to: (a.to ?? total) - 1 }
  if (range.to - range.from >= 500) throw new Error('This tool merges up to 500 records at a time. Use from and to, or ask the user to choose Mailings > Finish & Merge.')
  if (!host.openMerged) throw new Error('Merging to a new document needs the app window.')
  const merged = mergeNow(state.doc, list, { kind, range })
  host.openMerged(merged.doc, merged.records)
  return { records: merged.records, opened: 'A new window shows the merged document. This document was not changed.' }
}
export function mutateMerge(op: Op, a: Args<'mail_merge'>): Result {
  if (a.action !== 'insert_field') throw new Error(`Action ${a.action} does not change the document.`)
  const need = <T>(v: T | undefined, message: string): T => { if (v === undefined || v === '') throw new Error(message); return v }
  const condition = () => need(a.condition, 'condition { field, op, value } required.')
  const code = a.kind === 'field' ? mergeFieldCode(need(a.field, 'field (column name) required.'), { format: a.textFormat, numberPicture: a.numberFormat, datePicture: a.dateFormat, before: a.textBefore, after: a.textAfter })
    : a.kind === 'address_block' ? addressBlockCode(DEFAULT_ADDRESS_OPTIONS) : a.kind === 'greeting_line' ? greetingLineCode(DEFAULT_GREETING_OPTIONS)
      : a.kind === 'if' ? ifCode(condition(), a.then ?? '', a.else ?? '') : a.kind === 'skip_if' ? skipIfCode(condition()) : 'NEXT'
  op.select(a.target)
  op.run(insertMergeField(code))
  return { inserted: code }
}
/** Insert a merge field with the formatting at the cursor. */
export const insertMergeField = (code: string): Command => (state, dispatch) => {
  const { $from } = state.selection
  if (!$from.parent.inlineContent) return false
  const type = code.split(/\s/)[0].toUpperCase(), marks = (state.storedMarks ?? $from.marks()).filter(m => !['link', 'comment', 'insertion', 'deletion'].includes(m.type.name))
  if (dispatch) dispatch(state.tr.replaceSelectionWith(schema.nodes.field.create({ fieldType: type, instruction: code, result: fieldLabel(type, code) }, null, marks), false).scrollIntoView())
  return true
}
