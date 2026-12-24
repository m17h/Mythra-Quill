/** Help: searchable topics, the list of keyboard shortcuts, and What's New. All of it ships with the app. */
import { useEffect, useMemo, useRef, useState, type JSX } from 'react'
import { ArrowLeft, ChevronRight, Search } from 'lucide-react'
import { ClaudeLogo } from '@renderer/claude/ClaudeLogo'
import { askClaude } from '@renderer/claude/ask'
import { bindingRows, filterRows, Keys } from '@renderer/dialogs/CustomizeDialog'
import { Modal, Tabs, closeDialog } from '@renderer/dialogs/Modal'
import { isEnabled, run } from '@renderer/commands/registry'
import { keysFor, parseBinding, useShortcuts } from '@renderer/commands/shortcuts'
import { shortcutLabel, useUi } from '@renderer/state/ui'
import { blocksOf, inlineParts, searchHelp } from './search'
import { HELP_SECTIONS, HELP_TOPICS, type HelpTopic } from './topics'
import { WHATS_NEW } from './whatsNew'
import './help.css'

type Page = 'topics' | 'shortcuts' | 'new'

function Text({ s }: { s: string }): JSX.Element {
  return <>{inlineParts(s).map((p, i) => {
    if (!('key' in p)) return p.bold ? <strong key={i}>{p.text}</strong> : <span key={i}>{p.text}</span>
    const { command, arg } = parseBinding(p.key), keys = keysFor(arg === undefined ? command : p.key)[0]
    return keys ? <Keys key={i} keys={keys} /> : <em key={i}>(no shortcut)</em>
  })}</>
}
function Show({ show }: { show: { label: string; command: string; arg?: unknown } }): JSX.Element {
  return <button type="button" className="btn" disabled={!isEnabled(show.command, show.arg)} onClick={() => { closeDialog(); run(show.command, show.arg) }}>{show.label}</button>
}

function Topic({ topic, onBack }: { topic: HelpTopic; onBack: () => void }): JSX.Element {
  const head = useRef<HTMLHeadingElement>(null)
  useEffect(() => { head.current?.focus({ preventScroll: true }) }, [topic])
  return <article className="help-topic">
    <button type="button" className="help-back" onClick={onBack}><ArrowLeft size={14} />{topic.section}</button>
    <h2 ref={head} tabIndex={-1}>{topic.title}</h2>
    {blocksOf(topic.body).map((b, i) => b.kind === 'p' ? <p key={i}><Text s={b.text} /></p>
      : b.kind === 'ul' ? <ul key={i}>{b.items.map((t, j) => <li key={j}><Text s={t} /></li>)}</ul> : <ol key={i}>{b.items.map((t, j) => <li key={j}><Text s={t} /></li>)}</ol>)}
    {topic.show && <div className="row gap wrap">{topic.show.map(s => <Show key={s.label} show={s} />)}</div>}
  </article>
}

function Topics({ first, firstQuery }: { first?: string; firstQuery?: string }): JSX.Element {
  const [query, setQuery] = useState(firstQuery ?? '')
  const [open, setOpen] = useState<HelpTopic | null>(() => HELP_TOPICS.find(t => t.id === first) ?? null)
  const results = useMemo(() => searchHelp(query), [query])
  const link = (t: HelpTopic): JSX.Element => <button type="button" key={t.id} className="help-link" onClick={() => setOpen(t)}><span>{t.title}</span><ChevronRight size={14} /></button>
  const ask = (): void => { closeDialog(); askClaude(query.trim()) }
  return <>
    <label className="help-search"><Search size={15} /><input type="search" data-autofocus value={query} placeholder="Search help" aria-label="Search help" onChange={e => { setQuery(e.target.value); setOpen(null) }}
      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (results[0]) setOpen(results[0]); else if (query.trim()) ask() } }} /></label>
    <div className="help-page">
      {open ? <Topic topic={open} onBack={() => setOpen(null)} /> : query.trim() ? <div>
        <div role="status" className="muted small">{results.length ? `${results.length} topic${results.length === 1 ? '' : 's'}` : `Nothing in Help matches “${query.trim()}”.`}</div>
        {results.map(link)}
        <button type="button" className="help-link" onClick={ask}><ClaudeLogo size={15} /><span>Ask Claude: {query.trim()}</span><ChevronRight size={14} /></button>
      </div> : <div className="help-sections">{HELP_SECTIONS.map(s => <section key={s}><h3>{s}</h3>{HELP_TOPICS.filter(t => t.section === s).map(link)}</section>)}</div>}
    </div>
  </>
}

function ShortcutList(): JSX.Element {
  const store = useShortcuts()
  const [query, setQuery] = useState('')
  const rows = useMemo(() => bindingRows().filter(r => keysFor(r.id).length), [store])
  const shown = filterRows(rows, query, keysFor), groups = query.trim() ? [''] : [...new Set(shown.map(r => r.group))]
  return <>
    <label className="help-search"><Search size={15} /><input type="search" data-autofocus value={query} placeholder="Search by command or keys" aria-label="Search shortcuts" onChange={e => setQuery(e.target.value)} /></label>
    <div className="help-page help-keys" tabIndex={0} aria-label="Keyboard shortcuts">
      {groups.map(g => <section key={g}>{g && <h3>{g}</h3>}<dl>{shown.filter(r => !g || r.group === g).map(r => <div key={r.id}><dt>{r.title}</dt><dd aria-label={keysFor(r.id).map(shortcutLabel).join(', ')}>{keysFor(r.id).map(k => <Keys key={k} keys={k} />)}</dd></div>)}</dl></section>)}
      {!shown.length && <p className="muted">No shortcut matches “{query}”.</p>}
    </div>
  </>
}

function News({ onTopic }: { onTopic: (id: string) => void }): JSX.Element {
  return <div className="help-page help-news" tabIndex={0} aria-label="What’s New">{WHATS_NEW.map(v => <section key={v.version}><h2>Version {v.version}</h2>
    {v.items.map(it => <div key={it.title} className="help-news-item"><h3>{it.title}</h3><p>{it.text}</p><div className="row gap">{it.show && <Show show={it.show} />}{it.topic && <button type="button" className="btn link-btn" onClick={() => onTopic(it.topic!)}>Learn more</button>}</div></div>)}</section>)}</div>
}

export function HelpDialog({ page: first = 'topics', topic, query }: { page?: Page; topic?: string; query?: string }): JSX.Element {
  const [page, setPage] = useState<Page>(first)
  const [target, setTarget] = useState(topic)
  return <Modal title="Mythra Quill Help" width={680} className="help" footer={page === 'shortcuts' ? <button type="button" className="btn left" onClick={() => useUi.getState().openDialog({ type: 'customize', tab: 'keyboard' })}>Customize…</button> : undefined}>
    <Tabs tabs={[['topics', 'Help'], ['shortcuts', 'Keyboard Shortcuts'], ['new', 'What’s New']]} value={page} onChange={p => { setTarget(undefined); setPage(p) }} />
    {page === 'topics' ? <Topics key={target} first={target} firstQuery={query} /> : page === 'shortcuts' ? <ShortcutList /> : <News onTopic={id => { setTarget(id); setPage('topics') }} />}
  </Modal>
}
