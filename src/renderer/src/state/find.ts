/**
 * Find & Replace session shared by the Navigation pane search box and the Find and Replace dialog.
 * Matching/replacing goes through @core/commands (findAll / replaceMatch / replaceAll); the editor draws
 * the highlights (editor/search.ts) and selection moves are plain selection transactions.
 */
import { create } from 'zustand'
import * as core from '@core/commands'
import { docState, exec } from '@renderer/commands/focus'
import { selectRange } from '@renderer/commands/actions/common'
import { clearSearchHighlights, setSearchHighlights } from '@renderer/util/editorBridge'
import { toast } from './ui'

export interface FindOpts { caseSensitive: boolean; wholeWord: boolean; regex: boolean }
interface FindStore {
  query: string
  opts: FindOpts
  matches: { from: number; to: number }[]
  index: number
  error: string | null
  set(patch: Partial<Pick<FindStore, 'query' | 'opts'>>): void
}
export const useFind = create<FindStore>(set => ({
  query: '', opts: { caseSensitive: false, wholeWord: false, regex: false }, matches: [], index: -1, error: null,
  set: patch => set(patch)
}))

/** Validate a regex query; returns an error message or null. */
export function regexError(query: string, regex: boolean): string | null {
  if (!regex || !query) return null
  try { new RegExp(query); return null } catch (e) { return e instanceof Error ? e.message : 'Invalid pattern' }
}

/** Index of the first match at/after `pos` (wrapping to 0). */
export function matchIndexFrom(matches: { from: number; to: number }[], pos: number): number {
  if (!matches.length) return -1
  const i = matches.findIndex(m => m.from >= pos)
  return i < 0 ? 0 : i
}

/** Recompute matches for the current query (keeps the active match near the selection). */
export function refreshFind(select = false): number {
  const { query, opts } = useFind.getState()
  const error = regexError(query, opts.regex)
  if (!query || error) { useFind.setState({ matches: [], index: -1, error }); clearSearchHighlights(); return 0 }
  const state = docState()
  const matches = core.findAll(state.doc, query, opts)
  const index = matchIndexFrom(matches, state.selection.from)
  useFind.setState({ matches, index, error: null })
  setSearchHighlights(matches, index)
  if (select && index >= 0) selectRange(matches[index].from, matches[index].to, false)
  return matches.length
}

export function findNext(dir: 1 | -1 = 1): boolean {
  const s = useFind.getState()
  if (!s.matches.length) { refreshFind(); }
  const { matches } = useFind.getState()
  if (!matches.length) { toast(useFind.getState().query ? `No results for "${useFind.getState().query}".` : 'Type something to search for.'); return false }
  const sel = docState().selection
  let index: number
  const cur = useFind.getState().index
  const onCurrent = cur >= 0 && matches[cur] && matches[cur].from === sel.from && matches[cur].to === sel.to
  if (onCurrent) index = (cur + dir + matches.length) % matches.length
  else if (dir > 0) index = matchIndexFrom(matches, sel.to > sel.from ? sel.from + 1 : sel.from)
  else { const before = [...matches].reverse().findIndex(m => m.to <= sel.from); index = before < 0 ? matches.length - 1 : matches.length - 1 - before }
  useFind.setState({ index })
  setSearchHighlights(matches, index)
  selectRange(matches[index].from, matches[index].to, false)
  return true
}

export function goToMatch(index: number): void {
  const { matches } = useFind.getState()
  const m = matches[index]
  if (!m) return
  useFind.setState({ index })
  setSearchHighlights(matches, index)
  selectRange(m.from, m.to, false)
}

/** Replace the current match (if the selection is on it), then move to the next one. */
export function replaceCurrent(replacement: string): boolean {
  const { matches, index } = useFind.getState()
  const sel = docState().selection
  const m = matches[index]
  if (!m || m.from !== sel.from || m.to !== sel.to) return findNext(1)
  exec(core.replaceMatch(m, replacement), false)
  refreshFind()
  const after = useFind.getState().matches
  if (after.length) goToMatch(matchIndexFrom(after, m.from + replacement.length))
  return true
}

export function replaceAllMatches(replacement: string): number {
  const { query, opts } = useFind.getState()
  if (!query) return 0
  let count = 0
  const total = core.findAll(docState().doc, query, opts).length
  exec(core.replaceAll(query, replacement, opts, n => { count = n }), false)
  if (!count && total) count = total
  refreshFind()
  toast(count ? `All done. We made ${count} replacement${count === 1 ? '' : 's'}.` : `No results for "${query}".`)
  return count
}

let consumers = 0
/** Register a find UI (nav pane, dialog). The returned release clears highlights when the last one closes. */
export function acquireFind(): () => void {
  consumers++
  return () => { consumers = Math.max(0, consumers - 1); if (consumers === 0) endFind(); else refreshFind() }
}

export function endFind(): void {
  useFind.setState({ matches: [], index: -1 })
  clearSearchHighlights()
}
