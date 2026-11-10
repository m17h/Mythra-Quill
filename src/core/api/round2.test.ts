import { describe, expect, it } from 'vitest'
import { undoDepth } from 'prosemirror-history'
import type { Transaction } from 'prosemirror-state'
import { executeTool, toolRegistry, type ToolContext } from '.'
import { createEditorState } from '../model/state'
import { documentFromText, plainText, sections } from '../model/document'
import { listChanges } from '../commands/trackChanges'
import { formattingAt } from '../commands/query'
function fixture(text = 'Alpha\nBeta') {
  let state = createEditorState(documentFromText(text)), dispatches = 0
  const ctx: ToolContext = { getState: () => state, dispatch: (tr: Transaction) => { dispatches++; state = state.apply(tr) }, replaceDocument: () => { throw new Error('Not used') }, filePath: 'C:\\Docs\\Report.docx', layout: { pageCount: 9, pageOfPos: () => 4, displayPageOfPos: () => 'iv' } }
  const call = (name: string, args: unknown = {}) => executeTool(ctx, name, args)
  const ids = () => { const out: string[] = []; state.doc.firstChild!.forEach(n => out.push(n.attrs.id)); return out }
  return { ctx, call, ids, state: () => state, dispatches: () => dispatches }
}
describe('round 2 tool contracts', () => {
  it('tracks Claude run/paragraph formatting, list descriptions, author/range filters and one-step undo', () => {
    const f = fixture('Alpha\nBeta'), [a, b] = f.ids()
    f.call('track_changes', { action: 'enable' })
    f.call('apply_operations', { operations: [{ tool: 'format_text', args: { target: { block: a }, marks: [{ type: 'bold' }, { type: 'font_family', attrs: { name: 'Arial' } }] } }, { tool: 'format_paragraphs', args: { blocks: [a], style: 'Heading 1', suppressLineNumbers: true, attrs: { align: 'right' } } }] })
    expect(undoDepth(f.state())).toBe(2)
    const changes = listChanges(f.state().doc)
    expect(changes.map(c => c.kind).sort()).toEqual(['format', 'paragraph_format'])
    expect(changes.every(c => c.author === 'Claude')).toBe(true)
    const listed = f.call('track_changes', { action: 'list', author: 'Claude', target: { block: a } })
    expect(listed.total).toBe(2)
    expect((listed.items as { description: string }[]).some(c => c.description.includes('Font: Arial'))).toBe(true)
    expect(f.call('track_changes', { action: 'list', author: 'User' }).total).toBe(0)
    f.call('track_changes', { action: 'reject', author: 'Claude', target: { block: a } })
    expect(listChanges(f.state().doc)).toEqual([]); expect(f.state().doc.firstChild!.firstChild!.attrs.styleId).toBe('Normal')
    expect(f.state().doc.nodeAt(2)!.marks).toEqual([])
    f.call('undo'); expect(listChanges(f.state().doc)).toHaveLength(2)
    f.call('track_changes', { action: 'accept', all: true }); expect(listChanges(f.state().doc)).toEqual([])
    expect(f.state().doc.firstChild!.firstChild!.attrs.suppressLineNumbers).toBe(true)
    expect(f.state().doc.firstChild!.child(1).attrs.id).toBe(b)
  })
  it('tracks inserted/deleted paragraphs and rows with by-id accept/reject, not just text', () => {
    const f = fixture('Original'), original = f.ids()[0]
    f.call('track_changes', { action: 'enable' })
    f.call('insert_paragraphs', { after: original, paragraphs: [{ text: 'New' }] })
    const change = listChanges(f.state().doc).find(c => c.kind === 'paragraph_insert')!
    expect(change).toBeDefined(); f.call('track_changes', { action: 'reject', id: change.id })
    expect(plainText(f.state().doc)).toBe('Original')
    f.call('delete_blocks', { ids: [original] }); expect(listChanges(f.state().doc).some(c => c.kind === 'paragraph_delete')).toBe(true)
    f.call('track_changes', { action: 'reject', all: true }); expect(plainText(f.state().doc)).toBe('Original')
    const inserted = f.call('insert_content', { content: [{ type: 'table', rows: 2, cols: 2 }] })
    const table = (inserted.ids as string[])[0]
    expect(listChanges(f.state().doc).filter(c => c.kind === 'row_insert')).toHaveLength(2)
    f.call('track_changes', { action: 'accept', all: true }); f.call('table_operation', { action: 'delete_row', table })
    const deleted = listChanges(f.state().doc).find(c => c.kind === 'row_delete')!
    expect(deleted.description).toBe('Deleted row'); f.call('track_changes', { action: 'reject', id: deleted.id })
    expect(listChanges(f.state().doc)).toEqual([])
  })
  it('page_setup supports unequal columns, lineNumbers, vAlign and from_here as one undo step', () => {
    const f = fixture('abcdef'), id = f.ids()[0]
    const lineNumbers = { countBy: 5, start: 1, distance: 18, restart: 'continuous' }
    f.call('page_setup', { action: 'set', target: { block: id, start: 3 }, scope: 'from_here', columns: { count: 2, space: 18, separator: true, equalWidth: false, cols: [{ width: 150, space: 18 }, { width: 300, space: 0 }] }, lineNumbers, vAlign: 'center' })
    expect(f.dispatches()).toBe(1); expect(undoDepth(f.state())).toBe(1)
    expect(sections(f.state().doc)).toHaveLength(2)
    expect(sections(f.state().doc)[1].attrs).toMatchObject({ columns: { equalWidth: false }, lineNumbers, vAlign: 'center', breakType: 'continuous' })
    f.call('undo'); expect(plainText(f.state().doc)).toBe('abcdef'); expect(sections(f.state().doc)).toHaveLength(1)
    f.call('page_setup', { action: 'set', columns: 'left' }); expect(sections(f.state().doc)[0].attrs.columns.equalWidth).toBe(false)
    const before = f.state().doc
    expect(() => f.call('page_setup', { action: 'set', columns: { count: 2, space: 18, separator: false, equalWidth: false, cols: [{ width: 5, space: 0 }] } })).toThrow('Unequal')
    expect(f.state().doc).toBe(before)
  })
  it('strict schemas reject unknown and protected keys, invalid suppression and malformed sort keys', () => {
    const f = fixture(), id = f.ids()[0]
    for (const args of [{ blocks: [id], attrs: { propRevision: { before: {} } } }, { blocks: [id], suppressLineNumbers: 'yes' }, { blocks: [id], attrs: { nonsense: 1 } }]) expect(() => f.call('format_paragraphs', args)).toThrow()
    expect(() => f.call('page_setup', { action: 'set', lineNumbers: { countBy: 0 } })).toThrow()
    expect(() => f.call('page_setup', { action: 'set', columns: 'two', extra: true })).toThrow()
    expect(toolRegistry.sort.schema.safeParse({ kind: 'table', keys: [{ column: -1, type: 'text', order: 'asc' }] }).success).toBe(false)
    expect(() => f.call('format_text', { target: { block: id }, marks: [{ type: 'run_off', attrs: { props: ['script'] } }] })).toThrow('run_off')
  })
  it('uses run_off for tool removal of inherited bold and records the formatting change', () => {
    const f = fixture('abc'), id = f.ids()[0]
    f.call('format_text', { target: { block: id }, marks: [{ type: 'char_style', attrs: { styleId: 'Strong' } }] })
    f.call('track_changes', { action: 'enable' }); f.call('format_text', { target: { block: id }, marks: [{ type: 'bold', remove: true }] })
    expect(formattingAt(f.state()).bold).toBe(false)
    expect(listChanges(f.state().doc).some(c => c.kind === 'format')).toBe(true)
    f.call('track_changes', { action: 'reject', all: true }); expect(formattingAt(f.state()).bold).toBe(true)
  })
  it('native bookmarks/REF/PAGEREF/captions recalculate and heading/caption/footnote reference options work', () => {
    const f = fixture('Alpha\nBeta'), [a, b] = f.ids()
    f.call('fields_and_toc', { action: 'bookmark', target: { block: a }, name: 'intro' })
    f.call('fields_and_toc', { action: 'cross_reference', target: { block: b, start: 0 }, name: 'intro' })
    f.call('fields_and_toc', { action: 'cross_reference', target: { block: b, start: 0 }, name: 'intro', reference: 'page' })
    f.call('fields_and_toc', { action: 'caption', target: { block: b }, label: 'Table', text: 'Results' })
    const depth = undoDepth(f.state()); f.call('fields_and_toc', { action: 'update_fields' }); expect(undoDepth(f.state())).toBe(depth)
    const results: string[] = []; f.state().doc.descendants(n => { if (n.type.name === 'field') results.push(n.attrs.result) }); expect(results).toContain('Alpha'); expect(results).toContain('iv'); expect(results).toContain('1')
    f.call('format_paragraphs', { blocks: [a], style: 'Heading 1' }); f.call('fields_and_toc', { action: 'toc', target: { block: b, start: 0 } }); f.call('fields_and_toc', { action: 'update_toc' })
    let entries: unknown; f.state().doc.descendants(n => { if (n.type.name === 'toc') entries = n.attrs.entries }); expect(entries).toMatchObject([{ page: 'iv' }])
  })
  it('sorts paragraphs and tables and preserves tracked formatting in a mixed atomic batch', () => {
    const f = fixture('10\n2\n30'), [a, , c] = f.ids()
    f.call('track_changes', { action: 'enable' })
    f.call('apply_operations', { operations: [{ tool: 'sort', args: { kind: 'paragraphs', target: { block: a, endBlock: c }, by: 'number', order: 'asc' } }, { tool: 'format_text', args: { target: { block: a }, marks: [{ type: 'bold' }] } }] })
    expect(plainText(f.state().doc)).toBe('2\n10\n30'); expect(listChanges(f.state().doc).some(c => c.kind === 'format')).toBe(true)
    f.call('undo'); expect(plainText(f.state().doc)).toBe('10\n2\n30')
    f.call('track_changes', { action: 'disable' })
    const result = f.call('insert_content', { content: [{ type: 'table', rows: 3, cols: 1, cells: [['Header'], ['b'], ['a']] }] })
    f.call('sort', { kind: 'table', table: (result.ids as string[])[0], hasHeader: true, keys: [{ column: 0, type: 'text', order: 'asc' }] })
    let text = ''; f.state().doc.descendants(n => { if (n.type.name === 'table') text = n.textContent }); expect(text).toBe('Headerab')
  })
})
