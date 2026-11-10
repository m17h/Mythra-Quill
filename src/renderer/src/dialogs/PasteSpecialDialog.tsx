/** Paste Special (Ctrl+Alt+V / ⌘⌃V): choose how the clipboard is pasted, like Word's dialog. */
import { useEffect, useState, type JSX } from 'react'
import { availableKinds, pasteAs, readClipboard, type ClipboardData, type PasteKind } from '@renderer/util/clipboard'
import { toast } from '@renderer/state/ui'
import { Modal, closeDialog } from './Modal'

export const PASTE_KINDS: { kind: PasteKind; label: string; result: string }[] = [
  { kind: 'html', label: 'HTML Format (Keep Source Formatting)', result: 'Inserts the contents of the Clipboard as HTML, keeping its original formatting.' },
  { kind: 'merge', label: 'Formatted Text (Merge Formatting)', result: 'Inserts the contents of the Clipboard keeping bold, italic, underline, lists and tables, but taking the font and colour of the surrounding text.' },
  { kind: 'text', label: 'Unformatted Text (Keep Text Only)', result: 'Inserts the contents of the Clipboard as text without any formatting.' },
  { kind: 'unicode', label: 'Unformatted Unicode Text', result: 'Inserts the contents of the Clipboard as plain Unicode text, exactly as copied (tabs and line breaks kept).' },
  { kind: 'picture', label: 'Picture (PNG / Device Independent Bitmap)', result: 'Inserts the contents of the Clipboard as a picture.' }
]

export function PasteSpecialDialog(): JSX.Element {
  const [data, setData] = useState<ClipboardData | null>(null)
  const [choice, setChoice] = useState<PasteKind | null>(null)
  useEffect(() => {
    let alive = true
    void readClipboard().then(d => { if (!alive) return; setData(d); setChoice(availableKinds(d)[0] ?? null) })
    return () => { alive = false }
  }, [])
  const kinds = data ? availableKinds(data) : []
  const source = data?.html ? 'HTML document' : data?.image ? 'Picture' : data?.text ? 'Text' : null
  const paste = (kind: PasteKind | null = choice) => {
    if (!data || !kind) return false
    closeDialog()
    void pasteAs(kind, data).then(ok => { if (!ok) toast('Nothing could be pasted in that format.') })
    return false
  }
  return <Modal title="Paste Special" width={480} onOk={() => paste()} okDisabled={!choice}>
    <div className="small"><span className="muted">Source: </span>{data === null ? 'Reading the Clipboard…' : source ?? 'The Clipboard is empty.'}</div>
    <div className="row gap" style={{ alignItems: 'flex-start' }}>
      <label className="check"><input type="radio" checked readOnly />Paste:</label>
      <div className="flex">
        <div className="field-label">As:</div>
        <div className="list-box no-enter" role="listbox" aria-label="Paste as" style={{ minHeight: 120 }} tabIndex={0}
          onKeyDown={e => {
            if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') { if (e.key === 'Enter') { e.preventDefault(); paste() } return }
            e.preventDefault()
            const i = kinds.indexOf(choice as PasteKind)
            setChoice(kinds[Math.max(0, Math.min(kinds.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))] ?? null)
          }}>
          {PASTE_KINDS.filter(k => kinds.includes(k.kind)).map(k => <div key={k.kind} role="option" aria-selected={choice === k.kind} className={`list-item ${choice === k.kind ? 'active' : ''}`} onClick={() => setChoice(k.kind)} onDoubleClick={() => paste(k.kind)}>{k.label}</div>)}
          {data && !kinds.length && <div className="list-item muted">(nothing to paste)</div>}
        </div>
      </div>
    </div>
    <fieldset className="box"><legend>Result</legend><div className="small">{PASTE_KINDS.find(k => k.kind === choice)?.result ?? '—'}</div></fieldset>
  </Modal>
}
