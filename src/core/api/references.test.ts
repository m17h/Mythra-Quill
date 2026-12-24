import { describe, expect, it } from 'vitest'
import type { Transaction } from 'prosemirror-state'
import { undo, undoDepth } from 'prosemirror-history'
import { createEditorState } from '../model/state'
import { documentFromText } from '../model/document'
import { exportHtml, exportMarkdown, exportText } from '../io'
import { executeTool, isReadTool, type ToolContext } from '.'

function setup(text: string) {
  let state = createEditorState(documentFromText(text)); const trs: Transaction[] = []
  const ctx: ToolContext = { getState: () => state, dispatch: tr => { trs.push(tr); state = state.apply(tr) }, replaceDocument: doc => { state = createEditorState(doc) }, dirty: false, layout: { pageCount: 2, pageOfPos: () => 2, displayPageOfPos: () => '2' } as unknown as ToolContext['layout'] }
  // The registered tool result is loosely typed; tests read it as plain JSON.
  const call = (args: unknown, name = 'references') => { const r = executeTool(ctx, name, args); state.doc.check(); return r as Record<string, any> }
  const ids = () => (call({}, 'read_blocks').blocks as { id: string }[]).map(b => b.id)
  return { call, ids, trs, state: () => state, undo: () => undo(state, tr => { state = state.apply(tr) }) }
}
const BIB = '@book{Smi20, author={Smith, John}, title={Rivers}, year={2020}, publisher={Norton}}\n@article{Jon19, author={Jones, Ann}, title={Lakes}, journal={Water}, year={2019}, volume={3}, pages={1--9}}'

describe('references tool', () => {
  it('imports sources, cites them without replacing text and builds a bibliography', () => {
    const { call, ids, state } = setup('Water flows\nEnd')
    expect(isReadTool('references', { action: 'list' })).toBe(true); expect(isReadTool('references', { action: 'cite' })).toBe(false)
    expect(call({ action: 'import_sources', data: BIB }).tags).toEqual(['Smi20', 'Jon19'])
    const [first, end] = ids(), depth = undoDepth(state())
    expect(call({ action: 'cite', target: { block: first }, citations: [{ tag: 'Smi20', pages: '12' }] }).text).toBe('(Smith, 2020, p. 12)')
    expect(undoDepth(state())).toBe(depth + 1)
    expect(call({ action: 'bibliography', target: { block: end } })).toMatchObject({ entries: 2 })
    expect(exportText(state().doc)).toContain('Water flows (Smith, 2020, p. 12)')
    call({ action: 'edit_citation', citation: 0, citations: [{ tag: 'Jon19' }] })
    let list = call({ action: 'list' }); expect(list.citations).toMatchObject([{ index: 0, inNote: false, text: '(Jones, 2019)' }]); expect(list.sources).toHaveLength(2)
    call({ action: 'update_source', tags: ['Jon19'], sources: [{ type: 'Book', authors: [{ last: 'Jonas' }], title: 'Lakes', year: '2019' }] })
    call({ action: 'set_style', style: 'mla' }); list = call({ action: 'list' }); expect(list.citations[0].text).toBe('(Jonas)')
    expect(call({}, 'get_document_overview').settings.bibliography).toEqual({ style: 'mla', sources: 2 })
    expect(() => call({ action: 'delete_sources', tags: ['Jon19'] })).toThrow(/cited/); call({ action: 'delete_sources', tags: ['Smi20'] })
    expect(call({ action: 'list' }).sources).toHaveLength(1)
    call({ action: 'edit_citation', citation: 0, citations: [] }); expect(call({ action: 'list' }).citations).toEqual([])
  })
  it('refuses bad input without changing the document', () => {
    const { call, ids, trs } = setup('Text')
    const target = { block: ids()[0] }, n = trs.length
    for (const a of [{ action: 'cite', target, citations: [{ tag: 'None' }] }, { action: 'import_sources', data: 'nothing' }, { action: 'edit_citation', citation: 3, citations: [] }, { action: 'formula', target, expression: '1+1' }, { action: 'set_style' }, { action: 'mark_index_entry', entry: ['x'] }]) expect(() => call(a)).toThrow()
    expect(trs).toHaveLength(n)
  })
  it('lists citations in notes and points to the notes tool for them', () => {
    const { call, ids } = setup('Water'); call({ action: 'import_sources', data: BIB }); call({ action: 'set_style', style: 'chicago-notes' })
    call({ action: 'cite', target: { block: ids()[0] }, citations: [{ tag: 'Smi20' }] })
    expect(call({ action: 'list' }).citations).toMatchObject([{ inNote: true }]); expect(() => call({ action: 'edit_citation', citation: 0, citations: [] })).toThrow(/notes tool/)
  })
  it('marks and builds an index, a table of figures and contents', () => {
    const { call, ids, state } = setup('Rivers and rivers\nRivers again\nEnd'), id = ids()
    expect(call({ action: 'mark_index_entry', entry: ['Water', 'rivers'], markAll: 'Rivers' }).marked).toBe(2)
    expect(call({ action: 'mark_index_entry', entry: ['End'], target: { block: id[2] } }).marked).toBe(1)
    call({ action: 'caption', label: 'Map', text: 'The delta', target: { block: id[1] } }, 'fields_and_toc')
    expect(call({ action: 'table_of_figures', label: 'Map', target: { block: id[2] } })).toMatchObject({ entries: 1 })
    expect(call({ action: 'index', target: { block: id[2] } }).entries).toBeGreaterThan(1)
    expect(call({ action: 'contents', levels: 2, heading: 'In this report', target: { block: id[2] } }).id).toBeTruthy()
    const l = call({ action: 'list' }); expect(l.lists.map((x: { kind: string }) => x.kind).sort()).toEqual(['figures', 'index', 'toc']); expect(l.captionLabels).toContain('Map'); expect(l.indexEntries).toHaveLength(3)
    expect(exportText(state().doc)).toMatch(/Map 1.*The delta\t2/); expect(exportText(state().doc)).not.toContain('XE'); call({ action: 'update_all' })
  })
  it('adds a table formula in one undo step', () => {
    const { call, state, undo } = setup('Table')
    call({ content: [{ type: 'table', rows: 3, cols: 1, cells: [['1200.5'], ['10'], ['']] }] }, 'insert_content')
    const cells: string[] = []; state().doc.descendants(n => { if (n.type.name === 'table_cell') cells.push(n.firstChild!.attrs.id); return true })
    expect(call({ action: 'formula', target: { block: cells[2] }, expression: 'SUM(ABOVE)', numberFormat: '#,##0.00' })).toEqual({ cell: 'A3', result: '1,210.50' })
    undo(); expect(exportText(state().doc)).not.toContain('1,210.50')
  })
  it('keeps lists and citation italics in Markdown, text and HTML', () => {
    const { call, ids, state } = setup('Water\nEnd'); call({ action: 'import_sources', data: BIB }); call({ action: 'set_style', style: 'chicago-notes' }); call({ action: 'set_style', style: 'apa' })
    call({ action: 'bibliography', target: { block: ids()[1] } })
    expect(exportMarkdown(state().doc)).toContain('Smith, J. (2020). *Rivers*. Norton.'); expect(exportText(state().doc)).toContain('Smith, J. (2020). Rivers. Norton.'); expect(exportHtml(state().doc)).toContain('<em>Rivers</em>')
  })
})
