/** File dialogs: password prompt, Encrypt with Password, PDF options, Inspect Document and Save as Template. */
import { useState, type JSX } from 'react'
import { Check, KeyRound, TriangleAlert } from 'lucide-react'
import * as core from '@core/commands'
import { docAttrs } from '@core/model/document'
import { docState, exec } from '@renderer/commands/focus'
import { documentTitle, useDoc } from '@renderer/state/doc'
import { toast } from '@renderer/state/ui'
import { fileCommand } from '@renderer/util/native'
import { encryptDocument, messageOf, removePassword, saveAsTemplate } from '@renderer/files/actions'
import { useFileInfo } from '@renderer/files/fileInfo'
import { closeDialog, Field, Modal } from './Modal'

export function OpenPasswordDialog({ name, wrong, onPassword }: { name: string; wrong: boolean; onPassword: (password: string | null) => void }): JSX.Element {
  const [password, setPassword] = useState('')
  return <Modal title="Password" width={380} okDisabled={!password} onOk={() => { onPassword(password) }} onCancel={() => onPassword(null)}>
    <p className="dlg-text">Enter the password to open “{name}”.</p>
    <Field label="Password"><input type="password" value={password} autoComplete="off" spellCheck={false} aria-invalid={wrong} onChange={e => setPassword(e.target.value)} data-autofocus /></Field>
    {wrong && <p className="dlg-error" role="alert">The password is incorrect. Check Caps Lock and try again.</p>}
  </Modal>
}

export function EncryptDialog(): JSX.Element {
  const has = useFileInfo(i => !!i.protection)
  const [password, setPassword] = useState(''), [again, setAgain] = useState(''), [error, setError] = useState('')
  const mismatch = again !== '' && again !== password
  const ok = () => {
    if (password !== again) { setError('The passwords don’t match.'); return false }
    void encryptDocument(password).then(closeDialog, e => setError(messageOf(e)))
    return false
  }
  return <Modal title="Encrypt with Password" width={420} okLabel={has ? 'Change Password' : 'OK'} okDisabled={!password || !again} onOk={ok}
    footer={has && <button type="button" className="btn danger" onClick={() => { removePassword(); closeDialog() }}>Remove Password</button>}>
    <p className="dlg-text">{has ? 'This document needs a password to open. Type a new one to change it, or remove it.' : 'Anyone who opens this document, here or in Word, will need the password.'}</p>
    <Field label={has ? 'New password' : 'Password'}><input type="password" value={password} autoComplete="new-password" maxLength={255} onChange={e => { setPassword(e.target.value); setError('') }} data-autofocus /></Field>
    <Field label="Reenter password"><input type="password" value={again} autoComplete="new-password" maxLength={255} aria-invalid={mismatch} onChange={e => { setAgain(e.target.value); setError('') }} /></Field>
    {error && <p className="dlg-error" role="alert">{error}</p>}
    <p className="dlg-note"><KeyRound size={14} />A lost password can’t be recovered. Passwords are case-sensitive. The document is protected from the next time you save it; earlier versions are then protected too.</p>
  </Modal>
}

export function ExportPdfDialog(): JSX.Element {
  const doc = docState().doc, layout = useDoc.getState().layout, meta = docAttrs(doc).metadata
  const [range, setRange] = useState<'all' | 'current' | 'pages'>('all'), [pages, setPages] = useState('')
  const [bookmarks, setBookmarks] = useState(true), [tagged, setTagged] = useState(true), [open, setOpen] = useState(true)
  const [title, setTitle] = useState(meta.title || documentTitle())
  const bad = range === 'pages' && !/^\s*(\d+\s*([-–]\s*\d*)?|[-–]\s*\d+)(\s*,\s*(\d+\s*([-–]\s*\d*)?|[-–]\s*\d+))*\s*$/.test(pages)
  const current = layout?.currentPage ?? 1, count = layout?.pageCount ?? 1
  return <Modal title="Export as PDF" width={420} okLabel="Export…" okDisabled={bad} onOk={() => { fileCommand('file.exportPdf', { pages: range === 'all' ? '' : range === 'current' ? String(current) : pages, bookmarks, tagged, open, title }) }}>
    <fieldset className="box"><legend>Pages</legend>
      <label className="check block"><input type="radio" name="pdf-range" checked={range === 'all'} onChange={() => setRange('all')} data-autofocus />All {count > 1 ? `${count} pages` : ''}</label>
      <label className="check block"><input type="radio" name="pdf-range" checked={range === 'current'} onChange={() => setRange('current')} />Current page ({current})</label>
      <span className="row gap"><label className="check"><input type="radio" name="pdf-range" checked={range === 'pages'} onChange={() => setRange('pages')} />Pages</label>
        <input type="text" className="flex" aria-label="Page numbers" placeholder="For example 1-3, 5" value={pages} onMouseDown={() => setRange('pages')} onChange={e => { setPages(e.target.value); setRange('pages') }} /></span>
    </fieldset>
    <fieldset className="box"><legend>Include</legend>
      <label className="check block"><input type="checkbox" checked={bookmarks} onChange={e => setBookmarks(e.target.checked)} />Bookmarks from headings</label>
      <label className="check block"><input type="checkbox" checked={tagged} onChange={e => setTagged(e.target.checked)} />Structure tags for accessibility</label>
    </fieldset>
    <Field label="Title"><input type="text" value={title} onChange={e => setTitle(e.target.value)} /></Field>
    <label className="check block"><input type="checkbox" checked={open} onChange={e => setOpen(e.target.checked)} />Open the PDF after exporting</label>
  </Modal>
}

export function InspectDialog(): JSX.Element {
  const doc = useDoc(s => s.state.doc), found = core.inspectDocument(doc)
  const parts = useFileInfo(i => i.leftOut)
  const [skip, setSkip] = useState<core.InspectItem[]>([])
  const chosen = found.filter(f => f.count > 0 && !skip.includes(f.item)).map(f => f.item)
  const remove = () => {
    if (!exec(core.removeInspected(chosen), false)) return false
    toast('Removed. Undo brings it back until you save and close.', 5000)
    return false
  }
  return <Modal title="Inspect Document" width={460} okLabel="Remove Selected" okDisabled={!chosen.length} cancelLabel="Close" onOk={remove}>
    <p className="dlg-text">Check for things you may not want to share. Selected items are removed from the document.</p>
    <div className="inspect-list">
      {found.map(f => <label key={f.item} className={`inspect-item ${f.count ? 'found' : ''}`}>
        {f.count ? <input type="checkbox" checked={!skip.includes(f.item)} onChange={e => setSkip(e.target.checked ? skip.filter(x => x !== f.item) : [...skip, f.item])} /> : <Check size={15} className="ok" aria-hidden="true" />}
        <span><strong>{f.label}</strong><small>{f.count ? f.item === 'changes' ? `${f.detail}. Removing accepts them.` : f.detail : 'None found'}</small></span>
      </label>)}
      <div className="inspect-item">{parts.length ? <TriangleAlert size={15} className="warn" aria-hidden="true" /> : <Check size={15} className="ok" aria-hidden="true" />}
        <span><strong>Custom XML data and macros</strong><small>{parts.length ? `The file on disk has ${parts.join(' and ')}. Files saved by Mythra Quill never contain ${parts.length > 1 ? 'them' : 'that'}.` : 'None found'}</small></span></div>
    </div>
  </Modal>
}

export function SaveTemplateDialog(): JSX.Element {
  const [name, setName] = useState(docAttrs(docState().doc).metadata.title || documentTitle())
  const [exists, setExists] = useState(''), [error, setError] = useState('')
  const replace = exists === name.trim() && exists !== ''
  const ok = () => {
    void saveAsTemplate(name.trim(), replace).then(saved => { if (saved) closeDialog(); else setExists(name.trim()) }, e => setError(messageOf(e)))
    return false
  }
  return <Modal title="Save as Template" width={420} okLabel={replace ? 'Replace' : 'Save'} okDisabled={!name.trim()} onOk={ok}
    footer={<button type="button" className="btn left" onClick={() => { closeDialog(); fileCommand('file.export', 'dotx') }}>Save to a File…</button>}>
    <Field label="Template name"><input type="text" value={name} maxLength={120} onChange={e => { setName(e.target.value); setError('') }} data-autofocus /></Field>
    {replace && <p className="dlg-error" role="alert">There already is a template called “{exists}”.</p>}
    {error && <p className="dlg-error" role="alert">{error}</p>}
    <p className="dlg-text muted">The template appears under My Templates in File › New. Documents made from it start with this text, these styles and this page setup.</p>
  </Modal>
}
