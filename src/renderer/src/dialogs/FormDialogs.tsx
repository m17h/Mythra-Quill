/** Content Control Properties, and the passwords of Restrict Editing. */
import { useState, type JSX } from 'react'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { CONTROL_LABELS, DEFAULT_DATE_FORMAT, type ControlAttrs, type ControlItem } from '@core/model/controls'
import { formatDate } from '@core/model/dates'
import { docAttrs } from '@core/model/document'
import type { DocProtection } from '@core/model/schema'
import { setControlProperties } from '@core/commands/contentControls'
import { hashPassword, startProtection, stopProtection, verifyPassword } from '@core/protection'
import { docState, exec } from '@renderer/commands/focus'
import { toast } from '@renderer/state/ui'
import { closeDialog, Field, Modal } from './Modal'

const DATE_FORMATS = ['M/d/yyyy', 'MMMM d, yyyy', 'dddd, MMMM d, yyyy', 'd MMMM yyyy', 'dd/MM/yyyy', 'dd.MM.yyyy', 'yyyy-MM-dd', 'd-MMM-yy', 'MMM. d, yy']

export function ControlPropertiesDialog({ pos }: { pos: number }): JSX.Element | null {
  const [a] = useState(() => docState().doc.nodeAt(pos)?.attrs as ControlAttrs | undefined)
  const [title, setTitle] = useState(a?.title ?? ''), [tag, setTag] = useState(a?.tag ?? ''), [placeholder, setPlaceholder] = useState(a?.placeholder ?? '')
  const [items, setItems] = useState<ControlItem[]>(a?.items ?? []), [dateFormat, setDateFormat] = useState(a?.dateFormat ?? DEFAULT_DATE_FORMAT)
  const [multiLine, setMultiLine] = useState(a?.multiLine ?? false), [locked, setLocked] = useState(a?.locked ?? false), [contentLocked, setContentLocked] = useState(a?.contentLocked ?? false), [error, setError] = useState<string | null>(null)
  if (!a?.controlType) return null
  const list = a.controlType === 'dropdown' || a.controlType === 'combo', check = (label: string, value: boolean, set: (v: boolean) => void) => <label className="check"><input type="checkbox" checked={value} onChange={e => set(e.target.checked)} />{label}</label>
  const patch = (i: number, p: Partial<ControlItem>) => setItems(x => x.map((y, j) => j === i ? { ...y, ...p } : y))
  const move = (i: number, by: number) => setItems(x => { const n = x.slice(), [it] = n.splice(i, 1); n.splice(i + by, 0, it); return n })
  const ok = () => {
    try { return exec(setControlProperties(pos, { title: title.trim(), tag: tag.trim(), locked, contentLocked, ...(a.controlType === 'checkbox' ? {} : { placeholder }), ...(list ? { items: items.filter(i => i.text.trim() || i.value.trim()) } : {}), ...(a.controlType === 'date' ? { dateFormat } : {}), ...(a.controlType === 'text' ? { multiLine } : {}) })) }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); return false }
  }
  return <Modal title={`Content Control Properties: ${CONTROL_LABELS[a.controlType]}`} width={500} onOk={ok}>
    <div className="row gap"><Field label="Title (shown when the control is active)" className="flex"><input maxLength={64} value={title} onChange={e => setTitle(e.target.value)} /></Field><Field label="Tag" className="flex"><input maxLength={64} value={tag} onChange={e => setTag(e.target.value)} /></Field></div>
    {a.controlType !== 'checkbox' && <Field label="Placeholder text"><input value={placeholder} onChange={e => setPlaceholder(e.target.value)} /></Field>}
    {a.controlType === 'text' && check('Allow more than one line', multiLine, setMultiLine)}
    {a.controlType === 'date' && <Field label={`Show the date like this: ${formatDate(new Date(), dateFormat || DEFAULT_DATE_FORMAT)}`}><input list="control-dates" value={dateFormat} onChange={e => setDateFormat(e.target.value)} /><datalist id="control-dates">{DATE_FORMATS.map(f => <option key={f} value={f}>{formatDate(new Date(), f)}</option>)}</datalist></Field>}
    {list && <fieldset className="box no-enter"><legend>List items</legend>
      <div className="control-items">{items.length > 0 && <div className="row gap muted small"><span className="flex">Shown text</span><span className="flex">Value (if different)</span><span style={{ width: 116 }} /></div>}
        {items.map((it, i) => <div className="row gap" key={i}>
          <input className="flex" aria-label={`Item ${i + 1} text`} value={it.text} onChange={e => patch(i, { text: e.target.value, ...(it.value === it.text ? { value: e.target.value } : {}) })} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); setItems(x => [...x, { text: '', value: '' }]) } }} autoFocus={i === items.length - 1 && !it.text} />
          <input className="flex" aria-label={`Item ${i + 1} value`} value={it.value === it.text ? '' : it.value} placeholder={it.text} onChange={e => patch(i, { value: e.target.value || it.text })} />
          <button type="button" className="icon-btn" aria-label={`Move item ${i + 1} up`} disabled={!i} onClick={() => move(i, -1)}><ArrowUp size={14} /></button><button type="button" className="icon-btn" aria-label={`Move item ${i + 1} down`} disabled={i === items.length - 1} onClick={() => move(i, 1)}><ArrowDown size={14} /></button>
          <button type="button" className="btn small-btn" onClick={() => setItems(x => x.filter((_, j) => j !== i))}>Remove</button></div>)}</div>
      <button type="button" className="btn small-btn" style={{ alignSelf: 'flex-start' }} onClick={() => setItems(x => [...x, { text: '', value: '' }])}>Add Item</button></fieldset>}
    <fieldset className="box"><legend>Locking</legend>{check('This control cannot be deleted', locked, setLocked)}{check('Its contents cannot be edited', contentLocked, setContentLocked)}</fieldset>
    {error && <p className="error" role="alert">{error}</p>}
  </Modal>
}

/** Start Enforcing Protection: an optional password, typed twice. */
export function StartProtectionDialog({ mode }: { mode: DocProtection['mode'] }): JSX.Element {
  const [a, setA] = useState(''), [b, setB] = useState(''), [busy, setBusy] = useState(false), differ = a !== b
  const ok = () => {
    setBusy(true)
    void hashPassword(a).then(password => { exec(startProtection({ mode, ...password }), false); closeDialog(); toast('Protection is on. Save the document to keep it.', 5000) }, e => { setBusy(false); toast(String(e)) })
    return false
  }
  return <Modal title="Start Enforcing Protection" width={400} onOk={ok} okDisabled={busy || differ} okLabel={busy ? 'Protecting…' : 'OK'}>
    <Field label="Enter new password (optional)"><input type="password" autoComplete="new-password" data-autofocus value={a} onChange={e => setA(e.target.value)} /></Field>
    <Field label="Reenter password to confirm"><input type="password" autoComplete="new-password" value={b} onChange={e => setB(e.target.value)} /></Field>
    {differ && b !== '' && <p className="error" role="alert">The passwords are not the same.</p>}
    <p className="muted small">Keep the password in a safe place: it cannot be recovered. The document is not encrypted, so this protects against accidental changes, not against someone determined.</p>
  </Modal>
}
export function StopProtectionDialog(): JSX.Element {
  const [value, setValue] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null)
  const ok = () => {
    const p = docAttrs(docState().doc).settings.protection
    if (!p) return true
    setBusy(true); setError(null)
    void verifyPassword(value, p).then(right => { setBusy(false); if (right) { exec(stopProtection, false); closeDialog() } else setError('The password is incorrect.') }, e => { setBusy(false); setError(e instanceof Error ? e.message : String(e)) })
    return false
  }
  return <Modal title="Unprotect Document" width={360} onOk={ok} okDisabled={busy} okLabel={busy ? 'Checking…' : 'OK'}>
    <Field label="Password"><input type="password" autoComplete="off" data-autofocus value={value} aria-invalid={error !== null} onChange={e => { setValue(e.target.value); setError(null) }} /></Field>
    {error && <p className="error" role="alert">{error}</p>}
  </Modal>
}
