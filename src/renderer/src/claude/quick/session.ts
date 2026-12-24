/**
 * State and logic of the "Write with Claude" card: which text it is about, the request, and putting the result in the
 * document. The card (QuickCard.tsx) only renders this.
 */
import { create } from 'zustand'
import type { Node as PMNode } from 'prosemirror-model'
import type { Transaction } from 'prosemirror-state'
import { closeHistory } from 'prosemirror-history'
import { insertBelow, markdownBlocks, matchSurroundings, plainParagraphs, readPassage, replaceParagraphs, rewritePassage, wholeParagraphs } from '@core/commands'
import { docAttrs, paragraphText } from '@core/model/document'
import { reportBlocked, textLocked } from '@core/protection'
import { ORIGIN } from '@core/model/state'
import { readReply, type QuickAction, type QuickErrorKind, type QuickRequest, type QuickResultKind, type Tone } from '@core/quick'
import { claudeHint, claudeTarget, setClaudeTarget } from '@renderer/editor/claudeTarget'
import { useEditorView } from '@renderer/editor/viewState'
import { documentTitle, useDoc } from '@renderer/state/doc'
import { shortcutLabel, toast, useUi } from '@renderer/state/ui'
import { useSettings } from '@renderer/state/settings'
import { prewarmQuick, QuickCancelled, QuickError, runQuick, type QuickRun } from './client'

export const WRITE_SHORTCUT = 'Mod+Shift+J'
export interface QuickAsk { action: QuickAction; tone?: Tone; language?: string; instruction?: string }
export interface QuickCardState {
  /** Changes for every newly opened card, so the UI starts fresh. */
  key: number
  phase: 'ask' | 'working' | 'done' | 'error'
  /** `selection`: about that text. `cursor`: draft something new here. */
  scope: 'selection' | 'cursor'
  ask: QuickAsk | null
  /** The passage as it was sent, and what its ⟦n⟧ markers stand for. */
  original: string
  objects: string[]
  /** The passage consists of whole paragraphs, so it can be replaced by a list, table or new paragraphs. */
  whole: boolean
  kind: QuickResultKind
  text: string
  refining: string
  retrying: boolean
  /** The passage was edited in the document since it was sent. */
  stale: boolean
  error: { kind: QuickErrorKind; message: string } | null
}
export const useQuick = create<{ card: QuickCardState | null }>(() => ({ card: null }))
const patch = (p: Partial<QuickCardState>): void => useQuick.setState(s => s.card ? { card: { ...s.card, ...p } } : s)
let keys = 0, run: QuickRun | null = null, generation = 0

const MAX_TEXT = 60000
const blank = (): QuickCardState => ({ key: ++keys, phase: 'ask', scope: 'cursor', ask: null, original: '', objects: [], whole: false, kind: 'rewrite', text: '', refining: '', retrying: false, stale: false, error: null })
const dispatchQuietly = (tr: Transaction): void => useDoc.getState().dispatch(tr)

/** The document can be changed here: not in read mode or while a header or footer is open. */
export function canWrite(): boolean { const v = useEditorView.getState(); return v.mode !== 'read' && !v.headerFooter && !textLocked(useDoc.getState().state) }

/** Open the card for the selection, or for writing at the cursor. */
export function openQuick(): boolean {
  if (textLocked(useDoc.getState().state)) { reportBlocked(useDoc.getState().state); return false }
  if (!canWrite()) { toast(useEditorView.getState().mode === 'read' ? 'Leave Read Mode to write with Claude.' : 'Close the header or footer to write with Claude.'); return false }
  const { state } = useDoc.getState(), { from, to, empty } = state.selection
  const passage = empty ? null : readPassage(state.doc, from, to)
  const selected = Boolean(passage?.text.trim())
  begin(selected ? 'selection' : 'cursor', selected ? wholeWords(state.doc, from, to) : { from: state.selection.to, to: state.selection.to })
  prewarmQuick()
  return true
}
/** Take in the rest of a word the selection cuts through: half a word can't be rewritten well. */
export function wholeWords(doc: PMNode, from: number, to: number): { from: number; to: number } {
  const word = (pos: number): boolean => pos >= 0 && pos < doc.content.size && /[\p{L}\p{M}\p{N}]/u.test(doc.textBetween(pos, pos + 1, '\n', ' ')), inside = (pos: number): boolean => word(pos - 1) && word(pos)
  let a = from, b = to
  while (inside(a) && from - a < 60) a--
  while (inside(b) && b - to < 60) b++
  return { from: a, to: b }
}
function begin(scope: QuickCardState['scope'], range: { from: number; to: number }): void {
  cancelRun()
  generation = useDoc.getState().generation
  watch()
  useQuick.setState({ card: { ...blank(), scope } })
  dispatchQuietly(setClaudeTarget(useDoc.getState().state.tr, { ...range, visible: scope === 'selection' }))
}

/** Run an action on the selection, or on the paragraph at the cursor when nothing is selected. */
export function quickAction(ask: QuickAsk): boolean {
  const card = useQuick.getState().card
  if (!card || card.phase !== 'ask') { if (!openQuick()) return false }
  const now = useQuick.getState().card!, { state } = useDoc.getState(), target = claudeTarget(state)!
  if (now.scope === 'cursor' && ask.action !== 'draft') {
    const range = wholeParagraphs(state.doc, target.from, target.to)
    if (!range || !readPassage(state.doc, range.from, range.to).text.trim()) { closeQuick(); toast('Select some text first.'); return false }
    dispatchQuietly(setClaudeTarget(state.tr, { ...range, visible: true })); patch({ scope: 'selection' })
  } else if (ask.action === 'list' || ask.action === 'table') {
    // Lists and tables are made of whole paragraphs.
    const range = wholeParagraphs(state.doc, target.from, target.to)
    if (!range) { closeQuick(); toast('This selection crosses table cells. Select the text in one cell at a time.'); return false }
    dispatchQuietly(setClaudeTarget(state.tr, { ...range, visible: true }))
  }
  send(ask)
  return useQuick.getState().card !== null
}

function around(doc: PMNode, from: number, to: number, before: number, after: number): { before?: string; after?: string } {
  const text = (a: number, b: number) => doc.textBetween(Math.max(0, a), Math.min(doc.content.size, b), '\n', ' ').trim()
  return { before: text(from - before, from).slice(-6000) || undefined, after: text(to, to + after).slice(0, 6000) || undefined }
}
function outline(doc: PMNode): string | undefined {
  const lines: string[] = []; let size = 0
  doc.descendants(n => {
    if (n.type.name !== 'paragraph') return size < 3500
    const level = /^Heading([1-4])$/.exec(String(n.attrs.styleId))?.[1]
    if (level) { const line = `${'  '.repeat(Number(level) - 1)}${paragraphText(n).trim().slice(0, 150)}`; if (line.trim()) { lines.push(line); size += line.length } }
    return false
  })
  return lines.join('\n').slice(0, 4000) || undefined
}
function send(ask: QuickAsk, previous?: QuickRequest['previous']): void {
  cancelRun()
  const doc = useDoc.getState(), { state } = doc, target = claudeTarget(state)
  if (!target) return
  const drafting = ask.action === 'draft'
  const passage = drafting ? { text: '', objects: [], paragraphs: 0 } : readPassage(state.doc, target.from, target.to)
  if (!drafting && !passage.text.trim()) { patch({ phase: 'error', ask, error: { kind: 'error', message: 'That text is no longer in the document.' } }); return }
  if (passage.text.length > MAX_TEXT) { patch({ phase: 'error', ask, error: { kind: 'too-long', message: 'That is too much text for one go. Select a shorter passage, or ask Claude in the panel to work through the document.' } }); return }
  const range = drafting ? null : wholeParagraphs(state.doc, target.from, target.to)
  patch({ phase: 'working', ask, original: passage.text, objects: passage.objects, whole: Boolean(range && range.from >= target.from && range.to <= target.to), kind: readReply(ask.action, '').kind, text: '', refining: previous?.refine ?? '', stale: false, retrying: false, error: null })
  const settings = docAttrs(state.doc).settings
  const context: QuickRequest['context'] = {
    title: documentTitle(doc).slice(0, 300), language: String(settings.language ?? '').slice(0, 100) || undefined,
    ...(drafting ? { ...around(state.doc, target.from, target.to, 6000, 2000), outline: outline(state.doc) } : around(state.doc, target.from, target.to, 1200, 600))
  }
  const mine = run = runQuick({ ...ask, text: passage.text, context, ...(previous ? { previous } : {}) }, {
    onText: raw => { if (run === mine) patch({ ...readReply(ask.action, raw), retrying: false }) },
    onRetry: () => { if (run === mine) patch({ retrying: true }) }
  })
  mine.done.then(raw => {
    if (run !== mine) return
    run = null
    const reply = readReply(ask.action, raw)
    if (!reply.text.trim()) patch({ phase: 'error', error: { kind: 'error', message: 'Claude returned no text. Try again, or word the request differently.' } })
    else { patch({ phase: 'done', ...reply, retrying: false }); checkStale() }
  }, err => {
    if (run !== mine) return
    run = null
    if (err instanceof QuickCancelled) return
    patch({ phase: 'error', retrying: false, error: { kind: err instanceof QuickError ? err.kind : 'error', message: err instanceof Error ? err.message : String(err) } })
  })
}
/** Same request again on the text as it is now. */
export function tryAgain(): void { const c = useQuick.getState().card; if (c?.ask) send(c.ask, c.phase === 'done' && !c.stale ? { result: c.text } : undefined) }
export function refine(instruction: string): void { const c = useQuick.getState().card; if (c?.ask && instruction.trim()) send(c.ask, { result: c.text, refine: instruction.trim() }) }
/** Stop writing; what has arrived can still be used unless there is nothing yet. */
export function stopQuick(): void {
  cancelRun()
  const c = useQuick.getState().card
  if (!c) return
  if (c.text.trim() && c.kind !== 'rewrite') patch({ phase: 'done' }); else closeQuick()
}
function cancelRun(): void { const r = run; run = null; if (r) { r.done.catch(() => {}); r.cancel() } }
export function closeQuick(focus = true): void {
  cancelRun(); unwatch?.(); unwatch = null
  if (!useQuick.getState().card) return
  useQuick.setState({ card: null })
  const { state, view } = useDoc.getState()
  if (claudeTarget(state)) dispatchQuietly(setClaudeTarget(state.tr, null))
  if (focus) view?.focus()
}

let unwatch: (() => void) | null = null
/** Notice edits of the passage and a replaced document while a card is open. */
function watch(): void {
  unwatch?.()
  let timer: ReturnType<typeof setTimeout> | undefined
  const off = useDoc.subscribe((s, prev) => {
    if (s.generation !== generation) { closeQuick(false); return }
    if (s.state.doc !== prev.state.doc) timer ??= setTimeout(() => { timer = undefined; checkStale() }, 200)
  })
  unwatch = () => { off(); if (timer) clearTimeout(timer) }
}
export function checkStale(): boolean {
  const c = useQuick.getState().card, { state } = useDoc.getState(), target = claudeTarget(state)
  if (!c || c.scope === 'cursor' || c.phase === 'ask' || !target) return false
  const stale = readPassage(state.doc, target.from, target.to).text !== c.original
  if (stale !== c.stale) patch({ stale })
  return stale
}

export type Placement = 'replace' | 'below'
/** Whether the result can take the place of the passage. Summaries can; explanations are only for reading or adding. */
export function canReplace(c: QuickCardState): boolean {
  if (c.phase !== 'done' || c.stale || !canWrite()) return false
  if (c.scope === 'cursor') return true
  return c.kind === 'rewrite' || c.whole && (c.kind === 'blocks' || c.ask?.action === 'summarise')
}
/** Put the result in the document as Claude, in one undo step (and as a tracked change when tracking is on). */
export function applyQuick(where: Placement): boolean {
  const c = useQuick.getState().card
  if (!c || c.phase !== 'done') return false
  if (!canWrite()) { toast('Leave Read Mode or close the header or footer first.'); return false }
  if (where === 'replace' && checkStale()) return false
  const { state, dispatch } = useDoc.getState(), target = claudeTarget(state)
  if (!target) return false
  const tr = state.tr
  try {
    if (where === 'replace' && c.scope === 'selection' && c.kind === 'rewrite') {
      if (!rewritePassage(tr, target.from, target.to, c.text)) { closeQuick(); toast('The text is already the same.'); return true }
    } else {
      const blocks = c.kind === 'rewrite' ? plainParagraphs(tr.doc, target.to, c.text) : matchSurroundings(tr.doc, target.to, markdownBlocks(tr, c.text))
      if (!blocks.length) return false
      const empty = c.scope === 'cursor' && !state.doc.resolve(target.from).parent.content.size
      if (empty || where === 'replace' && c.scope === 'selection') replaceParagraphs(tr, target.from, target.to, blocks)
      else insertBelow(tr, target.to, blocks)
    }
  } catch (err) { patch({ error: { kind: 'error', message: err instanceof Error ? err.message : String(err) } }); return false }
  dispatch(closeHistory(tr).setTime(1).setMeta(ORIGIN, 'claude').scrollIntoView())
  const tracked = Boolean(docAttrs(state.doc).settings.trackChanges)
  closeQuick()
  toast(tracked ? 'Added as a tracked change by Claude.' : 'Done. Undo puts it back.')
  return true
}

// ---------------- hint on an empty line ----------------
claudeHint.text = () => useSettings.getState().claudeHint && !useQuick.getState().card && useEditorView.getState().mode !== 'read' && Boolean(globalThis.window?.api?.claude) ? `Press ${shortcutLabel(WRITE_SHORTCUT)} to draft with Claude` : null
export const quickOpen = (): boolean => useQuick.getState().card !== null
export const uiBusy = (): boolean => { const u = useUi.getState(); return Boolean(u.dialog || u.menu || u.popup || u.backstage) }
