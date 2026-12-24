/**
 * Editing restrictions (Word's Restrict Editing, Mark as Final and Always Open Read-Only).
 * Every change to a document is a transaction, so one filter here covers the ribbon, typing, paste, drag,
 * dialogs and Claude. The filter reads only the steps of a transaction, never the whole document.
 */
import { Plugin, PluginKey, type Command, type EditorState, type Transaction } from 'prosemirror-state'
import { AddMarkStep, AttrStep, DocAttrStep, RemoveMarkStep, ReplaceStep, type Step } from 'prosemirror-transform'
import type { Node as PMNode } from 'prosemirror-model'
import { isHistoryTransaction } from 'prosemirror-history'
import type { DocProtection, DocSettings } from '../model/schema'
import { docAttrs } from '../model/document'
import { controlName } from '../model/controls'
import { corrected, TRACK_RESOLUTION } from '../commands/trackChanges'

export type Restriction = DocProtection['mode'] | 'final' | 'readOnlyRecommended'
interface PluginState { recommended: boolean }
export const protectionKey = new PluginKey<PluginState>('quill:protection')
/** Meta for the few changes that are always allowed: starting and stopping protection, and file properties on save. */
export const PROTECTION_BYPASS = 'quill:protection-bypass'

const settingsOf = (doc: PMNode): Partial<DocSettings> => (doc.attrs.settings ?? {}) as Partial<DocSettings>
/** The restriction in force, or null. Restrict Editing wins over Mark as Final. */
export function activeRestriction(state: EditorState): Restriction | null {
  const s = settingsOf(state.doc)
  return s.protection?.mode ?? (s.markedFinal ? 'final' : protectionKey.getState(state)?.recommended ? 'readOnlyRecommended' : null)
}
/** True when ordinary text cannot be typed or formatted (everything but none and tracked changes). */
export const textLocked = (state: EditorState): boolean => { const r = activeRestriction(state); return r !== null && r !== 'trackedChanges' }
export const RESTRICTION_MESSAGES: Record<Restriction, string> = {
  readOnly: 'This document is protected: you can only read it. To edit it, choose Review > Restrict Editing > Stop Protection.',
  comments: 'This document is protected: you can only add comments. To edit it, choose Review > Restrict Editing > Stop Protection.',
  forms: 'This document is protected: you can only fill in its forms. To edit it, choose Review > Restrict Editing > Stop Protection.',
  trackedChanges: 'This document is protected: all changes are tracked and cannot be accepted, rejected or turned off. Choose Review > Restrict Editing > Stop Protection first.',
  final: 'This document is marked as final. Choose Edit Anyway to change it.',
  readOnlyRecommended: 'The author would like this document opened as read-only. Choose Edit Anyway to change it.'
}

const equalExcept = (a: Record<string, unknown>, b: Record<string, unknown>, skip: string[]): boolean => Object.keys(a).every(k => skip.includes(k) || a[k] === b[k] || JSON.stringify(a[k]) === JSON.stringify(b[k]))
/** Filling in a control: its value or check mark changes and nothing else. */
function fillsControl(step: Step, doc: PMNode): boolean {
  if (step instanceof AttrStep) { const n = doc.nodeAt(step.pos); return n?.type.name === 'content_control' && (step.attr === 'value' || step.attr === 'checked') && !n.attrs.contentLocked }
  if (!(step instanceof ReplaceStep) || step.to - step.from !== 1 || step.slice.content.childCount !== 1) return false
  const before = doc.nodeAt(step.from), after = step.slice.content.firstChild!
  return before?.type.name === 'content_control' && after.type === before.type && !before.attrs.contentLocked && equalExcept(before.attrs, after.attrs, ['value', 'checked'])
}
const isCommentStep = (step: Step): boolean => (step instanceof AddMarkStep || step instanceof RemoveMarkStep) && step.mark.type.name === 'comment' || step instanceof DocAttrStep && step.attr === 'comments'
function weakensTracking(step: Step, doc: PMNode): boolean {
  if (!(step instanceof DocAttrStep) || step.attr !== 'settings') return false
  const next = step.value as Partial<DocSettings> | null, now = settingsOf(doc)
  return !next?.trackChanges || JSON.stringify(next.protection ?? null) !== JSON.stringify(now.protection ?? null)
}
/** Titles of locked controls this transaction would remove. */
function removedLocks(tr: Transaction): string[] {
  const lost = new Map<string, string>()
  tr.steps.forEach((step, i) => {
    if (!(step instanceof ReplaceStep) || step.from === step.to) return
    tr.docs[i].nodesBetween(step.from, step.to, n => { if (n.type.name === 'content_control' && n.attrs.locked) lost.set(String(n.attrs.id), controlName(n.attrs)); return !n.isInline })
  })
  if (lost.size) tr.doc.descendants(n => { if (n.type.name === 'content_control') lost.delete(String(n.attrs.id)); return lost.size > 0 && !n.isInline })
  return [...lost.values()]
}
/** Why this transaction is not allowed in `state`, or null when it is. */
export function protectionViolation(state: EditorState, tr: Transaction): string | null {
  if (!tr.docChanged || tr.getMeta(PROTECTION_BYPASS) || tr.getMeta(corrected)) return null
  // Bookkeeping: field results, block ids, page numbers in tables of contents, file properties.
  if (tr.getMeta('addToHistory') === false && tr.getMeta('quill:origin') === 'system') return null
  const restriction = activeRestriction(state)
  const allowed = restriction === null ? true
    : restriction === 'trackedChanges' ? !tr.getMeta(TRACK_RESOLUTION) && !tr.steps.some((s, i) => weakensTracking(s, tr.docs[i]))
      : restriction === 'forms' ? tr.steps.every((s, i) => fillsControl(s, tr.docs[i]))
        : restriction === 'comments' ? tr.steps.every(isCommentStep) : false
  if (!allowed) return RESTRICTION_MESSAGES[restriction!]
  // Undo and redo only go back to what was already allowed, such as before a locked control was added.
  const locked = isHistoryTransaction(tr) ? [] : removedLocks(tr)
  return locked.length ? `The control "${locked[0]}" is locked and cannot be deleted. Change this in its Properties (Insert > Forms).` : null
}

type Listener = (message: string) => void
let listener: Listener | null = null
/** The app shows one message for every blocked edit, wherever it came from. */
export function onProtectionBlocked(fn: Listener | null): void { listener = fn }
export const reportBlocked = (state: EditorState): void => { const r = activeRestriction(state); if (r) listener?.(RESTRICTION_MESSAGES[r]) }

export function protectionPlugin(): Plugin<PluginState> {
  return new Plugin<PluginState>({
    key: protectionKey,
    state: {
      // Only a document that arrives with the flag opens read-only; switching it on does not lock its author out.
      init: (_config, state) => ({ recommended: Boolean(settingsOf(state.doc).readOnlyRecommended) }),
      apply: (tr, value) => { const next = tr.getMeta(protectionKey) as PluginState | undefined; return next ?? value }
    },
    filterTransaction(tr, state) {
      const message = protectionViolation(state, tr)
      if (message) listener?.(message)
      return !message
    },
    /** Settings are one value in the undo history, so undoing another setting would bring back the protection of that time. */
    appendTransaction(trs, before, state) {
      if (!trs.some(tr => tr.docChanged && isHistoryTransaction(tr))) return null
      const old = settingsOf(before.doc), now = settingsOf(state.doc), kept = ['protection', 'markedFinal', 'readOnlyRecommended'] as const
      if (old === now || kept.every(k => JSON.stringify(old[k] ?? null) === JSON.stringify(now[k] ?? null))) return null
      return change(state, Object.fromEntries(kept.map(k => [k, old[k]])))
    }
  })
}

const change = (state: EditorState, patch: Partial<DocSettings>): Transaction => state.tr.setDocAttribute('settings', { ...docAttrs(state.doc).settings, ...patch }).setMeta(PROTECTION_BYPASS, true).setMeta('addToHistory', false)
export const startProtection = (protection: DocProtection): Command => (state, dispatch) => {
  if (dispatch) dispatch(change(state, { protection, markedFinal: false, ...(protection.mode === 'trackedChanges' ? { trackChanges: true } : {}) }))
  return true
}
/** Callers check the password first (hash.ts verifyPassword). */
export const stopProtection: Command = (state, dispatch) => {
  if (!docAttrs(state.doc).settings.protection) return false
  if (dispatch) dispatch(change(state, { protection: null }))
  return true
}
export const setMarkedFinal = (on: boolean): Command => (state, dispatch) => { if (dispatch) dispatch(change(state, { markedFinal: on })); return true }
export const setReadOnlyRecommended = (on: boolean): Command => (state, dispatch) => { if (dispatch) dispatch(change(state, { readOnlyRecommended: on })); return true }
/** Edit Anyway: a final document stops being final; a read-only suggestion is ignored for this session. */
export const editAnyway: Command = (state, dispatch) => {
  const r = activeRestriction(state)
  if (r === 'final') return setMarkedFinal(false)(state, dispatch)
  if (r !== 'readOnlyRecommended') return false
  if (dispatch) dispatch(state.tr.setMeta(protectionKey, { recommended: false } satisfies PluginState))
  return true
}
