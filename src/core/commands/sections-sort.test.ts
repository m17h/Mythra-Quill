import { describe, expect, it } from 'vitest'
import { undo, undoDepth } from 'prosemirror-history'
import { at, run, setup } from './testHelpers'
import { setColumns, setLineNumbers, setSectionVAlign, suppressLineNumbers } from './sections'
import { insertColumnBreak, createTable } from './insert'
import { sortParagraphs, sortTable } from './sort'
import { createEditorState } from '../model/state'
import { createDocument, plainText, sections } from '../model/document'
import { schema } from '../model/schema'
const lineNumbers = { countBy: 5, start: 1, distance: 18, restart: 'newPage' as const }
describe('section operations', () => {
  it.each(['one', 'two', 'three', 'left', 'right'] as const)('applies %s columns', preset => {
    const s = run(setup(), setColumns(preset)), c = sections(s.doc)[0].attrs.columns
    expect(c.count).toBe(preset === 'one' ? 1 : preset === 'three' ? 3 : 2)
    if (preset === 'left' || preset === 'right') { expect(c.equalWidth).toBe(false); expect(c.cols).toHaveLength(2); expect(c.cols![0].width < c.cols![1].width).toBe(preset === 'left') }
  })
  it('applies unequal columns and continuous from-here setup in one undo step', () => {
    let s = run(at(setup('abcdef'), 5), setColumns({ count: 2, space: 18, separator: true, equalWidth: false, cols: [{ width: 120, space: 18 }, { width: 330, space: 0 }] }, 'from_here'))
    expect(sections(s.doc)).toHaveLength(2); expect(sections(s.doc)[1].attrs).toMatchObject({ breakType: 'continuous', columns: { equalWidth: false } })
    expect(plainText(s.doc)).toBe('abc\ndef'); expect(undoDepth(s)).toBe(1)
    s = run(s, undo); expect(sections(s.doc)).toHaveLength(1); expect(plainText(s.doc)).toBe('abcdef')
  })
  it('line numbers, suppression, vertical alignment and column breaks', () => {
    let s = run(setup('a\nb'), setLineNumbers(lineNumbers)); s = run(s, setSectionVAlign('center'))
    expect(sections(s.doc)[0].attrs).toMatchObject({ lineNumbers, vAlign: 'center' })
    s = run(at(s, 2, 6), suppressLineNumbers(true)); s.doc.firstChild!.forEach(p => expect(p.attrs.suppressLineNumbers).toBe(true))
    s = run(at(s, 2), insertColumnBreak()); expect(s.doc.nodeAt(2)!.attrs.type).toBe('column')
    s = run(s, setLineNumbers(null)); expect(sections(s.doc)[0].attrs.lineNumbers).toBeNull()
  })
  it('rejects invalid setup without dispatch and refuses a from-here break in table cells', () => {
    const s = setup()
    expect(() => setColumns({ count: 2, space: 10, separator: false, equalWidth: false, cols: [{ width: -2, space: 0 }] })(s)).toThrow('Unequal')
    expect(() => setLineNumbers({ ...lineNumbers, countBy: 0 })(s)).toThrow('line numbering')
    const t = createEditorState(createDocument([createTable(1, 1)])); expect(setColumns('two', 'from_here')(at(t, 5))).toBe(false)
  })
})
describe('sorting', () => {
  it('stably sorts text and preserves marks, ids and optional header', () => {
    let s = setup('Header\nb\nA\na'); s = at(s, 2, s.doc.content.size - 2)
    const ids = new Map<string, string>(); s.doc.firstChild!.forEach(p => ids.set(p.textContent, p.attrs.id))
    s = run(s, sortParagraphs({ by: 'text', order: 'asc', ignoreHeaderRow: true }))
    expect(plainText(s.doc)).toBe('Header\nA\na\nb'); s.doc.firstChild!.forEach(p => expect(p.attrs.id).toBe(ids.get(p.textContent)))
    s = run(s, undo); expect(plainText(s.doc)).toBe('Header\nb\nA\na')
  })
  it('sorts numbers and ISO dates with invalid values last', () => {
    let s = at(setup('10\n2\n30\ninvalid'), 2, 22)
    s = run(s, sortParagraphs({ by: 'number', order: 'desc' })); expect(plainText(s.doc)).toBe('30\n10\n2\ninvalid')
    s = setup('2026-01-01\n2024-02-03\nbad'); s = at(s, 2, s.doc.content.size - 2)
    s = run(s, sortParagraphs({ by: 'date', order: 'asc' })); expect(plainText(s.doc)).toBe('2024-02-03\n2026-01-01\nbad')
  })
  it('supports multi-key table sort, header preservation and rejects merged cells', () => {
    const row = (a: string, b: string) => schema.nodes.table_row.create(null, [a, b].map(text => schema.nodes.table_cell.create(null, schema.nodes.paragraph.create(null, schema.text(text)))))
    const table = schema.nodes.table.create({ id: 'table' }, [row('Name', 'Qty'), row('b', '2'), row('a', '10'), row('a', '3')])
    let s = at(createEditorState(createDocument([table])), 5)
    s = run(s, sortTable({ keys: [{ column: 0, type: 'text', order: 'asc' }, { column: 1, type: 'number', order: 'desc' }], hasHeader: true }))
    const t = s.doc.firstChild!.firstChild!; expect([0, 1, 2, 3].map(i => t.child(i).textContent)).toEqual(['NameQty', 'a10', 'a3', 'b2'])
    expect(() => sortTable({ keys: [{ column: 3, type: 'text', order: 'asc' }], hasHeader: false })(s)).toThrow('columns')
    s = s.apply(s.tr.setNodeAttribute(3, 'colspan', 2)); expect(() => sortTable({ keys: [{ column: 0, type: 'text', order: 'asc' }], hasHeader: false })(s)).toThrow('Unmerge')
  })
})
