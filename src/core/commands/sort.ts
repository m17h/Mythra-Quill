import type { Command } from 'prosemirror-state'
import type { Node as PMNode } from 'prosemirror-model'
import { ancestorOfType, selectedParagraphs } from './query'
import { TRACK_SKIP_STEPS } from './trackChanges'
export type SortType = 'text' | 'number' | 'date'
export type SortOrder = 'asc' | 'desc'
export interface ParagraphSort { by: SortType; order: SortOrder; caseSensitive?: boolean; ignoreHeaderRow?: boolean }
export interface TableSort { keys: { column: number; type: SortType; order: SortOrder }[]; hasHeader: boolean; caseSensitive?: boolean }
function compare(a: string, b: string, type: SortType, order: SortOrder, sensitive = false): number {
  let result: number
  if (type === 'text') { if (!sensitive) { a = a.toLocaleLowerCase('en'); b = b.toLocaleLowerCase('en') }; result = a < b ? -1 : a > b ? 1 : 0 }
  else {
    const parse = (v: string) => type === 'number' ? v.trim() ? Number(v.trim().replace(/,/g, '')) : NaN : Date.parse(v.trim())
    const x = parse(a), y = parse(b)
    // Invalid values always sort last, independently of direction.
    if (!Number.isFinite(x) || !Number.isFinite(y)) return !Number.isFinite(x) ? !Number.isFinite(y) ? 0 : 1 : -1
    result = x - y
  }
  return order === 'desc' ? -result : result
}
const text = (n: PMNode) => n.textBetween(0, n.content.size, ' ', leaf => leaf.attrs.result ?? '')
/** Reordering preserves revisions and stable block handles; it does not manufacture delete/insert copies. */
export const sortParagraphs = (opts: ParagraphSort): Command => (state, dispatch) => {
  const paras = selectedParagraphs(state)
  if (paras.length < 2) return false
  const parent = state.doc.resolve(paras[0].pos).parent
  if (paras.some((p, i) => state.doc.resolve(p.pos).parent !== parent || i > 0 && paras[i - 1].pos + paras[i - 1].node.nodeSize !== p.pos)) return false
  const nodes = paras.map(p => p.node), start = opts.ignoreHeaderRow ? 1 : 0
  const sorted = nodes.slice(start).map((node, index) => ({ node, index })).sort((a, b) => compare(text(a.node), text(b.node), opts.by, opts.order, opts.caseSensitive) || a.index - b.index).map(v => v.node)
  if (dispatch) dispatch(state.tr.replaceWith(paras[0].pos, paras.at(-1)!.pos + paras.at(-1)!.node.nodeSize, [...nodes.slice(0, start), ...sorted]).setMeta(TRACK_SKIP_STEPS, [0]))
  return true
}
export const sortTable = (opts: TableSort): Command => (state, dispatch) => {
  const table = ancestorOfType(state, 'table')
  if (!table) return false
  if (!opts.keys.length || opts.keys.some(k => !Number.isInteger(k.column) || k.column < 0 || k.column >= table.node.firstChild!.childCount)) throw new Error('Sort keys need valid zero-based columns.')
  let merged = false
  table.node.descendants(n => { if (n.type.name === 'table_cell' && (n.attrs.rowspan !== 1 || n.attrs.colspan !== 1)) merged = true })
  if (merged) throw new Error('Unmerge table cells before sorting rows.')
  const rows: PMNode[] = []; table.node.forEach(row => rows.push(row))
  const first = opts.hasHeader ? 1 : 0
  const sorted = rows.slice(first).map((node, index) => ({ node, index })).sort((a, b) => {
    for (const key of opts.keys) { const result = compare(text(a.node.child(key.column)), text(b.node.child(key.column)), key.type, key.order, opts.caseSensitive); if (result) return result }
    return a.index - b.index
  }).map(v => v.node)
  if (dispatch) dispatch(state.tr.replaceWith(table.pos + 1, table.pos + table.node.nodeSize - 1, [...rows.slice(0, first), ...sorted]).setMeta(TRACK_SKIP_STEPS, [0]))
  return true
}
