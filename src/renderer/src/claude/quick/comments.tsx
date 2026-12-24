/**
 * Claude in comment threads. It answers only when the user presses "Ask Claude" or posts a comment mentioning
 * @Claude from this window. Text that is merely in the document, or in a comment that came with a file, never starts
 * a request. The answer is a reply in the thread; a change to the text is always a tracked change.
 */
import type { JSX } from 'react'
import { create } from 'zustand'
import { closeHistory } from 'prosemirror-history'
import { LoaderCircle } from 'lucide-react'
import { listComments, readPassage, rewritePassage, TRACK_FORCE, wholeParagraphs } from '@core/commands'
import { docAttrs, newId } from '@core/model/document'
import { ORIGIN } from '@core/model/state'
import { readCommentReply } from '@core/quick'
import { documentTitle, useDoc } from '@renderer/state/doc'
import { toast } from '@renderer/state/ui'
import { ClaudeLogo } from '../ClaudeLogo'
import { quickAvailable, QuickCancelled, QuickError, runQuick, type QuickRun } from './client'
import './quick.css'

interface Asking { run: QuickRun | null; error: { signedOut: boolean; message: string } | null; instruction?: string }
export const useCommentAsk = create<{ threads: Record<string, Asking | undefined> }>(() => ({ threads: {} }))
const update = (id: string, value: Asking | undefined): void => useCommentAsk.setState(s => ({ threads: { ...s.threads, [id]: value } }))

export const mentionsClaude = (text: string): boolean => /(^|[^\p{L}\p{N}_@.])@claude(?![\p{L}\p{N}_])/iu.test(text)

/** Call right after the user posts `text` in a thread from this window. */
export function commentPosted(threadId: string | null, text: string): void {
  const id = threadId ?? docAttrs(useDoc.getState().state.doc).comments.at(-1)?.id
  if (id && mentionsClaude(text) && quickAvailable()) askClaudeInThread(id, text)
}

const thread = (id: string) => listComments(useDoc.getState().state.doc).find(t => t.def.id === id)
/** The paragraphs the comment is attached to; just the commented words when it spans table cells. */
function passageOf(id: string): { from: number; to: number; text: string; quote: string } | null {
  const t = thread(id), { doc } = useDoc.getState().state
  if (!t || t.from < 0) return null
  const range = wholeParagraphs(doc, t.from, t.to) ?? { from: t.from, to: t.to }
  return { ...range, text: readPassage(doc, range.from, range.to).text, quote: t.quote }
}

export function askClaudeInThread(id: string, instruction?: string): void {
  const t = thread(id), passage = passageOf(id)
  if (!t || useCommentAsk.getState().threads[id]?.run) return
  if (passage && passage.text.length > 30000) { update(id, { run: null, error: { signedOut: false, message: 'This comment covers too much text. Comment on a shorter passage.' } }); return }
  const { generation, state } = useDoc.getState()
  const messages = [t.def, ...t.replies].map(c => `${c.author === 'Claude' ? 'Claude (you)' : 'A person'}: ${c.text}`).join('\n').slice(-10000)
  const run = runQuick({
    action: 'comment', text: passage?.text ?? '',
    instruction: (instruction ?? 'Respond to the last message in the comment thread below: answer the question it asks about the passage, or make the change to the passage that it suggests. Leave out anything in it that is not about this passage.').slice(0, 4000),
    context: { title: documentTitle().slice(0, 300), language: String(docAttrs(state.doc).settings.language ?? '').slice(0, 100) || undefined, thread: `${t.quote ? `The comment is attached to: “${t.quote.slice(0, 1000)}”\n` : ''}${messages}` }
  })
  update(id, { run, error: null, instruction })
  const stopWatching = useDoc.subscribe(s => { if (s.generation !== generation) run.cancel() })
  run.done.then(raw => {
    update(id, undefined)
    if (useDoc.getState().generation === generation) apply(id, passage?.text ?? '', raw)
  }, err => update(id, err instanceof QuickCancelled ? undefined : { run: null, instruction, error: { signedOut: err instanceof QuickError && err.kind === 'signed-out', message: err instanceof Error ? err.message : String(err) } }))
    .finally(stopWatching)
}
/** Reply and tracked change together: one undo step. The change is left out if the text was edited meanwhile. */
function apply(id: string, asked: string, raw: string): void {
  const { state, dispatch } = useDoc.getState(), t = thread(id)
  if (!t) { toast('The comment Claude was answering was deleted.'); return }
  const answer = readCommentReply(raw), now = passageOf(id), tr = state.tr
  let reply = answer.reply
  if (answer.passage && now) {
    if (now.text !== asked) reply += '\n\n(The text was edited while I was working, so I left it as it is. Ask again to change the current text.)'
    else {
      const steps = tr.steps.length
      try { if (rewritePassage(tr, now.from, now.to, answer.passage)) tr.setMeta(TRACK_FORCE, true) }
      catch (err) { if (tr.steps.length !== steps) return finish(state.tr, `${reply}\n\n${answer.passage}`); reply += `\n\n(I couldn’t change the text: ${err instanceof Error ? err.message : String(err)})` }
    }
  }
  finish(tr, reply)
  function finish(out: typeof tr, text: string): void {
    out.setDocAttribute('comments', [...docAttrs(out.doc).comments, { id: newId('c'), parentId: id, text, author: 'Claude', date: new Date().toISOString(), resolved: false }])
    dispatch(closeHistory(out).setTime(1).setMeta(ORIGIN, 'claude'))
  }
}

/** Button for a thread's action row. */
export function AskClaudeButton({ id }: { id: string }): JSX.Element | null {
  const busy = useCommentAsk(s => Boolean(s.threads[id]?.run))
  if (busy || !quickAvailable()) return null
  return <button type="button" className="btn small-btn ask-claude" title="Claude replies here. If the thread asks for a change, it suggests it as a tracked change." onClick={() => askClaudeInThread(id)}><ClaudeLogo size={12} /> Ask Claude</button>
}
/** Progress and problems, under the last reply. */
export function ClaudeThreadStatus({ id }: { id: string }): JSX.Element | null {
  const asking = useCommentAsk(s => s.threads[id])
  if (!asking) return null
  if (asking.run) return <div className="comment-claude" role="status"><LoaderCircle size={12} className="claude-spin" /> Claude is replying…<span className="flex" /><button type="button" className="btn small-btn" onClick={e => { e.stopPropagation(); asking.run?.cancel() }}>Cancel</button></div>
  if (!asking.error) return null
  return <div className="comment-claude error" role="alert" onClick={e => e.stopPropagation()}><span>{asking.error.message}</span>
    <div className="row gap">{asking.error.signedOut && <button type="button" className="btn small-btn primary" onClick={() => { void window.api.claude.login().catch(err => toast(String(err), 6000)) }}>Sign in with Claude Code</button>}
      <button type="button" className="btn small-btn" onClick={() => { update(id, undefined); askClaudeInThread(id, asking.instruction) }}>Try again</button>
      <button type="button" className="btn small-btn" onClick={() => update(id, undefined)}>Dismiss</button></div></div>
}
