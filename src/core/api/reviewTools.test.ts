import { describe, expect, it } from 'vitest'
import { createEditorState } from '../model/state'
import { documentFromText } from '../model/document'
import { acceptAllChanges, listChanges } from '../commands/trackChanges'
import { executeTool, isReadTool, type ToolContext } from '.'

function setup(text: string) {
  let state = createEditorState(documentFromText(text)), transactions = 0
  const ctx: ToolContext = { getState: () => state, dispatch: tr => { transactions++; state = state.apply(tr) }, replaceDocument: () => {}, dirty: false }
  const call = (name: string, args: unknown): Record<string, unknown> => { const r = executeTool(ctx, name, args); state.doc.check(); return r }
  return { ctx, call, state: () => state, count: () => transactions, block: () => state.doc.child(0).child(0).attrs.id as string, accept: () => { acceptAllChanges(state, tr => { state = state.apply(tr) }) } }
}
describe('review tools for the agent', () => {
  it('propose_edit is always tracked as Claude and is one transaction', () => {
    const t = setup('We has a plan.')
    t.call('propose_edit', { target: { block: t.block() }, text: 'We have a clear plan.' })
    expect(t.count()).toBe(1)
    const changes = listChanges(t.state().doc); expect(changes.length).toBeGreaterThan(0); expect(changes.every(c => c.author === 'Claude')).toBe(true)
    t.accept(); expect(t.state().doc.textContent).toBe('We have a clear plan.')
  })
  it('accessibility checks without changing anything and fixes by rule', () => {
    const t = setup('Plan\n\n\n\nText'); expect(isReadTool('accessibility', { action: 'check' })).toBe(true); expect(isReadTool('accessibility', { action: 'fix' })).toBe(false)
    expect(JSON.stringify(t.call('accessibility', { action: 'check' }))).toContain('blankParagraphs'); expect(t.count()).toBe(0)
    t.call('accessibility', { action: 'fix', rule: 'blankParagraphs' }); expect(t.count()).toBe(1)
    expect(JSON.stringify(t.call('accessibility', { action: 'check' }))).not.toContain('blankParagraphs')
    expect(() => t.call('accessibility', { action: 'fix' })).toThrow(/ids or rule/)
  })
  it('compare_document reads only documents it was given', () => {
    const t = setup('The new text'); t.ctx.documents = { 'draft.docx': documentFromText('The old text') }
    const r = JSON.stringify(t.call('compare_document', { with: 'draft.docx' })); expect(r).toContain('old'); expect(r).toContain('new'); expect(t.count()).toBe(0)
    expect(() => t.call('compare_document', { with: 'C:/secret.docx' })).toThrow()
    expect(() => t.call('compare_document', {})).toThrow()
  })
})
