import { describe, expect, it } from 'vitest'
import { undo } from 'prosemirror-history'
import type { Node as PMNode } from 'prosemirror-model'
import type { Transaction } from 'prosemirror-state'
import { createEditorState } from '../model/state'
import { documentFromText, plainText } from '../model/document'
import { recipientsFromObjects } from '../mailmerge'
import { setMarkedFinal, startProtection } from '../protection'
import { executeTool, type ToolContext } from '.'

function setup(text = '') {
  let state = createEditorState(documentFromText(text)); const transactions: Transaction[] = [], opened: { doc: PMNode; records: number }[] = []
  const ctx: ToolContext = { getState: () => state, dispatch: tr => { transactions.push(tr); state = state.apply(tr) }, replaceDocument: () => undefined, merge: { openMerged: (doc, records) => { opened.push({ doc, records }) } } }
  return { ctx, call: (name: string, args: unknown = {}) => executeTool(ctx, name, args) as Record<string, any>, state: () => state, set: (s: typeof state) => { state = s }, transactions, opened, block: () => state.doc.firstChild!.firstChild!.attrs.id as string }
}
describe('content control tools', () => {
  it('creates, lists and fills several controls in one undo step', () => {
    const t = setup('Name: '), target = { block: t.block(), start: 6, end: 6 }
    t.call('content_controls', { action: 'create', type: 'text', title: 'Name', target })
    t.call('content_controls', { action: 'create', type: 'dropdown', tag: 'colour', items: ['Red', 'Blue'], target })
    expect(t.call('content_controls', { action: 'list' }).controls.map((c: { type: string }) => c.type)).toEqual(['dropdown', 'text'])
    const before = t.transactions.length
    expect(t.call('content_controls', { action: 'fill', values: [{ control: 'Name', value: 'Ada' }, { control: 'colour', value: 'blue' }] }).filled).toEqual([{ control: 'Name', value: 'Ada' }, { control: 'colour', value: 'Blue' }])
    expect(t.transactions.length).toBe(before + 1); expect(plainText(t.state().doc)).toBe('Name: BlueAda')
    undo(t.state(), tr => t.set(t.state().apply(tr))); expect(plainText(t.state().doc)).toBe('Name: ')
    expect(() => t.call('content_controls', { action: 'fill', id: 'Name' })).toThrow(/values/); expect(() => t.call('content_controls', { action: 'fill', id: 'nope', value: 'x' })).toThrow(/No content control/)
    t.call('content_controls', { action: 'properties', id: 'Name', title: 'Full name', locked: true }); expect(() => t.call('content_controls', { action: 'remove', id: 'Full name' })).toThrow(/locked/)
  })
})
describe('mail merge tools', () => {
  it('inserts fields, previews and merges rows into a new window', () => {
    const t = setup('Dear \nBye'), rows = [{ 'First Name': 'Ada', City: 'Paris' }, { 'First Name': 'Alan', City: 'London' }]
    expect(() => t.call('mail_merge', { action: 'preview', rows })).toThrow(/no merge fields/)
    t.call('mail_merge', { action: 'insert_field', field: 'First Name', target: { block: t.block(), start: 5, end: 5 } })
    t.call('mail_merge', { action: 'insert_field', kind: 'if', condition: { field: 'City', op: '=', value: 'Paris' }, then: ' (FR)', else: '', target: { block: t.block(), start: 6, end: 6 } })
    const text = plainText(t.state().doc)
    expect(t.call('mail_merge', { action: 'preview', rows, record: 2 }).text).toBe('Dear Alan\nBye')
    expect(t.call('mail_merge', { action: 'merge', rows }).records).toBe(2)
    expect(plainText(t.opened[0].doc)).toBe('Dear Ada (FR)\nBye\nDear Alan\nBye'); expect(plainText(t.state().doc)).toBe(text)
    expect(() => t.call('mail_merge', { action: 'preview' })).toThrow(/No recipient list/)
    t.ctx.merge!.recipients = () => ({ list: recipientsFromObjects(rows), name: 'people.csv', kind: 'letters' })
    expect(t.call('mail_merge', { action: 'status' })).toMatchObject({ fieldsUsed: ['First_Name', 'City'], recipients: { records: 2, fields: ['First Name', 'City'], unknownFields: [] } })
  })
})
describe('restricted documents', () => {
  it('tells tools why nothing changed', () => {
    const t = setup('Hello'), block = t.block()
    t.call('content_controls', { action: 'create', type: 'text', title: 'Name' })
    startProtection({ mode: 'forms' })(t.state(), tr => t.set(t.state().apply(tr)))
    const doc = t.state().doc
    expect(() => t.call('edit_block', { block, text: 'x' })).toThrow(/only fill in its forms.*No changes were made/); expect(() => t.call('undo')).toThrow()
    expect(t.state().doc).toBe(doc)
    expect(t.call('content_controls', { action: 'fill', id: 'Name', value: 'Ada' }).filled).toHaveLength(1)
    expect(t.call('get_document_overview').settings.protection).toEqual({ mode: 'forms' })
    const f = setup('Hello'); setMarkedFinal(true)(f.state(), tr => f.set(f.state().apply(tr)))
    expect(() => f.call('insert_paragraphs', { paragraphs: [{ text: 'x' }] })).toThrow(/marked as final/)
  })
})
