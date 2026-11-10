/** Navigation pane: search box + Headings outline / search Results (Word's left pane). */
import { useEffect, useMemo, useState, type JSX } from 'react'
import { ChevronDown, ChevronRight, Search, X } from 'lucide-react'
import { documentOutline, type OutlineEntry } from '@core/model/document'
import { useDoc } from '@renderer/state/doc'
import { useUi } from '@renderer/state/ui'
import { acquireFind, endFind, findNext, goToMatch, refreshFind, useFind } from '@renderer/state/find'
import { selectRange } from '@renderer/commands/actions/common'

/** Index of the heading that contains `pos` (last heading starting at or before it), or -1. */
export function currentHeadingIndex(outline: OutlineEntry[], pos: number): number {
  let idx = -1
  for (let i = 0; i < outline.length; i++) { if (outline[i].pos <= pos) idx = i; else break }
  return idx
}
/** Hide entries nested under collapsed headings. */
export function visibleOutline(outline: OutlineEntry[], collapsed: Set<number>): { entry: OutlineEntry; index: number; hasChildren: boolean }[] {
  const out: { entry: OutlineEntry; index: number; hasChildren: boolean }[] = []
  let hideBelow = Infinity
  outline.forEach((entry, index) => {
    if (entry.level > hideBelow) return
    hideBelow = Infinity
    const hasChildren = outline[index + 1]?.level > entry.level
    out.push({ entry, index, hasChildren })
    if (hasChildren && collapsed.has(entry.pos)) hideBelow = entry.level
  })
  return out
}

export function NavigationPane(): JSX.Element {
  const doc = useDoc(s => s.state.doc)
  const selFrom = useDoc(s => s.state.selection.from)
  const version = useDoc(s => s.version)
  const { query, matches, index } = useFind()
  const [tab, setTab] = useState<'headings' | 'results'>('headings')
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set())
  const outline = useMemo(() => documentOutline(doc), [doc])
  const current = currentHeadingIndex(outline, selFrom)
  useEffect(() => { if (query) { refreshFind(); setTab('results') } else endFind() }, [query, version])
  useEffect(() => acquireFind(), [])
  const snippet = (m: { from: number; to: number }) => {
    const $f = doc.resolve(m.from)
    const start = $f.start(), end = $f.end()
    const before = doc.textBetween(Math.max(start, m.from - 30), m.from, ' ')
    const after = doc.textBetween(m.to, Math.min(end, m.to + 40), ' ')
    return <><span>{before.length >= 30 ? '…' : ''}{before}</span><mark>{doc.textBetween(m.from, m.to, ' ')}</mark><span>{after}</span></>
  }
  return <aside className="pane nav-pane" aria-label="Navigation">
    <header className="pane-header"><strong>Navigation</strong><button type="button" className="icon-btn" aria-label="Close navigation pane" onClick={() => useUi.getState().set({ showNavigation: false })}><X size={14} /></button></header>
    <div className="nav-search"><Search size={13} aria-hidden="true" />
      <input placeholder="Search document" aria-label="Search document" value={query} onChange={e => useFind.getState().set({ query: e.target.value })}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); findNext(e.shiftKey ? -1 : 1) } else if (e.key === 'Escape') { useFind.getState().set({ query: '' }) } }} />
      {query && <button type="button" className="icon-btn" aria-label="Clear search" onClick={() => useFind.getState().set({ query: '' })}><X size={12} /></button>}
    </div>
    {query && <div className="nav-count small muted" aria-live="polite">{matches.length ? `Result ${index + 1} of ${matches.length}` : 'No results'}
      <span className="flex" /><button type="button" className="icon-btn" aria-label="Previous result" disabled={!matches.length} onClick={() => findNext(-1)}>▲</button><button type="button" className="icon-btn" aria-label="Next result" disabled={!matches.length} onClick={() => findNext(1)}>▼</button></div>}
    <div className="tabs-row" role="tablist"><button type="button" role="tab" aria-selected={tab === 'headings'} className={`tab ${tab === 'headings' ? 'active' : ''}`} onClick={() => setTab('headings')}>Headings</button><button type="button" role="tab" aria-selected={tab === 'results'} className={`tab ${tab === 'results' ? 'active' : ''}`} onClick={() => setTab('results')}>Results</button></div>
    <div className="pane-body" role={tab === 'headings' ? 'tree' : 'list'}>
      {tab === 'headings' && (outline.length ? visibleOutline(outline, collapsed).map(({ entry, index: i, hasChildren }) =>
        <div key={entry.pos} role="treeitem" aria-level={entry.level} aria-selected={i === current} aria-expanded={hasChildren ? !collapsed.has(entry.pos) : undefined}
          className={`nav-heading ${i === current ? 'active' : ''}`} style={{ paddingLeft: 4 + (entry.level - 1) * 14 }} tabIndex={0}
          onClick={() => selectRange(entry.pos + 1)} onKeyDown={e => { if (e.key === 'Enter') selectRange(entry.pos + 1) }}>
          {hasChildren ? <button type="button" className="nav-toggle" aria-label={collapsed.has(entry.pos) ? 'Expand' : 'Collapse'} onClick={e => { e.stopPropagation(); setCollapsed(c => { const n = new Set(c); if (n.has(entry.pos)) n.delete(entry.pos); else n.add(entry.pos); return n }) }}>{collapsed.has(entry.pos) ? <ChevronRight size={12} /> : <ChevronDown size={12} />}</button> : <span className="nav-toggle" />}
          <span className="nav-text">{entry.text || <i className="muted">(empty heading)</i>}</span>
        </div>)
        : <p className="pane-empty">Create an interactive outline of your document.<br /><br />It's a great way to keep track of where you are or quickly move your content around.<br /><br />To get started, go to the Home tab and apply Heading styles to the headings in your document.</p>)}
      {tab === 'results' && (query ? matches.length ? matches.slice(0, 500).map((m, i) => <div key={`${m.from}-${i}`} role="listitem" tabIndex={0} className={`nav-result ${i === index ? 'active' : ''}`} onClick={() => goToMatch(i)} onKeyDown={e => { if (e.key === 'Enter') goToMatch(i) }}>{snippet(m)}</div>) : <p className="pane-empty">No matches for “{query}”.</p> : <p className="pane-empty">Search for text in your document.</p>)}
    </div>
  </aside>
}
