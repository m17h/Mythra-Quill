/** The word the thesaurus acts on: what is selected, or the word at the cursor. */
import { create } from 'zustand'
import type { EditorState, Transaction } from 'prosemirror-state'
import { proofText, replaceProofRange, textOffset } from '@core/proofing/text'
import { docState, exec } from '@renderer/commands/focus'
import { toast } from '@renderer/state/ui'
import { matchCase } from './inflect'

export const useThesaurus = create<{ word: string; history: string[] }>(() => ({ word: '', history: [] }))
export interface WordTarget { word: string; pos: number; start: number; end: number }

/** The selected words, or the word around `at` (default: the cursor). Offsets are into the paragraph's text. */
export function thesaurusWord(state: EditorState = docState(), at?: number): WordTarget | null {
  const $from = at === undefined ? state.selection.$from : state.doc.resolve(at)
  if ($from.parent.type.name !== 'paragraph') return null
  const p = proofText($from.parent), pos = $from.before()
  let start = textOffset(p, $from.parentOffset), end = start
  if (at === undefined && !state.selection.empty) {
    if (!state.selection.$to.sameParent($from)) return null
    end = textOffset(p, state.selection.$to.parentOffset)
    const text = p.text.slice(start, end), lead = text.length - text.trimStart().length
    start += lead; end = start + text.trim().length
    return end > start && end - start < 60 && /\p{L}/u.test(text) ? { word: p.text.slice(start, end), pos, start, end } : null
  }
  while (start > 0 && /[\p{L}\p{M}'’-]/u.test(p.text[start - 1])) start--
  while (end < p.text.length && /[\p{L}\p{M}'’-]/u.test(p.text[end])) end++
  const word = p.text.slice(start, end)
  return /\p{L}/u.test(word) ? { word, pos, start, end } : null
}
/** Replace `target` with `synonym`, keeping its capitals, formatting and possessive. */
export function replaceWord(target: WordTarget, synonym: string): (state: EditorState, dispatch?: (tr: Transaction) => void) => boolean {
  return (state, dispatch) => {
    const node = target.pos <= state.doc.content.size ? state.doc.nodeAt(target.pos) : null
    if (node?.type.name !== 'paragraph' || proofText(node).text.slice(target.start, target.end) !== target.word) return false
    const possessive = /['’]s$/.exec(target.word)?.[0] ?? ''
    const tr = state.tr
    if (!replaceProofRange(tr, target.pos, target.start, target.end, matchCase(target.word.slice(0, target.word.length - possessive.length), synonym) + possessive)) return false
    dispatch?.(tr.scrollIntoView())
    return true
  }
}
export function insertSynonym(synonym: string): void {
  const t = thesaurusWord()
  if (!t) { toast('Click a word in the document first.'); return }
  if (!exec(replaceWord(t, synonym))) toast('That text cannot be changed.')
}
