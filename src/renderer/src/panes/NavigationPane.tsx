/** Navigation pane: search box with Headings, Pages and Results tabs (Word's left pane). */
import { useEffect, useMemo, type JSX } from 'react'
import { ChevronDown, ChevronUp, Search, SlidersHorizontal, X } from 'lucide-react'
import { matchDoc, outlineOf, outlineSectionAt, type FindMatch } from '@core/commands'
import { useDoc } from '@renderer/state/doc'
import { openMenuAt, useUi } from '@renderer/state/ui'
import { acquireFind, endFind, findNext, goToMatch, refreshFind, useFind } from '@renderer/state/find'
import { selectRange } from '@renderer/commands/actions/common'
import { useEditorView } from '@renderer/editor/viewState'
import { pageBoxes } from '@renderer/views/pageClone'
import { PageTile } from '@renderer/views/PageTile'
import { posOfPage } from '@renderer/state/pages'
import { NavHeadings } from './NavHeadings'
import { useNav, type NavTab } from './navState'
import { VirtualList } from './VirtualList'
import './navigation.css'

export { currentHeadingIndex, stableOutline, visibleOutline } from './outlineList'

const RESULT = 68
const STORY = { headers: 'Header', footers: 'Footer', footnote: 'Footnote', endnote: 'Endnote' }

/** Words around a result, and where it is. */
export function resultContext(m: FindMatch): { before: string; match: string; after: string; place: string } {
  const { state, layout } = useDoc.getState(), doc = matchDoc(state.doc, m)
  if (m.to > doc.content.size) return { before: '', match: '', after: '', place: '' }
  const $f = doc.resolve(m.from), $t = doc.resolve(m.to), text = (a: number, b: number): string => doc.textBetween(a, b, ' ', n => n.type.name === 'tab' ? ' ' : '')
  const start = Math.max($f.start(), m.from - 34), end = Math.min($t.end(), m.to + 90)
  const page = layout?.pageOfPos(m.story?.kind === 'note' ? m.story.pos : m.from)
  const place = m.story && m.story.kind !== 'note' ? STORY[m.story.kind]
    : [page ? `Page ${page}` : '', m.story?.kind === 'note' ? STORY[m.story.note] : outlineSectionAt(state.doc, m.from)?.entry.text ?? ''].filter(Boolean).join(' · ')
  // Start at a whole word, unless one long word fills the space.
  const cut = start > $f.start(), lead = cut ? '…' + text(start, m.from).replace(/^\S{1,15}\s+(?=\S)/, '') : text(start, m.from)
  return { before: lead, match: text(m.from, m.to) || '¶', after: text(m.to, end), place }
}

function Results(): JSX.Element {
  const { query, matches, index } = useFind()
  if (!query) return <div className="pane-body"><p className="pane-empty">Type in the box above to search. Results show up here with the words around them.</p></div>
  if (!matches.length) return <div className="pane-body"><p className="pane-empty">No matches for “{query}”.</p></div>
  return <VirtualList className="pane-body nav-results" role="list" aria-label="Results" count={matches.length} rowHeight={RESULT} reveal={index} row={i => {
    const m = matches[i], c = resultContext(m)
    return <div key={i} role="listitem" style={{ height: RESULT }}><button type="button" className={`nav-result ${i === index ? 'active' : ''}`} aria-current={i === index || undefined} onClick={() => goToMatch(i)}
      onKeyDown={e => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const next = (e.currentTarget.parentElement?.[e.key === 'ArrowDown' ? 'nextElementSibling' : 'previousElementSibling'])?.querySelector('button'); next?.focus() } }}>
      <small>{c.place}</small><span>{c.before}<mark>{c.match}</mark>{c.after}</span></button></div>
  }} />
}

const TILE = 112
function Pages(): JSX.Element {
  const layout = useDoc(s => s.layout), view = useDoc(s => s.view), current = useDoc(s => s.layout?.currentPage ?? 1)
  const matches = useFind(s => s.matches), query = useFind(s => s.query)
  const mode = useEditorView(s => s.mode)
  const pages = useMemo(() => view && mode === 'print' ? pageBoxes(view) : [], [layout, view, mode])
  // As in Word, a search leaves the pages that have a result.
  const only = useMemo(() => query && matches.length ? new Set(matches.map(m => m.story ? null : layout?.pageOfPos(m.from))) : null, [matches, query, layout])
  if (mode !== 'print') return <div className="pane-body"><p className="pane-empty">Pages are shown in Print Layout.<button type="button" className="btn" onClick={() => useEditorView.getState().set({ mode: 'print' })}>Switch to Print Layout</button></p></div>
  const shown = only ? pages.filter(p => only.has(p.index + 1)) : pages
  return <div className="pane-body nav-pages" role="group" aria-label="Pages">
    {only && <p className="muted small">Pages with results: {shown.length} of {pages.length}</p>}
    <div className="nav-pages-grid">{shown.map(p => <PageTile key={p.index} page={p} scale={TILE / Math.max(p.width, p.height * 0.77)} current={p.index + 1 === current} label={`Page ${p.index + 1}`} onOpen={() => { const pos = posOfPage(p.index + 1); if (pos !== null) selectRange(pos) }} />)}</div>
  </div>
}

const TABS: [NavTab, string][] = [['headings', 'Headings'], ['pages', 'Pages'], ['results', 'Results']]

export function NavigationPane(): JSX.Element {
  const { query, matches, index, opts, error } = useFind()
  const tab = useNav(s => s.tab), setTab = (t: NavTab): void => useNav.setState({ tab: t })
  useEffect(() => {
    if (!query) { endFind(); return }
    // Searching a long document on every letter would hold up typing in the box.
    const long = useDoc.getState().state.doc.content.size > 200_000
    const t = setTimeout(() => refreshFind(), long ? 120 : 0)
    if (useNav.getState().tab === 'headings' && !outlineOf(useDoc.getState().state.doc).length) setTab('results')
    return () => clearTimeout(t)
  }, [query, opts])
  // Search results follow edits, once typing pauses.
  useEffect(() => {
    if (!query) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const unsubscribe = useDoc.subscribe((st, prev) => {
      if (st.version !== prev.version) { clearTimeout(timer); timer = setTimeout(() => refreshFind(), 250) }
    })
    return () => { unsubscribe(); clearTimeout(timer) }
  }, [query])
  useEffect(() => acquireFind(), [])
  const set = (key: keyof typeof opts, extra = {}): void => useFind.getState().set({ opts: { ...opts, [key]: !opts[key], ...extra } })
  const changed = Object.values(opts).some(Boolean)
  return <aside className="pane nav-pane" aria-label="Navigation">
    <header className="pane-header"><strong>Navigation</strong><button type="button" className="icon-btn" aria-label="Close navigation pane" title="Close" onClick={() => useUi.getState().set({ showNavigation: false })}><X size={14} /></button></header>
    <div className="nav-search"><Search size={13} aria-hidden="true" />
      <input placeholder="Search document" aria-label="Search document" value={query} onChange={e => { useFind.getState().set({ query: e.target.value }); if (e.target.value && useNav.getState().tab === 'headings') setTab('results') }}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); findNext(e.shiftKey ? -1 : 1) } else if (e.key === 'Escape' && query) { e.preventDefault(); useFind.getState().set({ query: '' }) } }} />
      {query && <button type="button" className="icon-btn" aria-label="Clear search" title="Clear" onClick={() => useFind.getState().set({ query: '' })}><X size={12} /></button>}
      <button type="button" className={`icon-btn ${changed ? 'active' : ''}`} aria-label="Search options" title="Search options" aria-haspopup="menu" onClick={e => openMenuAt(e.currentTarget, [
        { label: 'Match Case', checked: opts.caseSensitive, action: () => set('caseSensitive') },
        { label: 'Find Whole Words Only', checked: opts.wholeWord, action: () => set('wholeWord') },
        { label: 'Use Wildcards', checked: Boolean(opts.wildcards), action: () => set('wildcards', { regex: false }) },
        { separator: true }, { label: 'Advanced Find…', command: 'edit.advancedFind' }, { label: 'Replace…', command: 'edit.replace' }, { label: 'Go To…', command: 'edit.goTo' }
      ])}><SlidersHorizontal size={13} /></button>
    </div>
    {query && <div className="nav-count small muted" aria-live="polite">{error ? <span className="error-text">{error}</span> : matches.length ? `Result ${index + 1} of ${matches.length}` : 'No results'}
      <span className="flex" /><button type="button" className="icon-btn" aria-label="Previous result" title="Previous result" disabled={!matches.length} onClick={() => findNext(-1)}><ChevronUp size={14} /></button><button type="button" className="icon-btn" aria-label="Next result" title="Next result" disabled={!matches.length} onClick={() => findNext(1)}><ChevronDown size={14} /></button></div>}
    <div className="tabs-row" role="tablist" onKeyDown={e => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (d) { e.preventDefault(); const next = TABS[(TABS.findIndex(t => t[0] === tab) + d + 3) % 3][0]; setTab(next); (e.currentTarget.querySelector(`[data-nav="${next}"]`) as HTMLElement | null)?.focus() } }}>
      {TABS.map(([id, label]) => <button key={id} type="button" role="tab" data-nav={id} aria-selected={tab === id} tabIndex={tab === id ? 0 : -1} className={`tab ${tab === id ? 'active' : ''}`} onClick={() => setTab(id)}>{label}</button>)}</div>
    {tab === 'headings' ? <NavHeadings /> : tab === 'pages' ? <Pages /> : <Results />}
  </aside>
}
