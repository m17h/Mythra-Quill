/** Review > Compare > Compare… / Combine…: pick two documents, see the differences as tracked changes in a new window. */
import { useEffect, useRef, useState, type JSX } from 'react'
import { ArrowUpDown, LoaderCircle } from 'lucide-react'
import { DEFAULT_COMPARE_OPTIONS, type CompareOptions } from '@core/compare'
import { formatForPath } from '@core/io/paths'
import { documentTitle, useDoc } from '@renderer/state/doc'
import { authorName } from '@renderer/state/settings'
import { importOpened } from '@renderer/files/openFile'
import { fileInfo } from '@renderer/files/fileInfo'
import { startCompare, type CompareResultInfo } from '@renderer/compare/client'
import type { CompareSource } from '@renderer/compare/run'
import { Field, Modal, closeDialog } from './Modal'

const CURRENT = ':current', SAVED = ':saved', BROWSE = ':browse'
const nameOf = (path: string): string => path.split(/[\\/]/).at(-1)!
const TOGGLES: [keyof CompareOptions, string][] = [['caseChanges', 'Upper and lower case'], ['whiteSpace', 'White space'], ['formatting', 'Formatting'], ['tables', 'Tables'], ['headersFooters', 'Headers and footers'], ['footnotes', 'Footnotes and endnotes']]

export function CompareDialog({ mode }: { mode: 'compare' | 'combine' }): JSX.Element {
  const combine = mode === 'combine'
  const { filePath, dirty } = useDoc.getState(), title = documentTitle(), hasSaved = Boolean(filePath && dirty && formatForPath(filePath))
  const [docs, setDocs] = useState<{ open: string[]; recent: string[] }>({ open: [], recent: [] })
  const [picked, setPicked] = useState<string[]>([])
  const [original, setOriginal] = useState(hasSaved && !combine ? SAVED : ''), [revised, setRevised] = useState(CURRENT)
  const [options, setOptions] = useState<CompareOptions>({ ...DEFAULT_COMPARE_OPTIONS, author: authorName() })
  const [locked, setLocked] = useState<{ path: string; password: string; wrong: boolean } | null>(null), passwords = useRef(new Map<string, string>())
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const job = useRef<{ cancel(): void } | null>(null), live = useRef(true)
  useEffect(() => {
    live.current = true
    void window.api?.app?.documents?.().then(d => { if (live.current) setDocs({ open: d.open.filter(p => p !== filePath), recent: d.recent.filter(p => p !== filePath) }) }).catch(() => {})
    return () => { live.current = false; job.current?.cancel() }
  }, [])
  const pick = async (value: string, set: (v: string) => void): Promise<void> => {
    if (value !== BROWSE) { set(value); return }
    const path = await window.api.files.openDialog()
    if (!path) return
    if (path !== filePath && !docs.open.includes(path) && !docs.recent.includes(path)) setPicked(p => p.includes(path) ? p : [path, ...p])
    set(path === filePath ? dirty ? SAVED : CURRENT : path)
  }
  const label = (v: string): string => v === CURRENT ? title : v === SAVED ? `${title} (last saved)` : nameOf(v)
  /** `protection`: the password the source was opened with, so the result is protected too. */
  const load = async (v: string): Promise<{ source: CompareSource; protection: string | null } | null> => {
    if (v === CURRENT) return { source: { json: useDoc.getState().state.doc.toJSON() }, protection: fileInfo().protection }
    const path = v === SAVED ? filePath! : v, format = formatForPath(path)
    if (!format) throw new Error(`${nameOf(path)} is not a type of file Mythra Quill can open.`)
    const file = await window.api.files.open(path, passwords.current.get(path))
    if (file.status === 'unsupported') throw new Error(file.message)
    if (file.status === 'password') { passwords.current.delete(path); setLocked({ path, password: '', wrong: file.wrong }); return null }
    return { source: file.format === 'docx' ? { bytes: file.bytes } : { json: (await importOpened(file)).toJSON() }, protection: file.protection }
  }
  const start = async (): Promise<void> => {
    if (locked?.password) passwords.current.set(locked.path, locked.password)
    setBusy(true); setError(''); setLocked(null)
    try {
      const first = await load(original), second = first && await load(revised)
      if (!live.current || !first || !second) return
      const sources = { original: first.source, revised: second.source }
      const run = job.current = startCompare({ ...sources, options: { ...options, author: options.author.trim() || authorName() }, combine })
      const { bytes, summary } = await run.done
      if (!live.current) return
      const info: CompareResultInfo = { kind: mode, original: label(original), revised: label(revised), summary: { ...summary, notes: summary.notes.slice(0, 20) } }
      await window.api.app.openResult(bytes, JSON.stringify(info), second.protection ?? first.protection)
      closeDialog()
    } catch (err) { if (live.current) setError((err instanceof Error ? err.message : String(err)).replace(/^Error invoking remote method '[^']*': (?:\w*Error: )?/, '')) }
    finally { job.current = null; if (live.current) setBusy(false) }
  }
  const select = (name: string, value: string, set: (v: string) => void): JSX.Element => <Field label={name}>
    <select value={value} disabled={busy} title={value.startsWith(':') ? undefined : value} onChange={e => { void pick(e.target.value, set).catch(err => setError(String(err))) }}>
      <option value="" disabled>Choose a document</option>
      <optgroup label="This document"><option value={CURRENT}>{title}</option>{hasSaved && <option value={SAVED}>{title} (last saved)</option>}</optgroup>
      {picked.length > 0 && <optgroup label="Chosen">{picked.map(p => <option key={p} value={p}>{nameOf(p)}</option>)}</optgroup>}
      {docs.open.length > 0 && <optgroup label="Open in other windows (as last saved)">{docs.open.map(p => <option key={p} value={p}>{nameOf(p)}</option>)}</optgroup>}
      {docs.recent.length > 0 && <optgroup label="Recent">{docs.recent.map(p => <option key={p} value={p}>{nameOf(p)}</option>)}</optgroup>}
      <option value={BROWSE}>Browse…</option>
    </select></Field>
  const same = Boolean(original) && original === revised
  return <Modal title={combine ? 'Combine Documents' : 'Compare Documents'} width={460} onOk={() => { void start(); return false }} okLabel={combine ? 'Combine' : 'Compare'} okDisabled={busy || !original || !revised || same || Boolean(locked && !locked.password)}>
    <p className="muted small">{combine ? 'Brings two reviewers’ changes to the same document together. Tracked changes already in the documents are kept.' : 'Shows what changed from the original to the revised document as tracked changes. Tracked changes already in the documents are treated as accepted.'} The result opens in a new window; your documents stay as they are.</p>
    {select(combine ? 'First document' : 'Original document', original, setOriginal)}
    <div className="compare-swap"><button type="button" className="btn small-btn" disabled={busy || !original} onClick={() => { setOriginal(revised); setRevised(original) }}><ArrowUpDown size={12} /> Swap</button></div>
    {select(combine ? 'Second document' : 'Revised document', revised, setRevised)}
    <Field label="Label changes with"><input value={options.author} maxLength={100} disabled={busy} onChange={e => setOptions(o => ({ ...o, author: e.target.value }))} /></Field>
    <fieldset className="box" disabled={busy}><legend>What to compare</legend>
      <div className="compare-options">{TOGGLES.map(([key, text]) => <label key={key} className="check"><input type="checkbox" checked={Boolean(options[key])} onChange={e => setOptions(o => ({ ...o, [key]: e.target.checked }))} />{text}</label>)}</div>
      <div className="row gap compare-level"><span>Show changes by</span>{(['word', 'character'] as const).map(l => <label key={l} className="check"><input type="radio" name="compare-level" checked={options.level === l} onChange={() => setOptions(o => ({ ...o, level: l }))} />{l === 'word' ? 'Word' : 'Character'}</label>)}</div>
    </fieldset>
    {same && <p className="small muted">Choose two different documents.</p>}
    {locked && <Field label={`Password for ${nameOf(locked.path)}`}><input type="password" autoFocus value={locked.password} onChange={e => setLocked({ ...locked, password: e.target.value })} /></Field>}
    {locked?.wrong && !locked.password && <p className="small" role="alert" style={{ color: 'var(--danger)' }}>That password isn’t right. Try again.</p>}
    {busy && <p className="small" role="status"><LoaderCircle size={12} className="claude-spin" /> Comparing…</p>}
    {error && <p className="small" role="alert" style={{ color: 'var(--danger)' }}>{error}</p>}
  </Modal>
}
