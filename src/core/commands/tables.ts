/** Table units: colwidth is CSS pixels; all other dimensions are points. */
import * as tables from 'prosemirror-tables'
import { CellSelection, TableMap, setCellAttr } from 'prosemirror-tables'
import type { Command, EditorState } from 'prosemirror-state'
import { NodeSelection } from 'prosemirror-state'
import { schema } from '../model/schema'
import { docAttrs, newId, paragraphText } from '../model/document'
import { ancestorOfType, selectedParagraphs } from './query'
import { createTable } from './insert'
import { TRACK_SKIP_STEPS } from './trackChanges'
export { addRowBefore, addRowAfter, addColumnBefore, addColumnAfter, deleteRow, deleteTable } from 'prosemirror-tables'
/** Merged cells have no revision record, and tracking only part of a merge would leave a broken table, so it is never tracked. */
const untracked = (command: Command): Command => (state, dispatch) => command(state, dispatch && (tr => dispatch(tr.setMeta(TRACK_SKIP_STEPS, tr.steps.map((_, i) => i)))))
export const mergeCells = untracked(tables.mergeCells), splitCell = untracked(tables.splitCell)
/** While changes are tracked, the columns' text is marked as deleted and the cells stay; cells merged across other columns are left alone. */
export const deleteColumn: Command = (state, dispatch) => {
  if (!tables.isInTable(state) || !docAttrs(state.doc).settings.trackChanges) return tables.deleteColumn(state, dispatch)
  const { map, left, right, tableStart, table } = tables.selectedRect(state)
  if (left === 0 && right === map.width) return tables.deleteTable(state, dispatch)
  const cells = map.cellsInRect({ left, right, top: 0, bottom: map.height }).filter(pos => { const r = map.findCell(pos); return r.left >= left && r.right <= right }).sort((a, b) => b - a)
  if (!cells.length) return false
  if (dispatch) { const tr = state.tr; for (const pos of cells) tr.delete(tableStart + pos, tableStart + pos + table.nodeAt(pos)!.nodeSize); dispatch(tr) }
  return true
}

export const isInTable = (state: EditorState): boolean => Boolean(ancestorOfType(state, 'table'))
export const setCellAttrs = (patch: Record<string, unknown>): Command => (state, dispatch) => {
  const cell = ancestorOfType(state, 'table_cell')
  if (!cell) return false
  if (dispatch) {
    const tr = state.tr
    if (state.selection instanceof CellSelection) state.selection.forEachCell((n, pos) => tr.setNodeMarkup(pos, undefined, { ...n.attrs, ...patch }))
    else tr.setNodeMarkup(cell.pos, undefined, { ...cell.node.attrs, ...patch })
    dispatch(tr)
  }
  return true
}
const patchAncestor = (name: string, patch: Record<string, unknown>): Command => (state, dispatch) => {
  const found = ancestorOfType(state, name)
  if (!found) return false
  if (dispatch) dispatch(state.tr.setNodeMarkup(found.pos, undefined, { ...found.node.attrs, ...patch }))
  return true
}
export const setTableAttrs = (patch: Record<string, unknown>): Command => patchAncestor('table', patch)
export const setRowAttrs = (patch: Record<string, unknown>): Command => patchAncestor('table_row', patch)
// Quill stores header status on the ROW, not a distinct table_header node type.
export const toggleHeaderRow: Command = (state, dispatch) => {
  const table = ancestorOfType(state, 'table')
  if (!table) return false
  const row = table.node.firstChild!
  if (dispatch) dispatch(state.tr.setNodeMarkup(table.pos + 1, undefined, { ...row.attrs, header: !row.attrs.header }))
  return true
}
export const distributeColumns: Command = (state, dispatch) => {
  const table = ancestorOfType(state, 'table')
  if (!table) return false
  const map = TableMap.get(table.node)
  let width = 0
  table.node.firstChild!.forEach(cell => { width += (cell.attrs.colwidth as number[] | null)?.reduce((a, b) => a + b, 0) ?? 100 * cell.attrs.colspan })
  if (dispatch) {
    const tr = state.tr
    table.node.descendants((cell, pos) => {
      if (cell.type.name === 'table_cell') { tr.setNodeAttribute(table.pos + 1 + pos, 'colwidth', Array(cell.attrs.colspan).fill(Math.max(1, Math.round(width / map.width)))); return false }
      return true
    })
    dispatch(tr)
  }
  return true
}
export const selectCurrentTable: Command = (state, dispatch) => {
  const table = ancestorOfType(state, 'table')
  if (!table) return false
  if (dispatch) dispatch(state.tr.setSelection(NodeSelection.create(state.doc, table.pos)))
  return true
}
export const tableToText = (sep = '\t'): Command => (state, dispatch) => {
  const table = ancestorOfType(state, 'table')
  if (!table) return false
  const paragraphs = []
  for (let r = 0; r < table.node.childCount; r++) {
    const cells: string[] = []
    table.node.child(r).forEach(cell => cells.push(cell.textBetween(0, cell.content.size, ' ')))
    const text = cells.join(sep)
    paragraphs.push(schema.nodes.paragraph.create({ id: newId('p') }, text ? schema.text(text) : undefined))
  }
  if (dispatch) dispatch(state.tr.replaceWith(table.pos, table.pos + table.node.nodeSize, paragraphs))
  return true
}
export const textToTable = (sep = '\t'): Command => (state, dispatch) => {
  if (!sep) throw new Error('Separator must not be empty.')
  const paragraphs = selectedParagraphs(state)
  if (!paragraphs.length || paragraphs.some(p => state.doc.resolve(p.pos).parent.type.name !== 'section')) return false
  const rows = paragraphs.map(p => paragraphText(p.node).split(sep))
  const table = createTable(rows.length, Math.max(...rows.map(r => r.length)))
  const content = rows.map((row, r) => schema.nodes.table_row.create(table.child(r).attrs, row.concat(Array(table.firstChild!.childCount - row.length).fill('')).map(text => schema.nodes.table_cell.create(table.child(r).firstChild!.attrs, schema.nodes.paragraph.create({ id: newId('p') }, text ? schema.text(text) : undefined)))))
  if (dispatch) dispatch(state.tr.replaceWith(paragraphs[0].pos, paragraphs.at(-1)!.pos + paragraphs.at(-1)!.node.nodeSize, schema.nodes.table.create(table.attrs, content)))
  return true
}
