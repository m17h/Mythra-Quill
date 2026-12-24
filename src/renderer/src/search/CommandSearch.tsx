/**
 * Command search ("Tell me"): type what you want to do, press Enter. Lists commands, their choices, styles,
 * fonts and places in the document; the last line hands the question to Claude.
 */
import { useDeferredValue, useEffect, useMemo, useRef, useState, type JSX, type ReactNode } from 'react'
import { ArrowRight, Check, FileText, Search } from 'lucide-react'
import { shortcutLabel } from '@renderer/state/ui'
import { useDoc } from '@renderer/state/doc'
import { useFind } from '@renderer/state/find'
import { commandIcon } from '@renderer/commands/icons'
import { run } from '@renderer/commands/registry'
import { focusEditor } from '@renderer/commands/focus'
import { selectRange } from '@renderer/commands/actions/common'
import { ClaudeLogo } from '@renderer/claude/ClaudeLogo'
import { askClaude } from '@renderer/claude/ask'
import { useFonts } from '@renderer/toolbar/fonts'
import { MOTION, motionState, usePresence } from '@renderer/motion/presence'
import { shortcutFor } from '@renderer/commands/shortcuts'
import { matchRanges } from './fuzzy'
import { commandItems, fontItem, itemChecked, itemEnabled, rankItems, runItem, styleItems, textHits, type SearchItem, type TextHit } from './items'
import { closeCommandSearch, useCommandSearch } from './store'
import './search.css'

type Row =
  | { kind: 'heading'; label: string }
  | { kind: 'item'; item: SearchItem; enabled: boolean }
  | { kind: 'text'; hit: TextHit }
  | { kind: 'find'; query: string }
  | { kind: 'claude'; query: string }

/** Offered while nothing has been used yet, so the box is never empty. */
const SUGGESTED = ['format.font', 'insert.table', 'insert.image', 'insert.pageBreak', 'review.wordCount', 'file.exportPdf', 'help.shortcuts']

export function Emphasis({ text, query }: { text: string; query: string }): JSX.Element {
  const out: ReactNode[] = []
  let at = 0
  for (const [a, b] of matchRanges(query, text)) { out.push(text.slice(at, a), <b key={a}>{text.slice(a, b)}</b>); at = b }
  out.push(text.slice(at))
  return <>{out}</>
}

/** Leave the box first, then act: commands look at the focus and the selection in the document. */
function leaveAnd(action: () => void): void {
  closeCommandSearch()
  focusEditor()
  action()
}

function Panel({ closing }: { closing: boolean }): JSX.Element {
  const initial = useCommandSearch.getState().query
  const recent = useCommandSearch(s => s.recent)
  const [query, setQuery] = useState(initial)
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement>(null), list = useRef<HTMLDivElement>(null)
  // The list may lag a frame behind the typing on a slow machine; the input never does.
  const q = useDeferredValue(query).trim()
  const doc = useDoc(s => s.state.doc)
  const items = useMemo(commandItems, [])
  const fonts = useFonts(s => s.fonts)
  const all = useMemo(() => [...items, ...styleItems(doc), ...fonts.map(fontItem)], [items, doc, fonts])
  const [textQuery, setTextQuery] = useState('')
  useEffect(() => { const t = setTimeout(() => setTextQuery(q), 120); return () => clearTimeout(t) }, [q])
  const hits = useMemo(() => textHits(doc, textQuery), [doc, textQuery])

  const rows = useMemo<Row[]>(() => {
    const row = (item: SearchItem): Row => ({ kind: 'item', item, enabled: itemEnabled(item) })
    if (!q) {
      const used = recent.map(k => all.find(i => i.key === k)).filter((i): i is SearchItem => Boolean(i)).slice(0, 7)
      const list = used.length ? used : SUGGESTED.map(k => items.find(i => i.key === k)).filter((i): i is SearchItem => Boolean(i))
      return [{ kind: 'heading', label: used.length ? 'Recently used' : 'Try' }, ...list.map(row)]
    }
    const found = rankItems(all, q, recent).map(row)
    const text = textQuery === q ? hits : []
    return [
      ...(found.length ? [{ kind: 'heading' as const, label: 'Commands' }, ...found] : []),
      ...(text.length ? [{ kind: 'heading' as const, label: 'In this document' }, ...text.map(hit => ({ kind: 'text' as const, hit }))] : []),
      { kind: 'heading', label: 'More' }, { kind: 'find', query: q }, { kind: 'claude', query: q }
    ]
  }, [q, all, items, recent, hits, textQuery])
  const selectable = useMemo(() => rows.flatMap((r, i) => r.kind === 'heading' ? [] : [i]), [rows])
  const current = selectable[Math.min(active, selectable.length - 1)] ?? -1

  useEffect(() => { setActive(0) }, [q])
  useEffect(() => { input.current?.focus({ preventScroll: true }); input.current?.select() }, [])
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }) }, [current])

  const activate = (r: Row | undefined) => {
    if (!r || r.kind === 'heading') return
    if (r.kind === 'item') { if (r.enabled) leaveAnd(() => runItem(r.item)) }
    else if (r.kind === 'text') leaveAnd(() => selectRange(r.hit.from, r.hit.to))
    else if (r.kind === 'find') leaveAnd(() => { run('edit.find'); useFind.getState().set({ query: r.query }) })
    else { closeCommandSearch(); askClaude(r.query) }
  }
  const typed = query.trim()
  return <div className="cmd-search-layer" data-state={motionState(closing)} inert={closing} onMouseDown={e => { if (e.target === e.currentTarget) { closeCommandSearch(); focusEditor() } }}>
    <div className="cmd-search" role="dialog" aria-label="Search commands" data-motion="pop" data-state={motionState(closing)}
      onKeyDown={e => {
        e.stopPropagation()
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Escape') { e.preventDefault(); if (query) setQuery(''); else { closeCommandSearch(); focusEditor() } }
        else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const n = selectable.length; if (n) setActive(a => (Math.min(a, n - 1) + (e.key === 'ArrowDown' ? 1 : n - 1)) % n) }
        else if (e.key === 'PageDown') { e.preventDefault(); setActive(a => Math.min(selectable.length - 1, a + 6)) }
        else if (e.key === 'PageUp') { e.preventDefault(); setActive(a => Math.max(0, a - 6)) }
        // Enter right after typing: act on what was typed, not on the list still catching up.
        else if (e.key === 'Enter') { e.preventDefault(); if (typed === q) activate(rows[current]); else { const best = rankItems(all, typed, recent, itemEnabled, 1)[0]; activate(best ? { kind: 'item', item: best, enabled: itemEnabled(best) } : { kind: 'claude', query: typed }) } }
        else if (e.key === 'Tab') e.preventDefault()
      }}>
      <div className="cmd-search-box">
        <Search size={16} />
        <input ref={input} value={query} role="combobox" aria-expanded="true" aria-controls="cmd-search-list" aria-activedescendant={current >= 0 ? `cmd-search-${current}` : undefined} aria-label="Search commands, styles and text"
          placeholder="Search for a command, a style or text, or ask Claude" spellCheck={false} autoComplete="off" onChange={e => setQuery(e.target.value)} />
      </div>
      <div ref={list} id="cmd-search-list" className="cmd-search-list" role="listbox" aria-label="Results">
        {rows.map((r, i) => r.kind === 'heading'
          ? <div key={`h${r.label}`} className="cmd-search-heading" role="presentation">{r.label}</div>
          : <RowView key={i} id={`cmd-search-${i}`} row={r} query={q} selected={i === current} onHover={() => setActive(selectable.indexOf(i))} onPick={() => activate(r)} />)}
      </div>
    </div>
  </div>
}

function RowView({ id, row, query, selected, onHover, onPick }: { id: string; row: Exclude<Row, { kind: 'heading' }>; query: string; selected: boolean; onHover: () => void; onPick: () => void }): JSX.Element {
  const disabled = row.kind === 'item' && !row.enabled
  let icon: ReactNode, main: ReactNode, side: ReactNode = null
  if (row.kind === 'item') {
    const it = row.item, Icon = commandIcon(it.command), keys = it.arg === undefined ? shortcutFor(it.command) ?? (it.command.startsWith('file.') ? it.shortcut : undefined) : shortcutFor(it.command, it.arg)
    icon = it.swatch ? <span className="cmd-search-swatch" style={{ background: it.swatch }} /> : itemChecked(it) ? <Check size={15} /> : <Icon size={15} strokeWidth={1.75} />
    main = <><span className="cmd-search-title"><Emphasis text={it.title} query={query} /></span>
      {it.command === 'format.fontFamily' ? <span className="cmd-search-note" style={{ fontFamily: `"${String(it.arg)}"` }}>AaBbCc</span> : it.description && <span className="cmd-search-note">{it.description}</span>}</>
    side = <>{disabled ? <span className="cmd-search-group">Not available now</span> : <span className="cmd-search-group">{it.group}</span>}{keys && <kbd>{shortcutLabel(keys)}</kbd>}</>
  } else if (row.kind === 'text') {
    icon = <FileText size={15} strokeWidth={1.75} />
    main = <span className="cmd-search-snippet">{row.hit.before}<b>{row.hit.match}</b>{row.hit.after}</span>
  } else if (row.kind === 'find') {
    icon = <Search size={15} strokeWidth={1.75} />
    main = <span className="cmd-search-title">Find “{row.query}” in the document</span>
  } else {
    icon = <ClaudeLogo size={15} />
    main = <span className="cmd-search-title">Ask Claude: <b>{row.query}</b></span>
    side = <ArrowRight size={14} />
  }
  return <div id={id} role="option" aria-selected={selected} aria-disabled={disabled || undefined} className={`cmd-search-row ${selected ? 'active' : ''} ${disabled ? 'disabled' : ''}`}
    onMouseMove={selected ? undefined : onHover} onMouseDown={e => e.preventDefault()} onClick={onPick}>
    <span className="cmd-search-icon">{icon}</span><span className="cmd-search-main">{main}</span><span className="cmd-search-side">{side}</span>
  </div>
}

export function CommandSearch(): JSX.Element | null {
  const open = useCommandSearch(s => s.open)
  const { mounted, closing } = usePresence(open, MOTION.fast)
  return mounted ? <Panel closing={closing} /> : null
}
