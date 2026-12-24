/** Review tab: comments, track changes, spelling, word count. */
import { docAttrs } from '@core/model/document'
import type { CommandDef } from '../registry'
import { can, docState, exec } from '../focus'
import { commentsReadOnly, dialogCmd, docCmd, readOnly, selectRange, uiCmd } from './common'
import * as core from '@core/commands'
import { togglePane } from './formatting'
import { toast, useUi } from '@renderer/state/ui'
import { useEditorView } from '@renderer/editor/viewState'
import { appExtras } from '@renderer/util/native'

/** Comment thread at the cursor (anchor covers the selection start), else null. */
export type CommentThread = ReturnType<typeof core.listComments>[number]

/** Comment thread at the cursor. */
export function commentAtCursor(): CommentThread | null {
  const state = docState()
  const pos = state.selection.from
  const threads = core.listComments(state.doc)
  return threads.find(t => pos >= t.from && pos <= t.to) ?? null
}

export function goToComment(dir: 1 | -1): boolean {
  const state = docState()
  const threads = [...core.listComments(state.doc)].sort((a, b) => a.from - b.from)
  const pos = state.selection.from
  const t = dir > 0 ? threads.find(x => x.from > pos) ?? threads[0] : [...threads].reverse().find(x => x.from < pos) ?? threads.at(-1)
  if (!t) { toast('There are no comments in this document.'); return false }
  selectRange(t.from, t.to)
  useUi.getState().set({ activeComment: t.def.id })
  useEditorView.getState().set({ activeCommentId: t.def.id })
  return true
}

export function goToChange(dir: 1 | -1): boolean {
  const state = docState()
  const r = core.changeNear(state, dir)
  if (!r) { toast('There are no more tracked changes.'); return false }
  selectRange(r.from, r.to)
  return true
}

/** The tracked change under the cursor/selection. */
export function changeAtCursor(): core.Change | null {
  const state = docState()
  const { from, to } = state.selection
  return core.listChanges(state.doc).find(c => from <= c.to && to >= c.from) ?? null
}

function resolveCurrent(accept: boolean, moveNext: boolean): void {
  const state = docState()
  if (!state.selection.empty) exec(accept ? core.acceptChangesInSelection : core.rejectChangesInSelection)
  else {
    const c = changeAtCursor()
    if (!c) { if (!goToChange(1)) return; return }
    exec(accept ? core.acceptChange(c.id) : core.rejectChange(c.id))
  }
  if (moveNext) goToChange(1)
}

export type Markup = 'all' | 'simple' | 'none' | 'original'
/** Display for Review lives in the editor's view settings (the editor renders it). */
export const currentMarkup = (): Markup => useEditorView.getState().markup ?? 'all'
export const markupSupported = (): boolean => 'markup' in useEditorView.getState()
function setMarkup(markup: Markup): void { useEditorView.getState().set({ markup }) }

export const trackChangesOn = (): boolean => Boolean(docAttrs(docState().doc).settings.trackChanges)

export function reviewCommands(): CommandDef[] {
  return [
    uiCmd('review.spelling', 'Spelling & Grammar', () => togglePane('spelling'), { shortcut: 'F7', checked: () => useUi.getState().rightPane === 'spelling' }),
    dialogCmd('review.wordCount', 'Word Count…', { type: 'wordCount' }, { shortcut: 'Mod+Shift+G' }),
    docCmd('review.trackChanges', 'Track Changes', () => core.toggleTrackChanges, { shortcut: 'Mod+Shift+E', checked: trackChangesOn }),
    { id: 'review.acceptChange', label: 'Accept and Move to Next', doc: true, run: () => resolveCurrent(true, true), enabled: () => !readOnly() && core.listChanges(docState().doc).length > 0 },
    { id: 'review.acceptThisChange', label: 'Accept This Change', doc: true, run: () => resolveCurrent(true, false), enabled: () => !readOnly() && (changeAtCursor() !== null || can(core.acceptChangesInSelection)) },
    { id: 'review.rejectChange', label: 'Reject and Move to Next', doc: true, run: () => resolveCurrent(false, true), enabled: () => !readOnly() && core.listChanges(docState().doc).length > 0 },
    { id: 'review.rejectThisChange', label: 'Reject This Change', doc: true, run: () => resolveCurrent(false, false), enabled: () => !readOnly() && (changeAtCursor() !== null || can(core.rejectChangesInSelection)) },
    docCmd('review.acceptAll', 'Accept All Changes', () => core.acceptAllChanges, { enabled: () => !readOnly() && core.listChanges(docState().doc).length > 0 }),
    docCmd('review.rejectAll', 'Reject All Changes', () => core.rejectAllChanges, { enabled: () => !readOnly() && core.listChanges(docState().doc).length > 0 }),
    docCmd('review.acceptByAuthor', 'Accept All Changes by Reviewer', arg => core.acceptChangesByAuthor(String(arg ?? '')), { enabled: arg => !readOnly() && typeof arg === 'string' && core.listChanges(docState().doc).some(c => c.author === arg) }),
    docCmd('review.rejectByAuthor', 'Reject All Changes by Reviewer', arg => core.rejectChangesByAuthor(String(arg ?? '')), { enabled: arg => !readOnly() && typeof arg === 'string' && core.listChanges(docState().doc).some(c => c.author === arg) }),
    docCmd('review.acceptAllShown', 'Accept All Changes Shown', () => core.acceptAllChanges, { enabled: () => !readOnly() && core.listChanges(docState().doc).length > 0 }),
    docCmd('review.rejectAllShown', 'Reject All Changes Shown', () => core.rejectAllChanges, { enabled: () => !readOnly() && core.listChanges(docState().doc).length > 0 }),
    { id: 'review.acceptAllStop', label: 'Accept All Changes and Stop Tracking', doc: true, run: () => { exec(core.acceptAllChanges, false); if (trackChangesOn()) exec(core.toggleTrackChanges) }, enabled: () => !readOnly() && (core.listChanges(docState().doc).length > 0 || trackChangesOn()) },
    { id: 'review.rejectAllStop', label: 'Reject All Changes and Stop Tracking', doc: true, run: () => { exec(core.rejectAllChanges, false); if (trackChangesOn()) exec(core.toggleTrackChanges) }, enabled: () => !readOnly() && (core.listChanges(docState().doc).length > 0 || trackChangesOn()) },
    uiCmd('review.nextChange', 'Next Change', () => { goToChange(1) }, { enabled: () => core.listChanges(docState().doc).length > 0 }),
    uiCmd('review.previousChange', 'Previous Change', () => { goToChange(-1) }, { enabled: () => core.listChanges(docState().doc).length > 0 }),
    uiCmd('review.nextComment', 'Next Comment', () => { goToComment(1) }, { enabled: () => core.listComments(docState().doc).length > 0 }),
    uiCmd('review.previousComment', 'Previous Comment', () => { goToComment(-1) }, { enabled: () => core.listComments(docState().doc).length > 0 }),
    { id: 'review.deleteComment', label: 'Delete Comment', doc: true, run: () => { const id = useUi.getState().activeComment ?? commentAtCursor()?.def.id; if (id) exec(core.deleteComment(id)) },
      enabled: () => !commentsReadOnly() && Boolean(useUi.getState().activeComment ?? commentAtCursor()) },
    { id: 'review.deleteAllComments', label: 'Delete All Comments in Document', doc: true, run: () => {
      for (const t of core.listComments(docState().doc)) exec(core.deleteComment(t.def.id), false)
    }, enabled: () => !commentsReadOnly() && core.listComments(docState().doc).length > 0 },
    { id: 'review.resolveComment', label: 'Resolve Comment', doc: true, run: () => { const t = commentAtCursor(); if (t) exec(core.resolveComment(t.def.id, !t.def.resolved)) }, enabled: () => !commentsReadOnly() && commentAtCursor() !== null },
    uiCmd('view.toggleComments', 'Show Comments', () => togglePane('comments'), { checked: () => useUi.getState().rightPane === 'comments' }),
    uiCmd('review.balloons', 'Show Comments in Balloons', () => { const on = !useUi.getState().commentBalloons; useUi.getState().set({ commentBalloons: on }); try { localStorage.setItem('quill.commentBalloons', on ? '1' : '0') } catch { /* ignore */ } }, { checked: () => useUi.getState().commentBalloons }),
    uiCmd('review.reviewingPane', 'Reviewing Pane', () => togglePane('reviewing'), { checked: () => useUi.getState().rightPane === 'reviewing' }),
    uiCmd('review.markup', 'Display for Review', arg => setMarkup((['all', 'simple', 'none', 'original'].includes(String(arg)) ? arg : 'all') as Markup), { enabled: markupSupported }),
    { id: 'review.addToDictionary', label: 'Add to Dictionary', run: arg => { if (typeof arg === 'string') appExtras().addToDictionary?.(arg) }, enabled: () => Boolean(appExtras().addToDictionary) }
  ]
}
