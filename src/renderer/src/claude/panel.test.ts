// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { TextSelection } from 'prosemirror-state'
import { documentFromText } from '@core/model/document'
import { createEditorState } from '@core/model/state'
import { addComment } from '@core/commands'
import { exportDocx } from '@core/io/docx/export'
import { asksForReview, reviewModeProblem } from './reviewMode'
import { needsMore, suggestPrompts } from './prompts'
import { documentChanges } from './changes'
import { attachedDocuments, attachFiles, clearAttachments, readAttachment, takeAttachments, useAttachments } from './attachments'
import type { ToolCard } from './chat'

const file = (name: string, data: string | Uint8Array, type = '') => { const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data; return { name, type, size: bytes.length, arrayBuffer: async () => bytes.slice().buffer as ArrayBuffer } }
const labels = (s: ReturnType<typeof suggestPrompts>) => s.map(x => x.label).join('|')

describe('review mode', () => {
  it('starts only from the user asking for a review', () => {
    for (const yes of ['Review this document', 'please proofread it', 'give me feedback', 'suggest some changes']) expect(asksForReview(yes), yes).toBe(true)
    for (const no of ['Write a performance review for Sam', 'Make the title bigger', 'Draft a book review']) expect(asksForReview(no), no).toBe(false)
  })
  it('refuses tools whose effect is not a suggestion, also inside a batch and when unknown', () => {
    expect(reviewModeProblem('propose_edit', {})).toBeNull(); expect(reviewModeProblem('comments', { action: 'add' })).toBeNull()
    for (const t of ['track_changes', 'page_setup', 'create_new_document', 'a_new_tool']) expect(reviewModeProblem(t, {}), t).toContain('Review mode')
    expect(reviewModeProblem('apply_operations', { operations: [{ tool: 'propose_edit', args: {} }, { tool: 'page_setup', args: {} }] })).toContain('page_setup')
    for (const action of ['merge', 'split', 'add_column_after', 'delete_column', 'header_row', 'distribute', 'cell_attrs']) expect(reviewModeProblem('table_operation', { action }), action).toContain(action)
    for (const action of ['set_cell', 'add_row_after', 'delete_row']) expect(reviewModeProblem('table_operation', { action }), action).toBeNull()
    expect(reviewModeProblem('format_text', { marks: [{ type: 'link' }] })).toContain('link'); expect(reviewModeProblem('format_text', { marks: [{ type: 'bold' }] })).toBeNull()
  })
})
describe('suggested prompts', () => {
  it('fit the document', () => {
    const empty = suggestPrompts(createEditorState(documentFromText(''))); expect(labels(empty)).toContain('Draft a letter'); expect(empty.some(needsMore)).toBe(true)
    let s = createEditorState(documentFromText('Some words here. '.repeat(20))); expect(labels(suggestPrompts(s))).toMatch(/Review this document.*Continue writing/)
    s = s.apply(s.tr.setSelection(TextSelection.create(s.doc, 2, 12))); addComment('Why?', 'A')(s, tr => { s = s.apply(tr) })
    expect(labels(suggestPrompts(s, { changes: 2 }))).toMatch(/what I selected.*open comment.*tracked changes/); expect(suggestPrompts(s, { changes: 2, attachments: 1 })).toHaveLength(5)
  })
})
describe('what a reply changed', () => {
  it('lists finished changes once, with the place, and unpacks batches', () => {
    const t = (tool: string, args: Record<string, unknown>, result: Record<string, unknown> = {}, error?: string): ToolCard => ({ id: tool, tool, args, result, error, done: true })
    expect(documentChanges([t('read_blocks', {}), t('propose_edit', { target: { block: 'a' } }), t('propose_edit', { target: { block: 'a' } }), t('delete_blocks', {}, {}, 'declined'),
      t('apply_operations', { operations: [{ tool: 'insert_paragraphs', args: {} }, { tool: 'comments', args: { action: 'list' } }] }, { results: [{ ids: ['n'] }, {}] })]))
      .toMatchObject([{ label: 'Suggested new wording', block: 'a', count: 2 }, { label: 'Added text', block: 'n', count: 1 }])
  })
})
describe('attachments', () => {
  beforeEach(clearAttachments)
  it('reads Word files as text and keeps them for comparing', async () => {
    const r = await readAttachment(file('Notes.docx', await exportDocx(documentFromText('From Word')))); expect(r.attachment).toMatchObject({ kind: 'text', name: 'Notes.docx' }); expect(JSON.stringify(r.attachment)).toContain('From Word'); expect(r.document?.textContent).toBe('From Word')
    expect((await readAttachment(file('a.png', new Uint8Array([1, 2, 3])))).attachment).toEqual({ kind: 'image', name: 'a.png', mediaType: 'image/png', data: 'AQID' })
  })
  it('refuses other, empty and oversized files, and shortens long text', async () => {
    await expect(readAttachment(file('run.exe', 'MZ'))).rejects.toThrow(/can’t be attached/); await expect(readAttachment(file('a.txt', ' '))).rejects.toThrow(/no text/)
    await expect(readAttachment({ ...file('a.txt', 'x'), size: 4e7 })).rejects.toThrow(/too large/)
    const long = (await readAttachment(file('a.txt', 'x'.repeat(2_000_000)))).attachment; expect(long.kind === 'text' && long.text).toContain('left out')
  })
  it('gives files of the same name their own names, and hands them over once', async () => {
    attachFiles([file('a.md', '# One'), file('a.md', '# Two')] as unknown as File[]); await expect.poll(() => useAttachments.getState().files.every(f => f.state === 'ready')).toBe(true)
    expect(takeAttachments().map(a => a.name)).toEqual(['a.md', 'a (2).md']); expect(takeAttachments()).toEqual([]); expect([...attachedDocuments.keys()]).toEqual(['a.md', 'a (2).md'])
  })
})
