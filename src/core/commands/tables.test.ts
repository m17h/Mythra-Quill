import { expect, it } from 'vitest'
import { at, run, setup } from './testHelpers'
import type { EditorState } from 'prosemirror-state'
import { CellSelection, TableMap } from 'prosemirror-tables'
import { insertTable } from './insert'
import { listChanges, rejectAllChanges, toggleTrackChanges } from './trackChanges'
import { addRowAfter, addColumnAfter, setCellAttrs, toggleHeaderRow, tableToText, textToTable, distributeColumns, isInTable, mergeCells, splitCell, deleteColumn } from './tables'
import { ancestorOfType } from './query'
it('uses tableRole-based commands and row header attrs without a table_header node', () => {
  let s = run(setup(''), insertTable(2, 2))
  expect(isInTable(s)).toBe(true)
  s = run(s, addRowAfter); s = run(s, addColumnAfter)
  let t = ancestorOfType(s, 'table')!
  expect(t.node.childCount).toBe(3); expect(t.node.firstChild!.childCount).toBe(3)
  s = run(s, setCellAttrs({ background: '#ff0000' })); s = run(s, toggleHeaderRow); s = run(s, distributeColumns)
  t = ancestorOfType(s, 'table')!; expect(t.node.firstChild!.attrs.header).toBe(true)
  expect(ancestorOfType(s, 'table_cell')!.node.attrs.background).toBe('#ff0000')
})
it('roundtrips delimited paragraphs through a table', () => {
  let s = run(at(setup('a,b\nc,d'), 2, 10), textToTable(','))
  let pos = 0; s.doc.descendants((n, p) => { if (n.type.name === 'paragraph' && !pos) pos = p + 1 })
  s = run(at(s, pos), tableToText(','))
  expect(s.doc.textContent).toBe('a,bc,d')
})
it('keeps the table whole when cells are merged, split or columns removed while changes are tracked', () => {
  const problems = (s: EditorState) => TableMap.get(ancestorOfType(s, 'table')!.node).problems?.filter(p => p.type !== 'colwidth mismatch') ?? []
  const table = () => { let s = run(run(setup(''), insertTable(2, 2)), toggleTrackChanges); const at = cells(s); const tr = s.tr; [...at].reverse().forEach((p, i) => tr.insertText('c' + (3 - i), p + 2)); return s.apply(tr.setMeta('quill:origin', 'import')) }
  const cells = (s: EditorState): number[] => { const out: number[] = []; s.doc.descendants((n, p) => { if (n.type.name === 'table_cell') out.push(p) }); return out }
  let s = table(); s = s.apply(s.tr.setSelection(CellSelection.create(s.doc, cells(s)[0], cells(s)[1]))); s = run(s, mergeCells)
  expect(problems(s)).toEqual([]); expect(cells(s)).toHaveLength(3); expect(listChanges(s.doc)).toEqual([])
  const merged = s; s = run(s, splitCell); expect(problems(s)).toEqual([]); expect(cells(s)).toHaveLength(4)
  // A merged heading over the column that is deleted.
  s = run(at(merged, cells(merged)[1] + 2), deleteColumn); expect(problems(s)).toEqual([]); expect(listChanges(s.doc).filter(c => c.kind === 'deletion').map(c => c.text)).toEqual(['c2'])
  s = run(s, rejectAllChanges); expect(s.doc.eq(merged.doc)).toBe(true)
})
