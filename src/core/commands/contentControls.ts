/** Content controls: inserting, filling, changing properties, removing, and moving between them. */
import { NodeSelection, type Command, type EditorState } from 'prosemirror-state'
import { closeHistory } from 'prosemirror-history'
import type { Node as PMNode } from 'prosemirror-model'
import { schema } from '../model/schema'
import { docAttrs, newId, textWithTabs } from '../model/document'
import { CONTROL_TYPES, DEFAULT_DATE_FORMAT, DEFAULT_PLACEHOLDERS, controlDate, controlName, controlText, isoDate, type ControlAttrs, type ControlItem, type ControlType } from '../model/controls'
import { parseDate } from '../mailmerge/format'
import { TRACK_SKIP_STEPS } from './trackChanges'

export interface ControlInfo { pos: number; node: PMNode; attrs: ControlAttrs; text: string }
export function listControls(doc: PMNode): ControlInfo[] {
  const out: ControlInfo[] = []
  doc.descendants((node, pos) => {
    if (node.type.name === 'content_control' && !node.marks.some(m => m.type.name === 'deletion')) out.push({ pos, node, attrs: node.attrs as ControlAttrs, text: controlText(node.attrs) })
    return !node.isInline
  })
  return out
}
export const findControl = (doc: PMNode, id: string): ControlInfo | null => listControls(doc).find(c => c.attrs.id === id) ?? null

function cleanItems(items: unknown): ControlItem[] {
  if (!Array.isArray(items) || items.length > 1000) throw new Error('List items must be an array of up to 1000 choices.')
  const out: ControlItem[] = []
  for (const raw of items) {
    const item = typeof raw === 'string' ? { text: raw, value: raw } : raw as Partial<ControlItem>
    const text = String(item?.text ?? '').trim(), value = String(item?.value ?? text).trim() || text
    if (!text) throw new Error('Every list item needs text.')
    if (out.some(i => i.text === text)) throw new Error(`The list already has an item "${text}".`)
    if (out.some(i => i.value === value)) throw new Error(`The list already has an item with the value "${value}".`)
    out.push({ text, value })
  }
  return out
}
/** Turn what a person or tool gives into the stored value. Throws with the reason when it does not fit. */
export function normalizeControlValue(attrs: ControlAttrs, input: unknown): Partial<ControlAttrs> {
  const text = input === null || input === undefined ? '' : String(input)
  switch (attrs.controlType) {
    case 'checkbox': {
      if (typeof input === 'boolean') return { checked: input }
      if (/^(true|yes|on|1|checked|\u2612)$/i.test(text)) return { checked: true }
      if (/^(false|no|off|0|unchecked|\u2610|)$/i.test(text)) return { checked: false }
      throw new Error(`"${controlName(attrs)}" is a check box: use true or false.`)
    }
    case 'dropdown': case 'combo': {
      const item = attrs.items.find(i => i.value === text) ?? attrs.items.find(i => i.text === text) ?? attrs.items.find(i => i.text.toLowerCase() === text.toLowerCase())
      if (item) return { value: item.value }
      if (attrs.controlType === 'dropdown' && text) throw new Error(`"${controlName(attrs)}" has no item "${text}". Choose one of: ${attrs.items.map(i => i.text).join(', ')}.`)
      return { value: text }
    }
    case 'date': { const d = text ? controlDate(text) ?? parseDate(text) : null; return { value: d ? isoDate(d) : text.trim() } }
    default: return { value: attrs.multiLine ? text.replace(/\r\n?/g, '\n') : text.replace(/\s*[\r\n]+\s*/g, ' ') }
  }
}
const PROPERTY_KEYS = ['title', 'tag', 'placeholder', 'items', 'dateFormat', 'multiLine', 'locked', 'contentLocked'] as const
export type ControlProperties = Partial<Pick<ControlAttrs, typeof PROPERTY_KEYS[number]>>
function cleanProperties(p: ControlProperties): ControlProperties {
  const out: ControlProperties = {}
  for (const key of PROPERTY_KEYS) if (p[key] !== undefined) (out as Record<string, unknown>)[key] = key === 'items' ? cleanItems(p.items) : ['title', 'tag', 'placeholder'].includes(key) ? String(p[key]).slice(0, key === 'placeholder' ? 1000 : 64) : p[key]
  if (out.dateFormat !== undefined && out.dateFormat !== null && !/[dMy]/.test(out.dateFormat)) throw new Error('The date format needs a day, month or year (d, M, y).')
  return out
}
export function createControl(type: ControlType, opts: ControlProperties & { value?: unknown } = {}): PMNode {
  if (!CONTROL_TYPES.includes(type)) throw new Error(`Unknown control type: ${type}. Use one of ${CONTROL_TYPES.join(', ')}.`)
  const { value, ...props } = opts
  const node = schema.nodes.content_control.create({ id: newId('cc'), controlType: type, placeholder: DEFAULT_PLACEHOLDERS[type], dateFormat: type === 'date' ? DEFAULT_DATE_FORMAT : null, ...cleanProperties(props) })
  return value === undefined ? node : node.type.create({ ...node.attrs, ...normalizeControlValue(node.attrs as ControlAttrs, value) })
}
/** Insert a control at the cursor. For a text control, selected text in one paragraph becomes its value, as in Word. */
export const insertContentControl = (type: ControlType, opts: ControlProperties & { value?: unknown } = {}): Command => (state, dispatch) => {
  const { $from, $to, empty } = state.selection
  if (!$from.parent.inlineContent) return false
  const selected = !empty && type === 'text' && opts.value === undefined && $from.sameParent($to) && !(state.selection instanceof NodeSelection) ? state.doc.textBetween($from.pos, $to.pos, '\n', '') : ''
  const node = createControl(type, selected ? { ...opts, value: selected } : opts)
  if (dispatch) {
    const marks = (state.storedMarks ?? $from.marks()).filter(m => !['link', 'comment', 'insertion', 'deletion'].includes(m.type.name)), tr = state.tr
    tr.replaceSelectionWith(node.mark(marks), false)
    dispatch(tr.scrollIntoView())
  }
  return true
}
/**
 * Replace a control by a copy with other attributes. A replace step (not an attribute step) lets undo group
 * typing in a control as it does typing in text.
 */
function replaceControl(state: EditorState, pos: number, patch: Partial<ControlAttrs>, tracked: boolean, typing = false) {
  const node = state.doc.nodeAt(pos)!, tr = typing ? state.tr : closeHistory(state.tr)
  const next = node.type.create({ ...node.attrs, ...patch }, null, node.marks)
  const { trackChanges, protection } = docAttrs(state.doc).settings
  if (tracked && trackChanges && protection?.mode !== 'forms') return tr.replaceWith(pos, pos + 1, next.type.create({ ...next.attrs, id: newId('cc') }, null, next.marks))
  const selected = state.selection instanceof NodeSelection && state.selection.from === pos
  tr.replaceWith(pos, pos + 1, next).setMeta(TRACK_SKIP_STEPS, [0])
  return selected ? tr.setSelection(NodeSelection.create(tr.doc, pos)) : tr
}
const controlAt = (state: EditorState, pos: number): ControlAttrs | null => { const n = state.doc.nodeAt(pos); return n?.type.name === 'content_control' ? n.attrs as ControlAttrs : null }
/**
 * Fill in a control. With change tracking on, the old and new control are recorded like any other edit; a protected form is only filled in.
 * `typing` continues the undo step of the previous keystroke in the same control.
 */
export const fillControl = (pos: number, value: unknown, typing = false): Command => (state, dispatch) => {
  const attrs = controlAt(state, pos)
  if (!attrs) return false
  if (attrs.contentLocked) throw new Error(`The contents of "${controlName(attrs)}" are locked.`)
  const patch = normalizeControlValue(attrs, value)
  if (Object.entries(patch).every(([k, v]) => attrs[k as keyof ControlAttrs] === v)) return true
  if (dispatch) dispatch(replaceControl(state, pos, patch, true, typing))
  return true
}
/** Change the properties of a control. A value that no longer fits its list is cleared. */
export const setControlProperties = (pos: number, props: ControlProperties): Command => (state, dispatch) => {
  const attrs = controlAt(state, pos)
  if (!attrs) return false
  const patch: Partial<ControlAttrs> = cleanProperties(props)
  if (patch.items && attrs.controlType === 'dropdown' && !patch.items.some(i => i.value === attrs.value)) patch.value = patch.items.find(i => i.text === controlText(attrs))?.value ?? ''
  if (patch.multiLine === false && attrs.value.includes('\n')) patch.value = attrs.value.replace(/\n+/g, ' ')
  if (dispatch) dispatch(replaceControl(state, pos, patch, false))
  return true
}
/** Remove Content Control: its text stays in the document. */
export const removeContentControl = (pos: number): Command => (state, dispatch) => {
  const node = state.doc.nodeAt(pos)
  if (node?.type.name !== 'content_control' || node.attrs.locked) return false
  const text = controlText(node.attrs)
  if (dispatch) dispatch(state.tr.replaceWith(pos, pos + 1, text.split('\n').flatMap((line, i) => [...(i ? [schema.nodes.hard_break.create()] : []), ...textWithTabs(line)]).map(n => n.mark(node.marks))))
  return true
}
/** The next (or previous) control that can be filled in, going round at the end. */
export function adjacentControl(doc: PMNode, from: number | null, back = false): ControlInfo | null {
  const all = listControls(doc).filter(c => !c.attrs.contentLocked)
  if (!all.length) return null
  if (from === null) return all[back ? all.length - 1 : 0]
  return back ? all.filter(c => c.pos < from).at(-1) ?? all.at(-1)! : all.find(c => c.pos > from) ?? all[0]
}
/** Clear every control, as in Word's "Reset form fields". */
export const resetControls: Command = (state, dispatch) => {
  const filled = listControls(state.doc).filter(c => !c.attrs.contentLocked && (c.attrs.controlType === 'checkbox' ? c.attrs.checked : c.attrs.value))
  if (!filled.length) return false
  if (dispatch) { const tr = closeHistory(state.tr); for (const c of filled) tr.replaceWith(c.pos, c.pos + 1, c.node.type.create({ ...c.attrs, value: '', checked: false }, null, c.node.marks)); dispatch(tr.setMeta(TRACK_SKIP_STEPS, filled.map((_, i) => i))) }
  return true
}
