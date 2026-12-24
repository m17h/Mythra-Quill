import { describe, expect, it } from 'vitest'
import type { Transaction } from 'prosemirror-state'
import { undoDepth } from 'prosemirror-history'
import { createEditorState } from '../model/state'
import { createDocument, sections } from '../model/document'
import { schema } from '../model/schema'
import { executeTool, type ToolContext } from '.'

const p = (text: string, style = 'Normal', marks: string[] = []) => schema.nodes.paragraph.create({ styleId: style }, schema.text(text, marks.map(m => schema.marks[m].create())))
function setup() {
  let state = createEditorState(createDocument([p('Alpha', 'Heading1'), p('phone 12 and 345'), p('Beta', 'Heading1'), p('bold words', 'Normal', ['bold'])]))
  const transactions: Transaction[] = []
  const ctx: ToolContext = { getState: () => state, dispatch: tr => { transactions.push(tr); state = state.apply(tr) }, replaceDocument: doc => { state = createEditorState(doc) }, layout: { pageCount: 1, pageOfPos: () => 1 } }
  const call = (name: string, args: unknown = {}) => { const r = executeTool(ctx, name, args); state.doc.check(); return r }
  const ids = () => (call('read_outline').items as { id: string }[]).map(i => i.id)
  const text = () => state.doc.textBetween(0, state.doc.content.size, '|').replace(/^\|+/, '')
  return { call, ids, text, transactions, state: () => state }
}

describe('outline_section', () => {
  it('moves, demotes and deletes sections, one undo step each', () => {
    const f = setup(), [a, b] = f.ids()
    f.call('outline_section', { action: 'move', heading: b, before: a })
    expect(f.text()).toBe('Beta|bold words|Alpha|phone 12 and 345')
    expect(undoDepth(f.state())).toBe(1)
    expect(f.call('outline_section', { action: 'demote', heading: a })).toMatchObject({ level: 2 })
    expect(f.call('outline_section', { action: 'set_level', heading: a, level: 3 })).toMatchObject({ level: 3 })
    expect(() => f.call('outline_section', { action: 'move', heading: b, before: a })).toThrow('cannot move there')
    f.call('outline_section', { action: 'delete', heading: a })
    expect(f.text()).toBe('Beta|bold words')
    f.call('undo')
    expect(f.text()).toContain('Alpha')
  })
  it('explains what is missing, and works in a batch', () => {
    const f = setup(), [a, b] = f.ids()
    expect(() => f.call('outline_section', { action: 'move', heading: a })).toThrow('before')
    expect(() => f.call('outline_section', { action: 'promote', heading: a })).toThrow('1 to 9')
    f.call('apply_operations', { operations: [{ tool: 'outline_section', args: { action: 'move', heading: a, before: null } }, { tool: 'outline_section', args: { action: 'demote', heading: b } }] })
    expect(f.text()).toBe('Beta|bold words|Alpha|phone 12 and 345')
    expect(undoDepth(f.state())).toBe(1)
  })
})

describe('advanced find for Claude', () => {
  it('finds by wildcards, codes and formatting with reusable anchors', () => {
    const f = setup()
    const found = f.call('search_text', { query: '[0-9]{2,}', wildcards: true }).items as { text: string; target: object }[]
    expect(found.map(i => i.text)).toEqual(['12', '345'])
    f.call('replace_text', { target: found[0].target, replacement: 'twelve' })
    expect(f.text()).toContain('phone twelve and')
    expect(f.call('search_text', { format: { bold: true } }).items).toMatchObject([{ text: 'bold words' }])
    expect(f.call('search_text', { format: { styleId: 'heading 1' } })).toMatchObject({ total: 2 })
    expect(() => f.call('search_text', {})).toThrow('query')
  })
  it('replaces with groups and formatting, literally unless codes are on', () => {
    const f = setup()
    expect(f.call('replace_text', { all: true, find: '([0-9])([0-9])>', wildcards: true, replacement: '\\2\\1' })).toEqual({ replaced: 2 })
    expect(f.text()).toContain('phone 21 and 354')
    f.call('replace_text', { all: true, find: 'phone', matchPrefix: true, replacement: 'tel^p' })
    expect(f.text()).toContain('tel^p 21')
    f.call('replace_text', { all: true, find: 'and', replacement: '', replacementFormat: { bold: true } })
    expect(f.call('search_text', { query: 'and', format: { bold: true } })).toMatchObject({ total: 1 })
    expect(() => f.call('replace_text', { find: 'and', wildcards: true, replacement: 'x' })).toThrow('all: true')
  })
  it('reaches headers and footers', () => {
    const f = setup(), section = sections(f.state().doc)[0].attrs.id
    f.call('headers_footers', { action: 'set', section, kind: 'headers', blocks: [{ type: 'paragraph', content: [{ type: 'text', text: 'Draft report' }] }] })
    expect(f.call('search_text', { query: 'draft', scope: 'headersFooters' }).items).toMatchObject([{ text: 'Draft', in: 'header', section }])
    f.call('replace_text', { all: true, find: 'draft', scope: 'everywhere', replacement: 'final' })
    expect(JSON.stringify(sections(f.state().doc)[0].attrs.headers)).toContain('final report')
  })
})
