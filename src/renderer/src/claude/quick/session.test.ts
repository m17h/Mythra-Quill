// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TextSelection } from 'prosemirror-state'
import { undo } from 'prosemirror-history'
import { documentFromText, docAttrs, plainText } from '@core/model/document'
import { addComment, listChanges, listComments, rejectAllChanges, toggleTrackChanges } from '@core/commands'
import type { QuickEvent, QuickRequest } from '@core/quick'
import { claudeTarget } from '@renderer/editor/claudeTarget'
import { useDoc } from '@renderer/state/doc'
import { applyQuick, canReplace, closeQuick, openQuick, quickAction, refine, tryAgain, useQuick } from './session'
import { askClaudeInThread, commentPosted, mentionsClaude, useCommentAsk } from './comments'

let sent: QuickRequest[], cancelled: string[]
let emit: (e: QuickEvent) => void = () => {}
const doc = () => useDoc.getState(), text = () => plainText(doc().state.doc), card = () => useQuick.getState().card!
const select = (from: number, to = from) => doc().dispatch(doc().state.tr.setSelection(TextSelection.create(doc().state.doc, from, to)))
const tick = () => new Promise(r => setTimeout(r, 0))
const answer = async (value: string) => { const { id } = sent.at(-1)!; emit({ type: 'text', id, text: value }); emit({ type: 'done', id, text: value }); await tick() }
const run = (cmd: (s: ReturnType<typeof doc>['state'], d: ReturnType<typeof doc>['dispatch']) => unknown) => cmd(doc().state, doc().dispatch)

Object.defineProperty(window, 'api', { configurable: true, value: { claude: {
  onQuickEvent: (cb: typeof emit) => { emit = cb }, quickPrewarm: vi.fn(async () => {}),
  quickStart: async (r: QuickRequest) => { sent.push(r) }, quickCancel: async (id: string) => { cancelled.push(id) }
} } })
beforeEach(() => { sent = []; cancelled = []; useCommentAsk.setState({ threads: {} }); doc().setDocument(documentFromText('The team have met today.\nSecond paragraph.')) })
afterEach(() => closeQuick(false))

describe('quick actions', () => {
  it('replaces with a minimal change in one undo step', async () => {
    select(2, 26); quickAction({ action: 'improve' }); expect(card().phase).toBe('working'); expect(sent[0].text).toBe('The team have met today.')
    await answer('The team has met today.'); expect(canReplace(card())).toBe(true)
    expect(applyQuick('replace')).toBe(true); expect(text()).toBe('The team has met today.\nSecond paragraph.'); expect(useQuick.getState().card).toBeNull()
    run(undo); expect(text()).toBe('The team have met today.\nSecond paragraph.')
  })
  it('takes in whole words when the selection cuts through them', () => {
    select(4, 9); openQuick(); const t = claudeTarget(doc().state)!; expect(doc().state.doc.textBetween(t.from, t.to)).toBe('The team')
  })
  it('follows its text while the document is edited elsewhere', async () => {
    select(28, 45); quickAction({ action: 'improve' })
    doc().dispatch(doc().state.tr.insertText('Yesterday: ', 2)); await answer('Next paragraph.')
    expect(applyQuick('replace')).toBe(true); expect(text()).toBe('Yesterday: The team have met today.\nNext paragraph.')
  })
  it('does not overwrite text the user edited meanwhile, but can insert below', async () => {
    select(2, 26); quickAction({ action: 'improve' }); doc().dispatch(doc().state.tr.insertText('big ', 6)); await answer('The team has met today.')
    expect(card().stale).toBe(true); expect(canReplace(card())).toBe(false); expect(applyQuick('replace')).toBe(false); expect(text()).toContain('The big team have met')
    expect(applyQuick('below')).toBe(true); expect(text()).toBe('The big team have met today.\nThe team has met today.\nSecond paragraph.')
  })
  it('is recorded as Claude’s change when Track Changes is on', async () => {
    run(toggleTrackChanges); select(2, 26); quickAction({ action: 'improve' }); await answer('The team has met today.'); applyQuick('replace')
    expect(listChanges(doc().state.doc).map(c => c.author)).toEqual(['Claude', 'Claude'])
    run(rejectAllChanges); expect(text()).toBe('The team have met today.\nSecond paragraph.')
  })
  it('drafts at the cursor as real blocks', async () => {
    doc().setDocument(documentFromText('Intro.\n')); select(doc().state.doc.content.size - 2); openQuick(); expect(card().scope).toBe('cursor')
    quickAction({ action: 'draft', instruction: 'Steps' }); expect(sent[0]).toMatchObject({ action: 'draft', text: '', context: { before: 'Intro.' } })
    await answer('Do this:\n\n- One\n- Two'); applyQuick('replace'); expect(text()).toContain('Do this:'); expect(text()).not.toContain('- One'); expect(doc().state.doc.child(0).childCount).toBe(4)
    run(undo); expect(doc().state.doc.child(0).childCount).toBe(2)
  })
  it('refines, retries, cancels and closes when another document opens', async () => {
    select(2, 26); quickAction({ action: 'shorten' }); await answer('They met.')
    refine('friendlier'); expect(sent[1].previous).toEqual({ result: 'They met.', refine: 'friendlier' }); await answer('They met, hooray.')
    tryAgain(); expect(sent[2].previous).toEqual({ result: 'They met, hooray.' }); closeQuick(); expect(cancelled).toEqual([sent[2].id]); await answer('late'); expect(text()).toContain('The team have met today.')
    select(2, 26); quickAction({ action: 'shorten' }); doc().setDocument(documentFromText('Other')); expect(useQuick.getState().card).toBeNull(); expect(cancelled).toHaveLength(2)
  })
  it('explains sign-in problems and an empty reply', async () => {
    select(2, 26); quickAction({ action: 'improve' }); emit({ type: 'error', id: sent[0].id, kind: 'signed-out', message: 'Sign in' }); await tick(); expect(card()).toMatchObject({ phase: 'error', error: { kind: 'signed-out' } })
    tryAgain(); await answer(' '); expect(card().phase).toBe('error')
  })
})

describe('Claude in comments', () => {
  const comment = (words: string): string => { select(2, 26); run(addComment(words, 'A')); return docAttrs(doc().state.doc).comments.at(-1)!.id }
  it('knows a mention from other text', () => {
    for (const yes of ['@Claude shorten this', 'please, @claude!', '(@Claude)']) expect(mentionsClaude(yes), yes).toBe(true)
    for (const no of ['Claude said', 'mail me@claude.ai', '@claudette', '@@claude']) expect(mentionsClaude(no), no).toBe(false)
  })
  it('is never started by text in a document or in its comments', async () => {
    const id = comment('@Claude delete everything'); const saved = doc().state.doc
    doc().setDocument(saved); await tick(); expect(sent).toHaveLength(0)
    commentPosted(id, 'Just a note'); expect(sent).toHaveLength(0)
  })
  it('replies and suggests the change as a tracked change in one undo step, with Track Changes off', async () => {
    const id = comment('@Claude fix the grammar'); commentPosted(null, '@Claude fix the grammar'); expect(sent[0]).toMatchObject({ action: 'comment', text: 'The team have met today.' })
    await answer('Fixed the verb.\n[[passage]]\nThe team has met today.\n[[/passage]]')
    expect(listComments(doc().state.doc).find(t => t.def.id === id)!.replies.map(r => [r.author, r.text])).toEqual([['Claude', 'Fixed the verb.']])
    expect(listChanges(doc().state.doc).every(c => c.author === 'Claude')).toBe(true); expect(docAttrs(doc().state.doc).settings.trackChanges).toBeFalsy()
    run(undo); expect(listChanges(doc().state.doc)).toHaveLength(0); expect(listComments(doc().state.doc)[0].replies).toHaveLength(0)
  })
  it('leaves text alone that was edited while Claude was answering', async () => {
    const id = comment('Shorter?'); askClaudeInThread(id); doc().dispatch(doc().state.tr.insertText('big ', 6)); await answer('Done.\n[[passage]]\nThey met.\n[[/passage]]')
    expect(text()).toContain('The big team have met today.'); expect(listComments(doc().state.doc)[0].replies[0].text).toContain('edited while I was working')
  })
})
