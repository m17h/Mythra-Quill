/** References > Cross-reference (Word's dialog): headings, bookmarks, captions and notes. */
import { useMemo, useState, type JSX } from 'react'
import type { Node as PMNode } from 'prosemirror-model'
import * as core from '@core/commands'
import { documentOutline } from '@core/model/document'
import { docState, exec } from '@renderer/commands/focus'
import { run } from '@renderer/commands/registry'
import { Field, Modal, closeDialog } from './Modal'

export type RefType = 'heading' | 'bookmark' | 'Figure' | 'Table' | 'Equation' | 'footnote' | 'endnote' | (string & {})
export type RefWhat = 'text' | 'page' | 'number' | 'aboveBelow'
export interface RefItem { target: string; label: string }

const TYPES: [RefType, string][] = [['heading', 'Heading'], ['bookmark', 'Bookmark'], ['Figure', 'Figure'], ['Table', 'Table'], ['Equation', 'Equation'], ['footnote', 'Footnote'], ['endnote', 'Endnote']]

/** Items listed for a reference type (pure: reads only the document). */
export function referenceItems(doc: PMNode, type: RefType): RefItem[] {
  if (type === 'heading') return documentOutline(doc).filter(h => h.id && h.text.trim()).map(h => ({ target: h.id!, label: `${' '.repeat(Math.min(8, h.level))}${h.text.trim()}` }))
  if (type === 'bookmark') {
    const names = new Set<string>()
    doc.descendants(n => { if (n.type.name === 'bookmark' && typeof n.attrs.name === 'string' && !n.attrs.name.startsWith('_') && n.attrs.kind !== 'end') names.add(n.attrs.name); return true })
    return [...names].sort((a, b) => a.localeCompare(b)).map(n => ({ target: n, label: n }))
  }
  if (type === 'footnote' || type === 'endnote') return core.listNotes(doc).filter(n => n.kind === type).map(n => ({ target: n.id, label: `${n.number} ${n.text.slice(0, 60)}` }))
  const out: RefItem[] = []
  doc.descendants(n => {
    if (n.type.name !== 'paragraph') return true
    if (n.attrs.styleId === 'Caption' && n.attrs.id && n.textContent.trim().startsWith(type)) out.push({ target: n.attrs.id as string, label: n.textContent.trim().slice(0, 80) })
    return false
  })
  return out
}

/** "Insert reference to" choices per type, as in Word. */
export function referenceChoices(type: RefType): [RefWhat, string][] {
  if (type === 'heading') return [['text', 'Heading text'], ['page', 'Page number'], ['number', 'Heading number'], ['aboveBelow', 'Above/below']]
  if (type === 'bookmark') return [['text', 'Bookmark text'], ['page', 'Page number'], ['aboveBelow', 'Above/below']]
  if (type === 'footnote' || type === 'endnote') return [['number', `${type === 'footnote' ? 'Footnote' : 'Endnote'} number`], ['page', 'Page number'], ['aboveBelow', 'Above/below']]
  return [['text', 'Entire caption'], ['number', 'Only label and number'], ['page', 'Page number'], ['aboveBelow', 'Above/below']]
}

export function CrossReferenceDialog(): JSX.Element {
  const doc = docState().doc
  const [type, setType] = useState<RefType>('heading')
  const types = useMemo((): [RefType, string][] => { const known = new Set(TYPES.map(t => t[0])); return [...TYPES, ...core.captionLabels(doc).filter(l => !known.has(l)).map((l): [RefType, string] => [l, l])] }, [doc])
  const items = useMemo(() => referenceItems(doc, type), [doc, type])
  const choices = referenceChoices(type)
  const [what, setWhat] = useState<RefWhat>(choices[0][0])
  const [hyperlink, setHyperlink] = useState(true)
  const [sel, setSel] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const current = sel && items.some(i => i.target === sel) ? sel : items[0]?.target ?? null
  const insert = (): boolean => {
    if (!current) return false
    setError(null)
    const kind = type === 'heading' ? 'heading' : type === 'bookmark' ? 'bookmark' : type === 'footnote' || type === 'endnote' ? 'footnote' : 'caption'
    try {
      if (!exec(core.insertCrossReference({ kind, target: current, reference: what, hyperlink }), false)) { setError('The reference could not be inserted here.'); return false }
      run('references.updateFields')
      return true
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); return false }
  }
  return <Modal title="Cross-reference" width={460} onOk={insert} okLabel="Insert" okDisabled={!current}>
    <div className="grid2">
      <Field label="Reference type:"><select value={type} onChange={e => { const t = e.target.value as RefType; setType(t); setWhat(referenceChoices(t)[0][0]); setSel(null) }}>{types.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
      <Field label="Insert reference to:"><select value={what} onChange={e => setWhat(e.target.value as RefWhat)}>{choices.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
    </div>
    <label className="check"><input type="checkbox" checked={hyperlink} onChange={e => setHyperlink(e.target.checked)} />Insert as hyperlink</label>
    <div className="field-label">For which {types.find(t => t[0] === type)![1].toLowerCase()}:</div>
    <div className="list-box no-enter" role="listbox" aria-label="Reference targets" style={{ height: 180 }}>
      {items.length ? items.map(i => <div key={i.target} role="option" aria-selected={current === i.target} className={`list-item ${current === i.target ? 'active' : ''}`} onClick={() => setSel(i.target)} onDoubleClick={() => { setSel(i.target); if (insert()) closeDialog() }}>{i.label}</div>)
        : <div className="list-item muted">(none in this document)</div>}
    </div>
    {error && <div className="error-text small" role="alert">{error}</div>}
  </Modal>
}
