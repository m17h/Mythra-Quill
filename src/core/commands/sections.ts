/** Section page setup shared by ribbon and tools. Dimensions are points. */
import { EditorState, type Command } from 'prosemirror-state'
import type { ColumnsDef, LineNumbering, SectionAttrs } from '../model/schema'
import { sectionAt } from './query'
import { insertSectionBreak, setSectionAttrs } from './insert'
import { setParagraphAttrs } from './format'
export type SectionScope = 'section' | 'from_here'
export type ColumnPreset = 'one' | 'two' | 'three' | 'left' | 'right'
export function validateColumns(c: ColumnsDef): void {
  if (!Number.isInteger(c.count) || c.count < 1 || c.count > 12 || !Number.isFinite(c.space) || c.space < 0 || typeof c.separator !== 'boolean') throw new Error('Columns require count 1�12, nonnegative space, separator boolean.')
  if (c.equalWidth !== undefined && typeof c.equalWidth !== 'boolean') throw new Error('equalWidth must be boolean.')
  if (c.equalWidth === false && (!c.cols || c.cols.length !== c.count || c.cols.some(col => !Number.isFinite(col.width) || col.width <= 0 || !Number.isFinite(col.space) || col.space < 0))) throw new Error('Unequal columns require one positive width and nonnegative space per column.')
}
export function validateLineNumbers(value: LineNumbering | null): void {
  if (value && (!Number.isInteger(value.countBy) || value.countBy < 1 || !Number.isInteger(value.start) || value.start < 1 || !Number.isFinite(value.distance) || value.distance < 0 || !['continuous', 'newPage', 'newSection'].includes(value.restart))) throw new Error('Invalid line numbering: positive countBy/start, nonnegative distance and restart required.')
}
/** One transaction even when creating the continuous section break. */
export const setPageSetup = (patch: Partial<SectionAttrs>, scope: SectionScope = 'section'): Command => (state, dispatch) => {
  if (patch.columns) validateColumns(patch.columns)
  if (patch.lineNumbers !== undefined) validateLineNumbers(patch.lineNumbers)
  if (patch.vAlign && !['top', 'center', 'bottom', 'both'].includes(patch.vAlign)) throw new Error('Invalid section vertical alignment.')
  if (scope === 'section') return setSectionAttrs(patch)(state, dispatch)
  const tr = state.tr
  if (!insertSectionBreak('continuous')(state, next => { for (const step of next.steps) tr.step(step); tr.setSelection(next.selection.getBookmark().resolve(tr.doc)) })) return false
  const next = EditorState.create({ doc: tr.doc, selection: tr.selection })
  if (!setSectionAttrs(patch)(next, update => { for (const step of update.steps) tr.step(step) })) return false
  if (dispatch) dispatch(tr.scrollIntoView())
  return true
}
export const setColumns = (columns: ColumnsDef | ColumnPreset, scope: SectionScope = 'section'): Command => (state, dispatch) => {
  const sec = sectionAt(state)
  if (!sec) return false
  let value: ColumnsDef
  if (typeof columns !== 'string') value = columns
  else {
    const count = columns === 'one' ? 1 : columns === 'three' ? 3 : 2, space = 36
    value = { count, space, separator: false, equalWidth: true }
    if (columns === 'left' || columns === 'right') {
      const a = sec.node.attrs, width = a.pageWidth - a.margins.left - a.margins.right - (a.margins.gutter ?? 0) - space
      const widths = columns === 'left' ? [width / 3, width * 2 / 3] : [width * 2 / 3, width / 3]
      value = { ...value, equalWidth: false, cols: widths.map((width, i) => ({ width, space: i === 0 ? space : 0 })) }
    }
  }
  return setPageSetup({ columns: value }, scope)(state, dispatch)
}
export const setLineNumbers = (value: LineNumbering | null, scope: SectionScope = 'section'): Command => setPageSetup({ lineNumbers: value }, scope)
export const suppressLineNumbers = (value: boolean): Command => setParagraphAttrs({ suppressLineNumbers: value })
export const setSectionVAlign = (value: SectionAttrs['vAlign'], scope: SectionScope = 'section'): Command => setPageSetup({ vAlign: value }, scope)
