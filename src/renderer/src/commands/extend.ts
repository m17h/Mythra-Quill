/**
 * F8 "extend selection" mode: arrows, a typed character, Enter and clicks extend the selection from its anchor;
 * F8 again takes the word, sentence, paragraph, then everything; Esc or an edit ends it.
 */
import { create } from 'zustand'
import { TextSelection, type EditorState } from 'prosemirror-state'
import { growSelection } from '@core/commands'
import { useDoc } from '@renderer/state/doc'
import { target } from './focus'

export const useExtend = create<{ on: boolean }>(() => ({ on: false }))
/** Selections before each F8, so Shift+F8 goes back one step. */
let steps: { from: number; to: number }[] = []
let unsubscribe: (() => void) | null = null

export function stopExtend(): void {
  if (!useExtend.getState().on) return
  useExtend.setState({ on: false })
  steps = []
  unsubscribe?.(); unsubscribe = null
}
function select(from: number, to: number): void {
  const { state, dispatch } = target('text')
  dispatch(state.tr.setSelection(TextSelection.create(state.doc, from, to)).scrollIntoView())
}
export function extendSelection(): void {
  if (!useExtend.getState().on) {
    useExtend.setState({ on: true })
    steps = []
    unsubscribe = useDoc.subscribe((s, p) => { if (s.version !== p.version) stopExtend() })
    return
  }
  const { state } = target('text'), next = growSelection(state)
  if (!next) return
  steps.push({ from: state.selection.from, to: state.selection.to })
  select(next.from, next.to)
}
export function shrinkSelection(): void {
  const { state } = target('text'), prev = steps.pop()
  if (prev) select(prev.from, prev.to)
  else if (!state.selection.empty) select(state.selection.from, state.selection.from)
}
/** Position after the next occurrence of a typed character (Word: F8 then "." selects to the end of the sentence). */
export function nextCharacter(state: EditorState, char: string, from: number): number | null {
  let found: number | null = null
  state.doc.nodesBetween(from, state.doc.content.size, (node, pos) => {
    if (found !== null) return false
    if (!node.isText) return true
    const start = Math.max(0, from - pos), at = node.text!.indexOf(char, start)
    if (at >= 0) found = pos + at + 1
    return false
  })
  return found
}

const MOVES: Record<string, [string, string]> = { ArrowLeft: ['left', 'character'], ArrowRight: ['right', 'character'], ArrowUp: ['backward', 'line'], ArrowDown: ['forward', 'line'], Home: ['backward', 'lineboundary'], End: ['forward', 'lineboundary'] }
/** Handles a key while extending; true = taken. */
export function extendKey(e: KeyboardEvent): boolean {
  if (!useExtend.getState().on || !(e.target as Element | null)?.closest?.('.ProseMirror')) return false
  if (e.key === 'Escape') { stopExtend(); return true }
  const move = MOVES[e.key]
  if (move && !e.altKey && !e.metaKey) {
    const byWord = e.ctrlKey && move[1] === 'character', toEnd = e.ctrlKey && (e.key === 'Home' || e.key === 'End')
    if (e.ctrlKey && move[1] === 'line') return false
    window.getSelection()?.modify('extend', move[0], byWord ? 'word' : toEnd ? 'documentboundary' : move[1])
    return true
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return false
  const { state } = target('text'), { head, anchor } = state.selection
  if (e.key === 'Enter') { select(anchor, state.doc.resolve(head).end()); return true }
  if (e.key.length === 1) { const to = nextCharacter(state, e.key, Math.max(head, anchor)); if (to !== null) select(Math.min(anchor, head), to); return true }
  if (e.key === 'Backspace' || e.key === 'Delete') stopExtend()
  return false
}
