/** Customize: keyboard shortcuts (search, assign, reset, conflicts) and the Quick Access Toolbar. */
import { useEffect, useMemo, useRef, useState, type JSX } from 'react'
import { ArrowDown, ArrowUp, Keyboard, Plus, RotateCcw, X } from 'lucide-react'
import { Modal, Tabs } from './Modal'
import { isMac, shortcutLabel, useUi } from '@renderer/state/ui'
import { useSettings } from '@renderer/state/settings'
import { commandIcon } from '@renderer/commands/icons'
import { commandDescription, commandGroup, commandTitle, plainLabel, runnableCommands } from '@renderer/commands/commandInfo'
import { getCommand } from '@renderer/commands/registry'
import { assignKeys, bindingId, conflictOf, defaultKeys, FIXED_COMMANDS, keysFor, keysFromEvent, keysProblem, parseBinding, resetAllKeys, resetKeys, useShortcuts } from '@renderer/commands/shortcuts'
import { SHORTCUTS } from '@renderer/commands/keyboard'
import { matchScore } from '@renderer/search/fuzzy'
import { resetQat, setQat } from '@renderer/toolbar/ribbonMenu'
import './customize.css'

export interface BindingRow { id: string; title: string; group: string; description?: string }

/** Characters that can't be read off a list. */
const CHARACTERS: Record<string, string> = { '\u00a0': 'Nonbreaking Space', '\u2011': 'Nonbreaking Hyphen', '–': 'En Dash (–)', '—': 'Em Dash (—)', '…': 'Ellipsis (…)', '©': 'Copyright (©)', '®': 'Registered (®)', '™': 'Trademark (™)' }
/** Name of a binding, its argument included ("Insert Symbol: —"). */
export function bindingTitle(id: string): string {
  const { command, arg } = parseBinding(id), title = plainLabel(commandTitle(command))
  if (arg === undefined) return title
  const choice = getCommand(command)?.choices?.().find(c => bindingId(command, c.arg) === id)?.label
  return `${title}: ${choice ?? CHARACTERS[String(arg)] ?? (typeof arg === 'object' ? Object.values(arg as object).join(', ') : String(arg))}`
}
/** Every command that can have a shortcut, and the shortcuts that run one with a fixed choice (Zoom, symbols). */
export function bindingRows(): BindingRow[] {
  const rows = new Map<string, BindingRow>(runnableCommands().map(c => [c.id, c]))
  for (const id of [...SHORTCUTS.filter(s => s.arg !== undefined).map(s => bindingId(s.command, s.arg)), ...Object.keys(useShortcuts.getState().overrides)]) {
    if (!rows.has(id)) rows.set(id, { id, title: bindingTitle(id), group: commandGroup(id), description: commandDescription(parseBinding(id).command) })
  }
  return [...rows.values()].sort((a, b) => a.group.localeCompare(b.group) || a.title.localeCompare(b.title))
}
/** Rows matching a search by name, group, or the keys themselves ("ctrl+b"). */
export function filterRows(rows: BindingRow[], query: string, keys: (id: string) => string[]): BindingRow[] {
  const q = query.trim()
  if (!q) return rows
  const squash = (s: string): string => s.toLowerCase().replace(/\s+/g, '')
  return rows.map(r => ({ r, score: keys(r.id).some(k => squash(shortcutLabel(k)).includes(squash(q))) ? 90 : matchScore(q, r.title, r.group) })).filter(x => x.score > 0).sort((a, b) => b.score - a.score).map(x => x.r)
}

export function Keys({ keys }: { keys: string }): JSX.Element { return <kbd className="key-chip">{shortcutLabel(keys)}</kbd> }

function KeyboardTab({ command }: { command?: string }): JSX.Element {
  const { overrides, menu } = useShortcuts()
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<string | null>(command ?? null)
  const [pressed, setPressed] = useState<string | null>(null)
  const list = useRef<HTMLDivElement>(null), capture = useRef<HTMLButtonElement>(null)
  const rows = useMemo(() => {
    const all = bindingRows()
    return command && !all.some(r => r.id === command) ? [{ id: command, title: bindingTitle(command), group: commandGroup(command), description: commandDescription(parseBinding(command).command) }, ...all] : all
  }, [overrides])
  const defaults = useMemo(() => defaultKeys(isMac(), menu), [menu])
  const shown = useMemo(() => filterRows(rows, query, keysFor), [rows, query, overrides, menu])
  const pick = (id: string): void => { setSelected(id); setPressed(null) }
  useEffect(() => { if (command) { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'center' }); capture.current?.focus() } }, [])
  const row = rows.find(r => r.id === selected), keys = row ? keysFor(row.id) : []
  const fixed = row ? FIXED_COMMANDS.has(row.id) : false
  const problem = pressed ? keysProblem(pressed) : null, clash = row && pressed && !problem ? conflictOf(pressed, row.id) : null
  const already = pressed !== null && keys.includes(pressed)
  const assign = (): void => { if (row && pressed && !problem && !already) { assignKeys(row.id, [pressed, ...keys]); setPressed(null) } }
  let group = ''
  return <div className="customize-keys no-enter">
    <div className="customize-list-col">
      <input type="search" value={query} data-autofocus={command ? undefined : true} placeholder="Search by command or keys" aria-label="Search shortcuts" onChange={e => setQuery(e.target.value)} />
      <div ref={list} className="customize-list" role="listbox" aria-label="Commands" tabIndex={0}
        onKeyDown={e => {
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
          e.preventDefault()
          const i = shown.findIndex(r => r.id === selected), next = shown[Math.max(0, Math.min(shown.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]
          if (next) { pick(next.id); requestAnimationFrame(() => list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })) }
        }}>
        {shown.map(r => {
          const heading = !query.trim() && r.group !== group ? (group = r.group) : null
          return <div key={r.id} role="presentation">{heading && <div className="customize-group" role="presentation">{heading}</div>}
            <div role="option" aria-selected={r.id === selected} className={`customize-row ${r.id === selected ? 'active' : ''}`} onClick={() => pick(r.id)} onDoubleClick={() => capture.current?.focus()}>
              <span>{r.title}</span>{overrides[r.id] && <em title="Changed by you">Changed</em>}<span className="customize-row-keys">{keysFor(r.id).slice(0, 2).map(k => <Keys key={k} keys={k} />)}</span></div></div>
        })}
        {!shown.length && <p className="muted customize-empty">No command matches “{query}”.</p>}
      </div>
    </div>
    <div className="customize-detail" aria-live="polite">
      {!row ? <p className="muted">Choose a command to see and change its shortcut.</p> : <>
        <h3>{row.title}</h3>
        {row.description && <p className="muted">{row.description}</p>}
        <div className="customize-current"><span>Current shortcuts</span>{keys.length ? keys.map(k => <span key={k} className="customize-key"><Keys keys={k} />{!fixed && <button type="button" className="icon-btn" aria-label={`Remove ${shortcutLabel(k)}`} title="Remove" onClick={() => assignKeys(row.id, keys.filter(x => x !== k))}><X size={12} /></button>}</span>) : <span className="muted">None</span>}</div>
        {fixed ? <p className="muted">This shortcut is the same in every app and can’t be changed.</p> : <>
          <span className="field-label">New shortcut</span>
          <button ref={capture} type="button" className="customize-capture" onKeyDown={e => {
            // Tab and Escape still leave the box and the dialog.
            if ((e.key === 'Tab' || e.key === 'Escape') && !e.ctrlKey && !e.altKey && !e.metaKey) return
            e.preventDefault(); e.stopPropagation()
            if (e.key === 'Enter' && !e.ctrlKey && !e.altKey && !e.metaKey && pressed) { assign(); return }
            const k = keysFromEvent(e.nativeEvent, isMac()); if (k) setPressed(k)
          }}>{pressed ? <Keys keys={pressed} /> : <span className="muted"><Keyboard size={14} /> Click here, then press the keys</span>}</button>
          {problem && <p className="error-text">{problem}</p>}
          {already && <p className="muted">That is already a shortcut for this command.</p>}
          {clash && <p className="customize-clash">Now used by <strong>{bindingTitle(clash)}</strong>. Assigning it here removes it there.</p>}
          <div className="row gap"><button type="button" className="btn primary" disabled={!pressed || Boolean(problem) || already} onClick={assign}>Assign</button>
            <button type="button" className="btn" disabled={!overrides[row.id]} onClick={() => { resetKeys(row.id); setPressed(null) }}>Reset</button></div>
          {overrides[row.id] && <p className="muted">Default: {(defaults.get(row.id) ?? []).map(shortcutLabel).join(', ') || 'none'}</p>}
        </>}
      </>}
    </div>
  </div>
}

function ToolbarTab(): JSX.Element {
  const qat = useSettings(s => s.qat)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<string | null>(qat[0] ?? null)
  const all = useMemo(runnableCommands, [])
  const shown = useMemo(() => filterRows([...all].sort((a, b) => a.title.localeCompare(b.title)), query, () => []), [all, query])
  const at = selected ? qat.indexOf(selected) : -1
  const move = (by: number): void => { const next = [...qat]; next.splice(at, 1); next.splice(at + by, 0, selected!); setQat(next) }
  const face = (id: string): JSX.Element => { const I = commandIcon(id); return <I size={15} strokeWidth={1.75} /> }
  return <div className="customize-toolbar">
    <div className="customize-list-col">
      <input type="search" value={query} data-autofocus placeholder="Search commands" aria-label="Search commands" onChange={e => setQuery(e.target.value)} />
      <div className="customize-list" role="list" aria-label="Available commands">
        {shown.map(c => <div key={c.id} role="listitem" className="customize-row">{face(c.id)}<span>{c.title}</span><button type="button" className="icon-btn" disabled={qat.includes(c.id)} aria-label={`Add ${c.title}`} title={qat.includes(c.id) ? 'Already on the toolbar' : 'Add to the toolbar'} onClick={() => { setQat([...qat, c.id]); setSelected(c.id) }}><Plus size={14} /></button></div>)}
        {!shown.length && <p className="muted customize-empty">No command matches “{query}”.</p>}
      </div>
    </div>
    <div className="customize-list-col">
      <span className="field-label">On the toolbar</span>
      <div className="customize-list" role="listbox" aria-label="Quick Access Toolbar" tabIndex={0} onKeyDown={e => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setSelected(qat[Math.max(0, Math.min(qat.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))] ?? null) } else if (e.key === 'Delete' && at >= 0) setQat(qat.filter(x => x !== selected)) }}>
        {qat.map(id => <div key={id} role="option" aria-selected={id === selected} className={`customize-row ${id === selected ? 'active' : ''}`} onClick={() => setSelected(id)}>{face(parseBinding(id).command)}<span>{bindingTitle(id)}</span></div>)}
        {!qat.length && <p className="muted customize-empty">The toolbar is empty.</p>}
      </div>
      <div className="row gap">
        <button type="button" className="btn small-btn" disabled={at < 1} onClick={() => move(-1)}><ArrowUp size={13} />Move Up</button>
        <button type="button" className="btn small-btn" disabled={at < 0 || at === qat.length - 1} onClick={() => move(1)}><ArrowDown size={13} />Move Down</button>
        <button type="button" className="btn small-btn" disabled={at < 0} onClick={() => { setQat(qat.filter(x => x !== selected)); setSelected(qat[at + 1] ?? qat[at - 1] ?? null) }}>Remove</button>
      </div>
      <p className="muted small">You can also right-click any ribbon button and choose Add to Quick Access Toolbar.</p>
    </div>
  </div>
}

export function CustomizeDialog({ tab: first, command }: { tab: 'keyboard' | 'toolbar'; command?: string }): JSX.Element {
  const [tab, setTab] = useState(first)
  const [confirming, setConfirming] = useState(false)
  const changed = useShortcuts(s => Object.keys(s.overrides).length)
  return <Modal title="Customize" width={760} className="customize" footer={tab === 'toolbar'
    ? <button type="button" className="btn left" onClick={resetQat}><RotateCcw size={13} />Reset Toolbar</button>
    : <><button type="button" className="btn left" disabled={!changed} onClick={() => { if (confirming) resetAllKeys(); setConfirming(!confirming) }}><RotateCcw size={13} />{confirming ? `Reset ${changed} changed shortcut${changed === 1 ? '' : 's'}?` : 'Reset All Shortcuts'}</button>
      <button type="button" className="btn" onClick={() => useUi.getState().openDialog({ type: 'help', page: 'shortcuts' })}>View as List</button></>}>
    <Tabs tabs={[['keyboard', 'Keyboard Shortcuts'], ['toolbar', 'Quick Access Toolbar']]} value={tab} onChange={setTab} />
    {tab === 'keyboard' ? <KeyboardTab command={command} /> : <ToolbarTab />}
  </Modal>
}
