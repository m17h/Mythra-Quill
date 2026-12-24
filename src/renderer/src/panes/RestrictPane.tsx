/** Review > Restrict Editing, and the yellow bar of documents that are final or meant to be read only. */
import { useEffect, useState, type JSX } from 'react'
import type { DocProtection } from '@core/model/schema'
import { docAttrs } from '@core/model/document'
import { listControls } from '@core/commands/contentControls'
import { activeRestriction, hasPassword, onProtectionBlocked, stopProtection } from '@core/protection'
import { exec } from '@renderer/commands/focus'
import { run } from '@renderer/commands/registry'
import { useDoc } from '@renderer/state/doc'
import { toast, useUi } from '@renderer/state/ui'

const MODES: [DocProtection['mode'], string, string][] = [
  ['readOnly', 'No changes (Read only)', 'People can read this document but not change it.'],
  ['comments', 'Comments', 'People can add comments, but cannot change the text.'],
  ['trackedChanges', 'Tracked changes', 'People can edit, and every change is tracked. They cannot accept or reject changes, or turn tracking off.'],
  ['forms', 'Filling in forms', 'People can only fill in the form controls. Tab moves from one to the next.']
]
export function RestrictPane(): JSX.Element {
  const doc = useDoc(s => s.state.doc), protection = docAttrs(doc).settings.protection ?? null
  const [mode, setMode] = useState<DocProtection['mode']>('readOnly')
  const text = MODES.find(m => m[0] === (protection?.mode ?? mode))!
  const controls = mode === 'forms' && !protection ? listControls(doc).length : -1
  if (protection) return <div className="pane-body restrict-pane">
    <h4>Your permissions</h4><p><strong>{text[1]}</strong></p><p>{text[2]}</p>
    <button type="button" className="btn" onClick={() => { if (hasPassword(protection)) useUi.getState().openDialog({ type: 'stopProtection' }); else exec(stopProtection, false) }}>Stop Protection</button>
  </div>
  return <div className="pane-body restrict-pane">
    <h4>1. Editing restrictions</h4>
    <label htmlFor="restrict-mode">Allow only this type of editing in the document:</label>
    <select id="restrict-mode" className="pane-select" value={mode} onChange={e => setMode(e.target.value as DocProtection['mode'])}>{MODES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
    <p className="muted">{text[2]}</p>
    {controls === 0 && <p className="warn-note">This document has no form controls yet. Add them with Insert &gt; Forms.</p>}
    <h4>2. Start enforcement</h4>
    <p className="muted">Are you ready to apply these settings? You can turn them off later.</p>
    <button type="button" className="btn primary" onClick={() => useUi.getState().openDialog({ type: 'startProtection', mode })}>Yes, Start Enforcing Protection</button>
  </div>
}

const BAR = { final: ['Marked as Final', 'An author has marked this document as final to discourage editing.'], readOnlyRecommended: ['Read-Only', 'The author would like you to open this as read-only.'] } as const
export function ProtectionBar(): JSX.Element | null {
  const restriction = useDoc(s => activeRestriction(s.state))
  useEffect(() => { onProtectionBlocked(message => toast(message, 6000)); return () => onProtectionBlocked(null) }, [])
  if (restriction !== 'final' && restriction !== 'readOnlyRecommended') return null
  const [title, message] = BAR[restriction]
  return <div className="protect-bar" role="status"><strong>{title}</strong><span>{message}</span><button type="button" className="btn" onClick={() => run('review.editAnyway')}>Edit Anyway</button></div>
}
