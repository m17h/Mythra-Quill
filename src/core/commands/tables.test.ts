import { expect, it } from 'vitest'
import { at, run, setup } from './testHelpers'
import { insertTable } from './insert'
import { addRowAfter, addColumnAfter, setCellAttrs, toggleHeaderRow, tableToText, textToTable, distributeColumns, isInTable } from './tables'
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
