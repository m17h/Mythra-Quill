/**
 * Find & Replace session shared by the Navigation pane search box and the Find and Replace dialog.
 * Matching/replacing goes through @core/commands (findMatches / replaceMatches); the editor draws
 * the highlights (editor/search.ts) and selection moves are plain selection transactions.
 */
import { create } from 'zustand'
import * as core from '@core/commands'
import { docState, exec } from '@renderer/commands/focus'
import { selectRange } from '@renderer/commands/actions/common'
import { clearSearchHighlights, setSearchHighlights } from '@renderer/util/editorBridge'
import { reportBlocked, textLocked } from '@core/protection'
import { toast } from './ui'
import { useDoc } from './doc'
import { useEditorView } from '@renderer/editor/viewState'
import { findRangeOf, setFindRange } from '@renderer/editor/findRange'
import { closeStories, showStoryMatch } from './findStory'

export interface FindOpts { caseSensitive: boolean; wholeWord: boolean; regex: boolean; wildcards?: boolean; matchPrefix?: boolean; matchSuffix?: boolean }
interface FindStore {
  query: string
  opts: FindOpts
  /** Formatting to look for (Find and Replace > Format). */
  format: core.FindFormat | null
  scope: core.FindScope
  matches: core.FindMatch[]
  index: number
  error: string | null
  set(patch: Partial<Pick<FindStore, 'query' | 'opts' | 'format' | 'scope'>>): void
}
export const useFind = create<FindStore>(set => ({
  query: '', opts: { caseSensitive: false, wholeWord: false, regex: false }, format: null, scope: 'main', matches: [], index: -1, error: null,
  set: patch => set(patch)
}))
/** What is being searched for, as the search engine takes it. */
export function findSpec(): core.FindSpec {
  const { query, opts, format, scope } = useFind.getState()
  return { query, syntax: opts.wildcards ? 'wildcards' : opts.regex ? 'regex' : 'text', caseSensitive: opts.caseSensitive, wholeWord: opts.wholeWord, matchPrefix: opts.matchPrefix, matchSuffix: opts.matchSuffix, format, scope, range: scope === 'selection' ? findRangeOf(docState()) : null }
}
export const hasSearch = (): boolean => { const s = useFind.getState(); return Boolean(s.query) || core.hasFormat(s.format) }
/** Changes where to look; "Current selection" remembers what is selected now. */
export function setFindScope(scope: core.FindScope): void {
  const { view, state } = useDoc.getState(), { from, to } = state.selection
  setFindRange(view, scope === 'selection' && to > from ? { from, to } : null)
  useFind.setState({ scope })
}

/** Drawing tens of thousands of highlights would slow typing: only the ones around the current result are drawn. */
const MAX_HIGHLIGHTS = 3000
function highlight(matches: core.FindMatch[], index: number): void {
  let body = 0
  while (body < matches.length && !matches[body].story) body++
  const start = Math.max(0, Math.min(index - MAX_HIGHLIGHTS / 2, body - MAX_HIGHLIGHTS))
  setSearchHighlights(matches.slice(start, Math.min(body, start + MAX_HIGHLIGHTS)), index < body ? index - start : -1)
}
/** The header, footer or note result that is open now (its selection is in another editor). */
let openStory: core.FindMatch | null = null

/** Recompute matches for the current query (keeps the active match near the selection). */
export function refreshFind(select = false): number {
  const spec = findSpec()
  let matches: core.FindMatch[] = [], error: string | null = null
  const state = docState()
  if (hasSearch()) try { matches = core.findMatches(state.doc, spec) } catch (e) { error = e instanceof Error ? e.message : 'That pattern can’t be used.' }
  if (!matches.length) { useFind.setState({ matches, index: -1, error }); clearSearchHighlights(); return 0 }
  const index = matchIndexFrom(matches, state.selection.from)
  useFind.setState({ matches, index, error: null })
  highlight(matches, index)
  if (select && index >= 0) goToMatch(index)
  return matches.length
}
/** Index of the first result at or after a place in the body (results outside the body come after all of it), wrapping to 0; -1 without results. */
export function matchIndexFrom(matches: Pick<core.FindMatch, 'from' | 'to' | 'story'>[], pos: number): number {
  if (!matches.length) return -1
  const i = matches.findIndex(m => m.story || m.from >= pos)
  return i < 0 ? 0 : i
}

export function findNext(dir: 1 | -1 = 1): boolean {
  const s = useFind.getState()
  if (!s.matches.length) { refreshFind() }
  const { matches, index: cur, error, query } = useFind.getState()
  if (!matches.length) { toast(error ?? (hasSearch() ? query ? `No results for "${query}".` : 'No results.' : 'Type something to search for.')); return false }
  const sel = docState().selection, at = matches[cur]
  const onCurrent = at && (at.story ? openStory === at : at.from === sel.from && at.to === sel.to)
  let index: number
  if (onCurrent) index = (cur + dir + matches.length) % matches.length
  else if (dir > 0) index = matchIndexFrom(matches, sel.to > sel.from ? sel.from + 1 : sel.from)
  else { const before = [...matches].reverse().findIndex(m => !m.story && m.to <= sel.from); index = before < 0 ? matches.length - 1 : matches.length - 1 - before }
  goToMatch(index)
  return true
}

export function goToMatch(index: number): void {
  const { matches } = useFind.getState()
  const m = matches[index]
  if (!m) return
  useFind.setState({ index })
  highlight(matches, index)
  if (openStory || useEditorView.getState().headerFooter) closeStories()
  openStory = m.story ? m : null
  if (m.story) showStoryMatch(m); else selectRange(m.from, m.to, false)
}

/** Replace the current match (if it is the selected one), then move to the next one. */
export function replaceCurrent(replacement: string, format: core.FindFormat | null = null): boolean {
  const { matches, index } = useFind.getState()
  const sel = docState().selection
  const m = matches[index]
  if (!m || (m.story ? openStory !== m : m.from !== sel.from || m.to !== sel.to)) return findNext(1)
  if (m.story) { closeStories(); openStory = null }
  const before = docState().doc.content.size
  exec(core.replaceMatches([m], findSpec(), { text: replacement, format }), false)
  refreshFind()
  const after = useFind.getState().matches
  if (!after.length) return true
  // Go on after the replacement, also when it contains the text being searched for.
  if (m.story) { const next = after.findIndex(x => core.sameStory(x.story, m.story) ? x.from >= m.from + (replacement ? 1 : 0) : Boolean(x.story) && matches.findIndex(o => core.sameStory(o.story, x.story)) > index); goToMatch(next < 0 ? 0 : next) }
  else goToMatch(matchIndexFrom(after, m.to + docState().doc.content.size - before))
  return true
}

export function replaceAllMatches(replacement: string, format: core.FindFormat | null = null): number {
  if (!hasSearch()) return 0
  if (openStory) { closeStories(); openStory = null }
  const count = refreshFind(), { matches, error, query } = useFind.getState(), before = docState().doc
  if (count) exec(core.replaceMatches(matches, findSpec(), { text: replacement, format }), false)
  refreshFind()
  // A protected document refuses the change (and says why).
  if (count && textLocked(docState()) && docState().doc === before) { reportBlocked(docState()); return 0 }
  toast(count ? `All done. We made ${count} replacement${count === 1 ? '' : 's'}.` : error ?? (query ? `No results for "${query}".` : 'No results.'))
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
  openStory = null
  clearSearchHighlights()
}
