/** Alt Text (picture right-click menu, Picture Format, Accessibility Checker), with a suggestion from Claude. */
import { useEffect, useRef, useState, type JSX } from 'react'
import { LoaderCircle } from 'lucide-react'
import { useDoc } from '@renderer/state/doc'
import { exec } from '@renderer/commands/focus'
import { setObjectAttrs } from '@renderer/commands/actions/tables'
import { ClaudeLogo } from '@renderer/claude/ClaudeLogo'
import { canDescribe, suggestAltText } from '@renderer/claude/quick/altText'
import { Field, Modal } from './Modal'

export function AltTextDialog({ pos }: { pos: number }): JSX.Element {
  const [node] = useState(() => useDoc.getState().state.doc.nodeAt(pos))
  const key = node && 'alt' in node.attrs ? 'alt' : 'title'
  const [text, setText] = useState(String(node?.attrs[key] ?? ''))
  const [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const job = useRef<ReturnType<typeof suggestAltText> | null>(null)
  useEffect(() => () => job.current?.cancel(), [])
  const suggest = (): void => {
    if (!node) return
    setBusy(true); setError('')
    const mine = job.current = suggestAltText(node, pos)
    mine.done.then(t => { if (job.current === mine) setText(t) }, err => { if (job.current === mine) setError(err instanceof Error ? err.message : String(err)) }).finally(() => { if (job.current === mine) setBusy(false) })
  }
  // The dialog is modal, but Claude's panel may edit meanwhile: only change the object it was opened for.
  const save = (): void => { if (node && useDoc.getState().state.doc.nodeAt(pos)?.eq(node)) exec(setObjectAttrs(pos, { [key]: text.trim() })) }
  return <Modal title="Alt Text" width={420} onOk={save} okDisabled={busy}>
    <Field label="Describe this object for people who can’t see it:"><textarea className="dlg-textarea" rows={4} value={text} readOnly={busy} onChange={e => setText(e.target.value)} data-autofocus /></Field>
    <p className="muted small">One or two sentences about what matters in it. Leave it empty if the object is only decoration.</p>
    {canDescribe(node) && <button type="button" className="btn ask-claude" style={{ alignSelf: 'flex-start' }} disabled={busy} title="Sends this picture and the text around it to Claude" onClick={suggest}>{busy ? <><LoaderCircle size={13} className="claude-spin" /> Looking at the picture…</> : <><ClaudeLogo size={13} /> Suggest with Claude</>}</button>}
    {error && <p className="small" role="alert" style={{ color: 'var(--danger)' }}>{error}</p>}
  </Modal>
}
