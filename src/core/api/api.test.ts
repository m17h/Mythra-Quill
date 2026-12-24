import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { TextSelection, type Transaction } from 'prosemirror-state'
import { undo, redo, undoDepth } from 'prosemirror-history'
import { createEditorState, ORIGIN } from '../model/state'
import { createDocument, documentFromText, findBlockById, paragraphText, plainText } from '../model/document'
import { schema } from '../model/schema'
import type { NumberingDef } from '../model/numbering'
import { executeTool, toolNames, toolRegistry, isReadTool, type ToolContext } from '.'
import { resolveAnchor } from './addressing'
import { listChanges } from '../commands/trackChanges'

function setup(text = '') {
  let state = createEditorState(documentFromText(text))
  const transactions: Transaction[] = []
  const ctx: ToolContext = { getState: () => state, dispatch: tr => { transactions.push(tr); state = state.apply(tr) }, replaceDocument: doc => { state = createEditorState(doc) }, dirty: false, layout: { pageCount: 3, pageOfPos: () => 2 } }
  const call = (name: string, args: unknown = {}) => { const result = executeTool(ctx, name, args); state.doc.check(); return result }
  const first = () => state.doc.firstChild!.firstChild!.attrs.id as string
  const blocks = () => (call('read_blocks').blocks as { id: string; type: string; text?: string }[])
  return { ctx, call, first, blocks, state: () => state, transactions }
}

describe('tool registry and addressing', () => {
  it('registers only MCP-compatible object schemas with useful descriptions', () => {
    expect(toolNames.length).toBeGreaterThanOrEqual(29)
    for (const name of toolNames) { expect(toolRegistry[name].description.length).toBeGreaterThan(30); expect(toolRegistry[name].schema.shape).toBeDefined(); expect(z.toJSONSchema(toolRegistry[name].schema).type).toBe('object') }
    for (const name of ['read_outline', 'get_selection', 'search_text']) expect(isReadTool(name)).toBe(true)
    expect(isReadTool('comments', { action: 'list' })).toBe(true); expect(isReadTool('comments', { action: 'delete' })).toBe(false)
  })
  it('addresses exact text across runs, rejects ambiguity and validates offsets', () => {
    const { call, first, state } = setup('one two one')
    const block = first()
    expect(() => call('replace_text', { target: { block, find: 'one' }, replacement: 'X' })).toThrow('Ambiguous')
    call('format_text', { target: { block, start: 0, end: 2 }, marks: [{ type: 'bold' }] })
    call('replace_text', { target: { block, find: 'one', occurrence: 2 }, replacement: 'three' })
    expect(state().doc.textContent).toBe('one two three')
    expect(resolveAnchor(state().doc, { block, find: 'one' })).toMatchObject({ from: 2, to: 5 })
    for (const target of [{ block, start: 100 }, { block, find: 'absent' }, { block: 'missing' }, { block, find: 'one', start: 0 }]) expect(() => call('select_range', { target })).toThrow()
  })
  it('returns reusable search anchors and enforces a safe regex subset', () => {
    const { call, state } = setup('Hello hello hellos')
    const r = call('search_text', { query: 'hello', wholeWord: true, limit: 1 })
    expect(r.total).toBe(2); expect(r.nextOffset).toBe(1)
    const target = (r.items as { target: object }[])[0].target
    call('replace_text', { target, replacement: 'Bye' }); expect(state().doc.textContent).toBe('Bye hello hellos')
    expect(() => call('search_text', { query: '(a+)+$', regex: true })).toThrow('Unsafe')
  })
  it('does not split Unicode surrogate pairs', () => {
    const { call, first } = setup('a😀b')
    expect(() => call('replace_text', { target: { block: first(), start: 2 }, replacement: 'X' })).toThrow('Unicode')
  })
  it('supports explicit multi-paragraph offset anchors for formatting and comments', () => {
    const { call, blocks, state } = setup('first\nsecond'), ids = blocks().map(b => b.id)
    const target = { block: ids[0], start: 1, endBlock: ids[1], end: 3 }
    call('format_text', { target, marks: [{ type: 'italic' }] })
    call('comments', { action: 'add', target, text: 'Across paragraphs' })
    expect(state().doc.nodeAt(3)!.marks.some(m => m.type.name === 'italic')).toBe(true)
    expect(call('comments', { action: 'list' }).items).toMatchObject([{ quote: 'irstsec' }])
  })
  it('fails malformed tools, payloads, styles and unsafe resources without committing', () => {
    const { call, state, transactions, first } = setup('hello')
    const doc = state().doc
    expect(() => call('javascript', {})).toThrow('Unknown')
    expect(() => call('insert_paragraphs', { paragraphs: [{ text: 'x', style: 'missing' }] })).toThrow('style')
    expect(() => call('insert_content', { content: [{ type: 'image', src: 'https://evil/image.png' }] })).toThrow()
    expect(() => call('format_text', { target: { block: first() }, marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] })).toThrow('Links')
    expect(() => call('format_text', { target: { block: first() }, marks: [{ type: 'deletion' }] })).toThrow('formatting')
    expect(() => call('read_blocks', { limit: 5000 })).toThrow()
    expect(state().doc).toBe(doc); expect(transactions).toHaveLength(0)
  })
})

describe('single transaction and ownership', () => {
  it('commits each call as one Claude transaction and one undo step; redo restores it', () => {
    const { call, state, transactions } = setup()
    call('insert_paragraphs', { paragraphs: [{ text: 'One', style: 'Heading 1' }, { text: 'Two' }] })
    expect(transactions).toHaveLength(1); expect(transactions[0].getMeta(ORIGIN)).toBe('claude'); expect(undoDepth(state())).toBe(1)
    call('undo'); expect(plainText(state().doc)).toBe('')
    call('redo'); expect(plainText(state().doc)).toContain('One\nTwo')
  })
  it('never undoes user typing, and user typing never merges into the Claude undo event', () => {
    const { call, state, ctx } = setup('User')
    call('insert_paragraphs', { paragraphs: [{ text: 'Claude' }] })
    const p = (call('read_blocks').blocks as { id: string }[])[1]
    const found = findBlockById(state().doc, p.id)!
    ctx.dispatch(state().tr.insertText('!', found.pos + found.node.nodeSize - 1))
    expect(undoDepth(state())).toBe(2); expect(() => call('undo')).toThrow('not a Claude')
    undo(state(), ctx.dispatch); expect(state().doc.textContent).toBe('UserClaude')
    expect(() => call('redo')).toThrow('not a Claude')
  })
  it('guards history identity even after user undo/redo produces equal content', () => {
    const { call, state, ctx, first } = setup('hello')
    call('replace_text', { target: { block: first(), find: 'hello' }, replacement: 'bye' })
    undo(state(), ctx.dispatch); redo(state(), ctx.dispatch)
    expect(() => call('undo')).toThrow('not a Claude')
  })
  it('allows selection changes after a Claude edit but refuses edits from a replaced document', () => {
    const { call, first, ctx } = setup('hello')
    call('replace_text', { target: { block: first(), find: 'hello' }, replacement: 'bye' })
    call('select_range', { target: { block: first(), start: 0 } }); call('undo')
    ctx.replaceDocument(documentFromText('different'))
    expect(() => call('redo')).toThrow('not a Claude')
  })
  it('rolls back failed batches and rejects nontransactional members', () => {
    const { call, state, transactions } = setup('original'), doc = state().doc
    expect(() => call('apply_operations', { operations: [{ tool: 'insert_paragraphs', args: { paragraphs: [{ text: 'new' }] } }, { tool: 'delete_blocks', args: { ids: ['missing'] } }] })).toThrow('Block not found')
    expect(state().doc).toBe(doc); expect(transactions).toHaveLength(0)
    for (const tool of ['undo', 'redo', 'get_selection', 'get_document_overview', 'apply_operations', 'select_range', 'create_new_document']) {
      expect(() => call('apply_operations', { operations: [{ tool, args: tool === 'create_new_document' ? { confirmed: true } : tool === 'select_range' ? { target: { block: 'p' } } : tool === 'apply_operations' ? { operations: [{ tool: 'undo', args: {} }] } : {} }] })).toThrow('not allowed')
    }
  })
  it('atomically edits the evolving shared transaction and undoes the entire batch', () => {
    const { call, state, first, transactions } = setup('Hello world'), block = first()
    call('apply_operations', { operations: [
      { tool: 'replace_text', args: { target: { block, find: 'Hello' }, replacement: 'Goodbye' } },
      { tool: 'format_text', args: { target: { block, find: 'Goodbye' }, marks: [{ type: 'bold' }] } },
      { tool: 'format_paragraphs', args: { blocks: [block], style: 'Heading 2' } },
      { tool: 'set_metadata', args: { metadata: { title: 'Batch' } } }
    ] })
    expect(transactions).toHaveLength(1); expect(undoDepth(state())).toBe(1)
    expect(state().doc.nodeAt(2)!.marks[0].type.name).toBe('bold'); expect(state().doc.firstChild!.firstChild!.attrs.styleId).toBe('Heading2')
    call('undo'); expect(state().doc.textContent).toBe('Hello world'); expect(state().doc.attrs.metadata.title).toBe('')
  })
  it('protects unsaved nonempty documents, including objects and formatting-only content', () => {
    const { call, ctx, state } = setup('unsaved'); ctx.dirty = true
    expect(() => call('create_new_document', { confirmed: true })).toThrow('Save')
    expect(() => call('create_new_document', { confirmed: false })).toThrow()
    ctx.dirty = false; call('create_new_document', { confirmed: true }); expect(state().doc.textContent).toBe('')
  })
})

describe('bounded read tools', () => {
  it('never mutates for reads and paginates block/outline lists', () => {
    const { call, state, transactions } = setup('One\nTwo\nThree'), doc = state().doc
    const page = call('read_blocks', { offset: 1, limit: 1 })
    expect(page).toMatchObject({ total: 3, offset: 1, nextOffset: 2, blocks: [{ text: 'Two' }] })
    for (const tool of ['get_document_overview', 'get_selection', 'read_outline']) call(tool)
    for (const tool of ['comments', 'track_changes', 'notes', 'manage_styles']) call(tool, { action: 'list' })
    call('page_setup', { action: 'get' }); expect(transactions).toHaveLength(0); expect(state().doc).toBe(doc)
  })
  it('shows image alt/size, never base64, including nested JSON', () => {
    const { call, ctx } = setup()
    const src = 'data:image/png;base64,' + 'A'.repeat(3000)
    call('insert_content', { content: [{ type: 'image', src, alt: 'A diagram', width: 100, height: 50 }] })
    const section = ctx.getState().doc.firstChild!.attrs.id
    call('headers_footers', { action: 'set', section, kind: 'headers', blocks: [{ type: 'paragraph', content: [{ type: 'image', attrs: { src, alt: 'Header' } }] }] })
    const output = JSON.stringify([call('read_blocks', { formatting: true }), call('get_document_overview'), call('headers_footers', { action: 'get', section, kind: 'headers' })])
    expect(output).not.toContain('AAAAA'); expect(output).toContain('A diagram'); expect(output).toContain('dataCharacters')
  })
  it('provides continuation offsets for long text and bounds nested output', () => {
    const { call } = setup('x'.repeat(20000))
    const r = call('read_blocks', { textLimit: 1000 })
    expect(r.blocks).toMatchObject([{ textLength: 20000, nextTextOffset: 1000 }]); expect(JSON.stringify(r).length).toBeLessThan(5000)
    expect(call('read_blocks', { textOffset: 19500, textLimit: 1000 }).blocks).toMatchObject([{ text: 'x'.repeat(500), nextTextOffset: null }])
  })
})

describe('document features through tools', () => {
  it('creates native rich content, lists, markdown and tables', () => {
    const { call, state } = setup()
    call('insert_content', { content: [{ type: 'paragraph', runs: [{ text: 'Bold', bold: true }, { text: ' link', link: 'https://example.com' }], list: 'ordered', level: 1 }, { type: 'table', rows: 1, cols: 2, cells: [['A', 'B']], header: true }] })
    expect(state().doc.textContent).toContain('Bold linkAB')
    call('insert_content', { markdown: '# Heading\n\n- **One**\n- Two' })
    expect(call('read_outline').items).toMatchObject([{ text: 'Heading', level: 1 }])
    expect(state().doc.attrs.numbering.some((n: NumberingDef) => n.id.startsWith('num-'))).toBe(true)
    expect(() => call('insert_content', { markdown: '![x](https://evil/x.png)' })).toThrow('Images')
  })
  it('edits and restructures tables with logical coordinates including merge/split', () => {
    const { call, first, state } = setup()
    const result = call('table_operation', { action: 'create', rows: 2, cols: 2, target: { block: first(), start: 0 } }), table = result.id as string
    call('table_operation', { action: 'set_cell', table, row: 0, col: 1, text: 'Cell' })
    call('table_operation', { action: 'header_row', table })
    call('table_operation', { action: 'add_row_after', table, row: 1 })
    call('table_operation', { action: 'add_column_after', table, col: 1 })
    expect(call('table_operation', { action: 'read', table }).total).toBe(3)
    call('table_operation', { action: 'merge', table, row: 0, col: 0, endRow: 0, endCol: 1 })
    call('table_operation', { action: 'split', table, row: 0, col: 0 })
    call('table_operation', { action: 'cell_attrs', table, attrs: { background: '#ffeeee', colwidth: [120] } })
    expect(() => call('table_operation', { action: 'set_cell', table, row: 20 })).toThrow('bounds')
    expect(state().doc.textContent).toContain('Cell')
  })
  it('creates styles, formats paragraphs/lists, changes case and preserves paragraph identity', () => {
    const { call, first, state } = setup('hello world'), id = first()
    call('manage_styles', { action: 'create', definition: { id: 'Custom', name: 'Custom', type: 'paragraph', basedOn: 'Normal', run: { fontSize: 15 } } })
    call('format_paragraphs', { blocks: [id], style: 'Custom', attrs: { align: 'center' }, list: 'ordered', level: 1, restart: 4 })
    call('change_case', { target: { block: id }, mode: 'title' }); expect(state().doc.textContent).toBe('Hello World')
    call('edit_block', { block: id, text: 'Rewritten' }); expect(first()).toBe(id); expect(state().doc.firstChild!.firstChild!.attrs.align).toBe('center')
    call('manage_styles', { action: 'delete', id: 'Custom' }); expect(state().doc.firstChild!.firstChild!.attrs.styleId).toBe('Normal')
  })
  it('sets the proofing language, turns checks off and reads statistics', () => {
    const { call, first, state } = setup('Bonjour tout le monde. Hello there.'), block = first()
    const marks = () => { const out: unknown[] = []; state().doc.descendants(n => { const m = n.marks.find(m => m.type.name === 'proofing'); if (m) out.push([n.text, m.attrs.lang, m.attrs.noProof]) }); return out }
    call('proofing', { action: 'set_language', language: 'fr-FR', target: { block, find: 'Bonjour tout le monde.' } })
    call('proofing', { action: 'no_proofing', target: { block, find: 'there' } })
    expect(marks()).toEqual([['Bonjour tout le monde.', 'fr-FR', false], ['there', null, true]])
    call('undo'); expect(marks()).toHaveLength(1)
    call('proofing', { action: 'set_language', language: 'fr-FR' }); expect(marks()).toEqual([]); expect(state().doc.attrs.settings.language).toBe('fr-FR')
    expect(call('proofing', { action: 'statistics' })).toMatchObject({ language: 'fr-FR', words: 6, sentences: 2, readingEase: null })
    expect(() => call('proofing', { action: 'set_language', language: '<x>' })).toThrow()
    expect(() => call('proofing', { action: 'no_proofing' })).toThrow('target required')
  })
  it('roundtrips comments, threaded replies, notes and native objects', () => {
    const { call, first } = setup('Hello world'), target = { block: first(), find: 'Hello' }
    const comment = call('comments', { action: 'add', target, text: 'Review' }).id
    call('comments', { action: 'reply', id: comment, text: 'Done' }); call('comments', { action: 'resolve', id: comment })
    expect(call('comments', { action: 'list' }).items).toMatchObject([{ def: { resolved: true }, replies: [{ text: 'Done' }] }])
    call('comments', { action: 'delete', id: comment }); expect(call('comments', { action: 'list' }).total).toBe(0)
    const end = { block: first(), start: 11 }
    const note = call('notes', { action: 'insert', target: end, text: 'Footnote' }).id
    call('notes', { action: 'edit', id: note, text: 'New note' }); call('notes', { action: 'convert', kind: 'footnote', to: 'endnote' })
    expect(call('notes', { action: 'list' }).items).toMatchObject([{ kind: 'endnote', text: 'New note' }])
    for (const type of ['shape', 'chart', 'equation']) call('insert_object', { target: { block: first(), start: 0 }, type })
  })
  it('tracks Claude edits and groups the appended revisions into one undo step', () => {
    const { call, state, first, transactions } = setup('Hello world')
    call('track_changes', { action: 'enable' }); const depth = undoDepth(state())
    call('replace_text', { target: { block: first(), find: 'Hello' }, replacement: 'Goodbye' })
    expect(listChanges(state().doc).map(c => c.author)).toEqual(['Claude', 'Claude'])
    expect(undoDepth(state())).toBe(depth + 1); expect(transactions).toHaveLength(2)
    call('undo'); expect(state().doc.textContent).toBe('Hello world'); expect(listChanges(state().doc)).toEqual([])
    call('redo'); call('track_changes', { action: 'reject', all: true }); expect(plainText(state().doc)).toBe('Hello world')
  })
  it('tracks edits enabled earlier in the same atomic batch and separates later user typing', () => {
    const { call, first, state, ctx } = setup('hello')
    call('apply_operations', { operations: [{ tool: 'track_changes', args: { action: 'enable' } }, { tool: 'replace_text', args: { target: { block: first(), find: 'hello' }, replacement: 'bye' } }] })
    expect(listChanges(state().doc)).toHaveLength(2); expect(undoDepth(state())).toBe(1)
    ctx.dispatch(state().tr.insertText('!', 2)); expect(undoDepth(state())).toBe(2)
    expect(() => call('undo')).toThrow('not a Claude')
  })
  it('rejects malformed geometry, native objects and protected structural attrs without committing', () => {
    const { call, first, state } = setup('hello'), doc = state().doc
    const section = doc.firstChild!.attrs.id
    expect(() => call('page_setup', { action: 'set', section, attrs: { columns: { count: 0 } } })).toThrow('columns')
    expect(() => call('page_setup', { action: 'set', section, attrs: { margins: { left: -1 } } })).toThrow('margin')
    expect(() => call('insert_object', { type: 'chart', target: { block: first(), start: 0 }, options: { series: 'wrong' } })).toThrow('chart')
    expect(() => call('insert_object', { type: 'shape', target: { block: first(), start: 0 }, options: { width: -2 } })).toThrow('positive')
    expect(() => call('manage_styles', { action: 'numbering', numbering: { id: 'bad', kind: 'ordered', levels: 'invalid' } })).toThrow('Numbering')
    expect(state().doc).toBe(doc)
  })
  it('supports page setup, native page fields, bookmarks, captions and TOC targets', () => {
    const { call, first, state } = setup('Heading\nBody'), id = first()
    call('format_paragraphs', { blocks: [id], style: 'Heading 1' })
    const section = state().doc.firstChild!.attrs.id
    call('page_setup', { action: 'set', section, orientation: 'landscape', preset: 'narrow', attrs: { columns: { count: 2 } } })
    expect(state().doc.firstChild!.attrs).toMatchObject({ pageWidth: 792, pageHeight: 612, margins: { left: 36 }, columns: { count: 2, space: 36 } })
    call('fields_and_toc', { action: 'bookmark', target: { block: id, start: 0 }, name: 'intro' })
    call('fields_and_toc', { action: 'cross_reference', target: { block: id, start: 0 }, name: 'intro', text: 'Introduction' })
    call('fields_and_toc', { action: 'toc', target: { block: id, start: 0 } }); call('fields_and_toc', { action: 'update_toc' })
    const blocks = call('read_blocks').blocks as { type: string; attrs: { entries: unknown[] } }[]
    expect(blocks.find(b => b.type === 'toc')!.attrs.entries).toMatchObject([{ target: id, page: 2 }])
  })
})

