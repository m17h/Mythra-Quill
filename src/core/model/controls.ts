/** Content controls (Word's fillable fields): attribute types and the text a control shows. Pure, no schema import. */
import { formatDate } from './dates'

export type ControlType = 'text' | 'checkbox' | 'dropdown' | 'combo' | 'date'
export interface ControlItem { text: string; value: string }
export interface ControlAttrs {
  id: string | null
  controlType: ControlType
  title: string
  tag: string
  placeholder: string
  /** Text; the chosen item's value; or a date as YYYY-MM-DD (other text is kept as typed). */
  value: string
  checked: boolean
  items: ControlItem[]
  dateFormat: string | null
  multiLine: boolean
  /** Word's "Content control cannot be deleted". */
  locked: boolean
  /** Word's "Contents cannot be edited". */
  contentLocked: boolean
}
export const CONTROL_TYPES: ControlType[] = ['text', 'checkbox', 'dropdown', 'combo', 'date']
export const CONTROL_LABELS: Record<ControlType, string> = { text: 'Text', checkbox: 'Check Box', dropdown: 'Drop-Down List', combo: 'Combo Box', date: 'Date Picker' }
export const DEFAULT_PLACEHOLDERS: Record<ControlType, string> = { text: 'Click or tap here to enter text.', checkbox: '', dropdown: 'Choose an item.', combo: 'Choose an item.', date: 'Click or tap to enter a date.' }
export const DEFAULT_DATE_FORMAT = 'M/d/yyyy'

/** Local date of an ISO value, or null when the text is not a real date. */
export function controlDate(value: string): Date | null {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(value)
  if (!m) return null
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  return d.getMonth() === Number(m[2]) - 1 ? d : null
}
export const isoDate = (d: Date): string => `${String(d.getFullYear()).padStart(4, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** The current value as text; '' while the control is empty. */
export function controlText(attrs: object): string {
  const a = attrs as ControlAttrs
  switch (a.controlType) {
    case 'checkbox': return a.checked ? '\u2612' : '\u2610'
    case 'dropdown': case 'combo': return a.items?.find(i => i.value === a.value)?.text ?? a.value ?? ''
    case 'date': { const d = controlDate(a.value ?? ''); return d ? formatDate(d, a.dateFormat || DEFAULT_DATE_FORMAT) : a.value ?? '' }
    default: return a.value ?? ''
  }
}
/** What to call a control in lists, messages and for screen readers. */
export const controlName = (attrs: object): string => { const a = attrs as ControlAttrs; return a.title || a.tag || CONTROL_LABELS[a.controlType] || 'Control' }
