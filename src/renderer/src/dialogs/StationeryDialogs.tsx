/** Mailings > Envelopes and Labels, alone or as the main document of a merge. */
import { useMemo, useState, type JSX } from 'react'
import {
  addEnvelope, addressBlockCode, blankLabel, DEFAULT_ADDRESS_OPTIONS, ENVELOPES, envelopeLayout, envelopeSection, envelopeSize, fieldLabel, LABELS, labelProblem, labelProduct, labelsWithText, labelTemplate,
  stationeryDocument, type LabelProduct
} from '@core/mailmerge'
import { schema } from '@core/model/schema'
import type { Node as PMNode } from 'prosemirror-model'
import { documentStats } from '@core/model/document'
import { selectedText } from '@core/commands/query'
import { docState, exec } from '@renderer/commands/focus'
import { useMailings } from '@renderer/mailings/store'
import { mergedTitle, openInNewWindow, printDocument, replaceContent, setKind } from '@renderer/mailings/actions'
import { useSettings } from '@renderer/state/settings'
import { toast } from '@renderer/state/ui'
import { closeDialog, Field, LengthInput, Modal } from './Modal'
import { textLocked } from '@core/protection'

const RETURN_KEY = 'quill.returnAddress', CHOICE_KEY = 'quill.stationery'
const store = { get: (k: string): string => { try { return localStorage.getItem(k) ?? '' } catch { return '' } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { /* storage unavailable */ } } }
const lines = (s: string): string[] => s.split('\n').map(l => l.trimEnd()).filter((l, i, all) => l || all.slice(i).some(x => x))
const report = (e: unknown): void => toast(e instanceof Error ? e.message : String(e), 8000)
const choice = (): { envelope?: string; label?: string } => { try { return JSON.parse(store.get(CHOICE_KEY) || '{}') as object } catch { return {} } }
const addressField = (): PMNode => { const code = addressBlockCode(DEFAULT_ADDRESS_OPTIONS); return schema.nodes.field.create({ fieldType: 'ADDRESSBLOCK', instruction: code, result: fieldLabel('ADDRESSBLOCK', code) }) }
const isEmpty = (): boolean => { const doc = docState().doc; return documentStats(doc).characters === 0 && doc.childCount === 1 && doc.firstChild!.childCount === 1 }
const mainSection = (s: PMNode): PMNode => s.type.create({ ...s.attrs, pageNumberStart: null }, s.content)
const ReplaceNote = (): JSX.Element | null => isEmpty() ? null : <p className="warn-note">This replaces the text of this document. You can undo it.</p>

export function EnvelopesDialog({ merge }: { merge?: boolean }): JSX.Element {
  const unit = useSettings(s => s.unit)
  const [to, setTo] = useState(() => merge ? '' : selectedText(docState()).slice(0, 500)), [from, setFrom] = useState(() => store.get(RETURN_KEY)), [omit, setOmit] = useState(false)
  const [size, setSize] = useState(() => { const s = choice().envelope; return ENVELOPES.some(e => e.id === s) ? s! : '10' })
  const [at, setAt] = useState<{ deliveryLeft?: number; deliveryTop?: number; returnLeft?: number; returnTop?: number }>({})
  const place = envelopeLayout({ size, ...at }), paper = envelopeSize(size), scale = 300 / paper.width
  const options = { size, ...at, delivery: merge ? addressField() : lines(to), returnAddress: omit ? [] : lines(from) }
  const keep = () => { store.set(RETURN_KEY, from); store.set(CHOICE_KEY, JSON.stringify({ ...choice(), envelope: size })) }
  const number = (label: string, key: keyof typeof at, max: number) => <Field label={label}><LengthInput unit={unit} width={80} min={0} max={max} value={place[key]} onChange={v => { if (v !== null) setAt(a => ({ ...a, [key]: v })) }} /></Field>
  const ok = () => {
    keep()
    if (merge) { replaceContent(mainSection(envelopeSection(options))); setKind('envelopes'); if (!useMailings.getState().list) toast('Now choose the recipients: Mailings > Select Recipients.', 6000) }
    else exec(addEnvelope(options))
  }
  const locked = textLocked(docState())
  return <Modal title={merge ? 'Envelope Options' : 'Envelopes'} width={600} onOk={ok} okLabel={merge ? 'OK' : 'Add to Document'} okDisabled={locked || !merge && !to.trim()}
    footer={merge ? undefined : <><button type="button" className="btn" disabled={!to.trim()} onClick={() => { keep(); closeDialog(); void printDocument(stationeryDocument(envelopeSection(options), docState().doc)).catch(report) }}>Print…</button>
      <button type="button" className="btn" disabled={!to.trim()} onClick={() => { keep(); closeDialog(); void openInNewWindow(stationeryDocument(envelopeSection(options), docState().doc), mergedTitle('envelopes')).catch(report) }}>New Document</button></>}>
    <div className="row gap stretch">
      <div className="flex col gap">
        {!merge && <Field label="Delivery address"><textarea className="dlg-textarea" data-autofocus rows={5} value={to} onChange={e => setTo(e.target.value)} /></Field>}
        <Field label="Return address (remembered on this computer)"><textarea className="dlg-textarea" rows={4} disabled={omit} value={from} onChange={e => setFrom(e.target.value)} /></Field>
        <label className="check"><input type="checkbox" checked={omit} onChange={e => setOmit(e.target.checked)} />Leave out the return address</label>
      </div>
      <div className="col gap">
        <Field label="Envelope size"><select value={size} onChange={e => { setSize(e.target.value); setAt({}) }}>{ENVELOPES.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}</select></Field>
        <div className="envelope-preview" aria-hidden="true" style={{ width: 300, height: paper.height * scale }}>
          <i style={{ left: place.returnLeft * scale, top: place.returnTop * scale, width: 60, visibility: omit ? 'hidden' : undefined }} /><i style={{ left: place.deliveryLeft * scale, top: place.deliveryTop * scale, width: 90 }} /><b />
        </div>
        <div className="row gap">{number('Delivery: from left', 'deliveryLeft', paper.width - 72)}{number('From top', 'deliveryTop', paper.height - 36)}</div>
        <div className="row gap">{number('Return: from left', 'returnLeft', paper.width - 72)}{number('From top', 'returnTop', paper.height - 36)}</div>
      </div>
    </div>
    {merge && <><p className="muted small">The delivery address is an Address Block field, filled in for every recipient.</p><ReplaceNote /></>}
  </Modal>
}

const CUSTOM: LabelProduct = { ...LABELS[0], id: 'custom', name: 'Custom', group: 'Custom' }
export function LabelsDialog({ merge }: { merge?: boolean }): JSX.Element {
  const unit = useSettings(s => s.unit), locked = textLocked(docState())
  const [id, setId] = useState(() => { const l = choice().label; return LABELS.some(p => p.id === l) ? l! : '5160' }), [custom, setCustom] = useState(CUSTOM)
  const [text, setText] = useState(() => merge ? '' : selectedText(docState()).slice(0, 1000)), [mode, setMode] = useState<'page' | 'single' | 'merge'>(merge ? 'merge' : 'page'), [row, setRow] = useState(1), [col, setCol] = useState(1)
  const p = id === 'custom' ? custom : labelProduct(id), problem = useMemo(() => labelProblem(p), [p]), valid = !problem && (mode === 'merge' ? !locked : text.trim() && (mode === 'page' || row >= 1 && row <= p.rows && col >= 1 && col <= p.cols))
  const keep = () => store.set(CHOICE_KEY, JSON.stringify({ ...choice(), ...(id === 'custom' ? {} : { label: id }) }))
  const sheet = () => stationeryDocument(labelsWithText(p, lines(text), mode === 'single' ? { row, col } : undefined), docState().doc)
  const ok = () => {
    keep()
    if (mode !== 'merge') { void openInNewWindow(sheet(), mergedTitle('labels')).catch(report); return }
    const [first] = blankLabel()
    replaceContent(mainSection(labelTemplate(p, [first.type.create(first.attrs, addressField())]))); setKind('labels')
    toast(useMailings.getState().list ? 'Change the first label, then choose Update Labels to copy it to the others.' : 'Now choose the recipients: Mailings > Select Recipients.', 7000)
  }
  const size = (label: string, key: 'pageWidth' | 'pageHeight' | 'top' | 'left' | 'width' | 'height' | 'pitchX' | 'pitchY') => <Field label={label}><LengthInput unit={unit} width={84} digits={3} min={0} max={1584} value={custom[key]} onChange={v => { if (v !== null) setCustom(c => ({ ...c, [key]: v })) }} /></Field>
  const count = (label: string, key: 'cols' | 'rows') => <Field label={label}><input type="number" min={1} max={40} style={{ width: 84 }} value={custom[key]} onChange={e => setCustom(c => ({ ...c, [key]: Math.max(1, Math.min(40, Math.round(Number(e.target.value)) || 1)) }))} /></Field>
  const scale = 170 / p.pageHeight, shown = mode === 'single' && !problem
  return <Modal title={merge ? 'Label Options' : 'Labels'} width={600} onOk={ok} okLabel={mode === 'merge' ? 'OK' : 'New Document'} okDisabled={!valid}
    footer={mode === 'merge' ? undefined : <button type="button" className="btn" disabled={!valid} onClick={() => { keep(); closeDialog(); void printDocument(sheet()).catch(report) }}>Print…</button>}>
    <Field label="Label product (Avery US Letter and A4, or your own size)"><select data-autofocus={merge || undefined} value={id} onChange={e => { if (e.target.value === 'custom' && id !== 'custom') setCustom({ ...p, id: 'custom', name: 'Custom', group: 'Custom' }); setId(e.target.value); setRow(1); setCol(1) }}>
      {(['US Letter', 'A4'] as const).map(g => <optgroup key={g} label={g}>{LABELS.filter(l => l.group === g).map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</optgroup>)}<optgroup label="Other"><option value="custom">Custom size…</option></optgroup></select></Field>
    {id === 'custom' && <div className="label-sizes">{size('Label width', 'width')}{size('Label height', 'height')}{size('Side margin', 'left')}{size('Top margin', 'top')}{size('Horizontal pitch', 'pitchX')}{size('Vertical pitch', 'pitchY')}{size('Page width', 'pageWidth')}{size('Page height', 'pageHeight')}{count('Labels across', 'cols')}{count('Labels down', 'rows')}</div>}
    <div className="row gap stretch">
      <div className="flex col gap">
        {mode !== 'merge' && <Field label="Address"><textarea className="dlg-textarea" data-autofocus rows={5} value={text} onChange={e => setText(e.target.value)} /></Field>}
        {!merge && <fieldset className="box"><legend>Print</legend>
          <label className="check"><input type="radio" name="label-mode" checked={mode === 'page'} onChange={() => setMode('page')} />Full page of the same label</label>
          <label className="check"><input type="radio" name="label-mode" checked={mode === 'single'} onChange={() => setMode('single')} />Single label: row <input type="number" aria-label="Row" min={1} max={p.rows} style={{ width: 54 }} value={row} onFocus={() => setMode('single')} onChange={e => setRow(Number(e.target.value))} /> column <input type="number" aria-label="Column" min={1} max={p.cols} style={{ width: 54 }} value={col} onFocus={() => setMode('single')} onChange={e => setCol(Number(e.target.value))} /></label>
          <label className="check"><input type="radio" name="label-mode" checked={mode === 'merge'} onChange={() => setMode('merge')} />One label for each recipient (mail merge)</label></fieldset>}
        {mode === 'merge' && <><p className="muted small">Every label gets an Address Block. Change the first label as you like, then choose Update Labels.</p><ReplaceNote /></>}
        {problem && <p className="error" role="alert">{problem}</p>}
      </div>
      <svg className="label-preview" aria-hidden="true" width={p.pageWidth * scale} height={170} viewBox={`0 0 ${p.pageWidth} ${p.pageHeight}`}>
        {!problem && Array.from({ length: p.rows * p.cols }, (_, i) => { const r = Math.floor(i / p.cols), c = i % p.cols; return <rect key={i} className={!shown || r === row - 1 && c === col - 1 ? 'on' : ''} x={p.left + c * p.pitchX} y={p.top + r * p.pitchY} width={p.width} height={p.height} rx={4} /> })}
      </svg>
    </div>
  </Modal>
}
