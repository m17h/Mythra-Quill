/** Mailings dialogs: merge fields, address block, greeting line, field matching, rules, finishing and progress. */
import { useState, type JSX, type ReactNode } from 'react'
import {
  activeRows, addressBlockCode, CONDITION_OPS, DEFAULT_ADDRESS_OPTIONS, DEFAULT_GREETING_OPTIONS, fileNameFor, GREETING_NAMES, greetingLineCode, ifCode, mergeFieldCode, NAME_FORMATS, previewField,
  skipIfCode, STANDARD_FIELDS, standardFieldLabel, type AddressOptions, type Condition, type GreetingOptions, type StandardField
} from '@core/mailmerge'
import { insertMergeField } from '@core/api/forms'
import { exec } from '@renderer/commands/focus'
import { useMailings } from '@renderer/mailings/store'
import { cancelMerge, mergeToFiles, mergeToNewDocument, mergeToPrinter, setList } from '@renderer/mailings/actions'
import { toast } from '@renderer/state/ui'
import { Field, Modal } from './Modal'

const insert = (code: string): void => { exec(insertMergeField(code), true, 'text') }
const report = (e: unknown): void => toast(e instanceof Error ? e.message : String(e), 9000)
function Preview({ code }: { code: string }): JSX.Element {
  const list = useMailings(s => s.list), count = useMailings(s => s.count), [at, setAt] = useState(useMailings.getState().index)
  if (!list || !count) return <p className="muted small">A preview appears here once you choose a recipient list.</p>
  return <div className="field"><div className="row gap"><span className="field-label">Preview: record {at + 1} of {count.toLocaleString()}</span><span className="flex" />
    <button type="button" className="btn small-btn" disabled={at <= 0} onClick={() => setAt(at - 1)}>Previous</button><button type="button" className="btn small-btn" disabled={at >= count - 1} onClick={() => setAt(at + 1)}>Next</button></div>
    <div className="merge-preview" role="status">{previewField(code, list, at) || <span className="muted">(empty)</span>}</div></div>
}
const FieldOptions = (): JSX.Element => <>{useMailings.getState().list?.fields.map(f => <option key={f}>{f}</option>)}</>

export function MergeFieldDialog(): JSX.Element {
  const list = useMailings.getState().list!
  const [name, setName] = useState(list.fields[0]), [format, setFormat] = useState(''), [picture, setPicture] = useState(''), [before, setBefore] = useState(''), [after, setAfter] = useState('')
  const number = /[#0]/.test(picture) && !/[dMy]/.test(picture)
  const code = mergeFieldCode(name, { format: format || undefined, numberPicture: number ? picture : undefined, datePicture: picture && !number ? picture : undefined, before: before || undefined, after: after || undefined })
  return <Modal title="Insert Merge Field" width={460} okLabel="Insert" onOk={() => insert(code)}>
    <Field label="Field"><select data-autofocus size={8} className="list-box" value={name} onChange={e => setName(e.target.value)} onDoubleClick={() => { insert(code) }}><FieldOptions /></select></Field>
    <div className="row gap"><Field label="Text" className="flex"><select value={format} onChange={e => setFormat(e.target.value)}><option value="">As in the list</option><option value="Upper">UPPERCASE</option><option value="Lower">lowercase</option><option value="FirstCap">First capital</option><option value="Caps">Title Case</option></select></Field>
      <Field label="Number or date format" className="flex"><input list="merge-pictures" placeholder="For example $#,##0.00" value={picture} onChange={e => setPicture(e.target.value)} /></Field></div>
    <datalist id="merge-pictures">{['#,##0', '#,##0.00', '$#,##0.00', '0%', 'M/d/yyyy', 'MMMM d, yyyy', 'd MMMM yyyy', 'dddd, MMMM d', 'yyyy-MM-dd'].map(p => <option key={p} value={p} />)}</datalist>
    <div className="row gap"><Field label="Text before (only if not empty)" className="flex"><input value={before} onChange={e => setBefore(e.target.value)} /></Field><Field label="Text after (only if not empty)" className="flex"><input value={after} onChange={e => setAfter(e.target.value)} /></Field></div>
    <Preview code={code} />
  </Modal>
}

/** Which column holds which part of an address. Also opened from the Address Block and Greeting Line dialogs. */
export function MatchFieldsDialog({ onClose }: { onClose?: () => void }): JSX.Element {
  const { list, source } = useMailings.getState()
  const [mapping, setMapping] = useState(list?.mapping ?? {})
  if (!list) return <Modal title="Match Fields" onClose={onClose}><p>Choose a recipient list first.</p></Modal>
  return <Modal title="Match Fields" width={440} onClose={onClose} onOk={() => setList({ ...list, mapping }, source!)}>
    <p className="muted small">Address Block and Greeting Line use these parts. Choose the column of your list for each.</p>
    <div className="match-grid">{(Object.keys(STANDARD_FIELDS) as StandardField[]).map(k => <label key={k}><span>{standardFieldLabel(k)}</span>
      <select value={mapping[k] ?? ''} onChange={e => setMapping(m => { const n = { ...m }; if (e.target.value) n[k] = e.target.value; else delete n[k]; return n })}><option value="">(not matched)</option><FieldOptions /></select></label>)}</div>
  </Modal>
}
function MatchButton(): JSX.Element {
  const [open, setOpen] = useState(false), has = useMailings(s => s.list !== null)
  return <><button type="button" className="btn" disabled={!has} onClick={() => setOpen(true)}>Match Fields…</button>{open && <MatchFieldsDialog onClose={() => setOpen(false)} />}</>
}

export function AddressBlockDialog(): JSX.Element {
  const [o, setO] = useState<AddressOptions>(DEFAULT_ADDRESS_OPTIONS), patch = (p: Partial<AddressOptions>) => setO(x => ({ ...x, ...p }))
  useMailings(s => s.list) // matching changes the preview
  const code = addressBlockCode(o)
  return <Modal title="Insert Address Block" width={480} onOk={() => insert(code)} footer={<MatchButton />}>
    <label className="check"><input type="checkbox" checked={o.name !== null} onChange={e => patch({ name: e.target.checked ? NAME_FORMATS[1][1] : null })} />Insert the recipient's name in this format:</label>
    <select aria-label="Name format" size={6} className="list-box" disabled={o.name === null} value={o.name ?? ''} onChange={e => patch({ name: e.target.value })}>{NAME_FORMATS.map(([label, v]) => <option key={v} value={v}>{label}</option>)}</select>
    <label className="check"><input type="checkbox" checked={o.company} onChange={e => patch({ company: e.target.checked })} />Insert the company name</label>
    <label className="check"><input type="checkbox" checked={o.address} onChange={e => patch({ address: e.target.checked })} />Insert the postal address</label>
    <div className="row gap"><Field label="Country or region" inline><select value={o.countryMode} onChange={e => patch({ countryMode: e.target.value as AddressOptions['countryMode'] })}><option value="always">Always include</option><option value="never">Never include</option><option value="other">Only if it is different from</option></select></Field>
      {o.countryMode === 'other' && <input aria-label="Country to leave out" placeholder="United States" value={o.country} onChange={e => patch({ country: e.target.value })} />}</div>
    <Preview code={code} />
  </Modal>
}

export function GreetingLineDialog(): JSX.Element {
  const [o, setO] = useState<GreetingOptions>(DEFAULT_GREETING_OPTIONS), patch = (p: Partial<GreetingOptions>) => setO(x => ({ ...x, ...p }))
  useMailings(s => s.list)
  const code = greetingLineCode(o)
  return <Modal title="Insert Greeting Line" width={480} onOk={() => insert(code)} footer={<MatchButton />}>
    <div className="row gap"><Field label="Greeting"><input list="merge-greetings" value={o.before} onChange={e => patch({ before: e.target.value })} style={{ width: 110 }} /></Field>
      <Field label="Name" className="flex"><select value={o.name} onChange={e => patch({ name: e.target.value })}>{GREETING_NAMES.map(([label, v]) => <option key={v} value={v}>{label}</option>)}</select></Field>
      <Field label="Ends with"><select value={o.after} onChange={e => patch({ after: e.target.value })}><option value=",">,</option><option value=":">:</option><option value="">(none)</option></select></Field></div>
    <datalist id="merge-greetings"><option value="Dear" /><option value="To" /><option value="Hello" /></datalist>
    <Field label="When the name is missing"><input list="merge-fallbacks" value={o.fallback} onChange={e => patch({ fallback: e.target.value })} /></Field>
    <datalist id="merge-fallbacks"><option value="Dear Sir or Madam," /><option value="To Whom It May Concern:" /></datalist>
    <Preview code={code} />
  </Modal>
}

export function MergeRuleDialog({ rule }: { rule: 'if' | 'skip' }): JSX.Element {
  const list = useMailings.getState().list!
  const [c, setC] = useState<Condition>({ field: list.fields[0], op: '=', value: '' }), [yes, setYes] = useState(''), [no, setNo] = useState('')
  // Word has no "is blank": it compares with nothing.
  const blank = c.value === '' && (c.op === '=' || c.op === '<>')
  const code = rule === 'if' ? ifCode(c, yes, no) : skipIfCode(c)
  return <Modal title={rule === 'if' ? 'Insert Rule: If…Then…Else' : 'Insert Rule: Skip Record If'} width={520} onOk={() => insert(code)}>
    <div className="row gap"><Field label="If this field" className="flex"><select data-autofocus value={c.field} onChange={e => setC({ ...c, field: e.target.value })}><FieldOptions /></select></Field>
      <Field label="Comparison"><select value={blank ? `${c.op} blank` : c.op} onChange={e => { const [op, isBlank] = e.target.value.split(' '); setC({ ...c, op: op as Condition['op'], value: isBlank ? '' : c.value }) }}>{CONDITION_OPS.map(([op, label]) => <option key={op} value={op}>{label}</option>)}<option value="= blank">Is blank</option><option value="<> blank">Is not blank</option></select></Field>
      <Field label="Compare to" className="flex"><input value={c.value} placeholder={blank ? '(blank)' : ''} onChange={e => setC({ ...c, value: e.target.value })} /></Field></div>
    {rule === 'if' ? <><Field label="Insert this text"><textarea className="dlg-textarea" rows={3} value={yes} onChange={e => setYes(e.target.value)} /></Field><Field label="Otherwise insert this text"><textarea className="dlg-textarea" rows={3} value={no} onChange={e => setNo(e.target.value)} /></Field><Preview code={code} /></>
      : <p className="muted small">Records that meet this condition are left out of the merged documents. Text is compared with upper and lower case, as in Word.</p>}
  </Modal>
}

const TITLES = { document: 'Merge to New Document', printer: 'Merge to Printer', files: 'Save as Separate Files' }
export function FinishDialog({ to }: { to: 'document' | 'printer' | 'files' }): JSX.Element {
  const { list, count, index, kind } = useMailings.getState()
  const [which, setWhich] = useState<'all' | 'current' | 'range'>('all'), [from, setFrom] = useState('1'), [until, setUntil] = useState(String(count))
  const [format, setFormat] = useState<'docx' | 'pdf'>('pdf'), [folder, setFolder] = useState<string | null>(null)
  const map = list!.mapping, base = map.lastName ? `«${map.lastName}»${map.firstName ? ` «${map.firstName}»` : ''}` : `«${list!.fields[0]}»`
  const [pattern, setPattern] = useState(base)
  const a = Number(from), b = Number(until), bad = which === 'range' && !(Number.isInteger(a) && Number.isInteger(b) && a >= 1 && b >= a && b <= count)
  const range = which === 'all' ? { from: 0, to: count - 1 } : which === 'current' ? { from: index, to: index } : { from: a - 1, to: b - 1 }
  const sheet = kind === 'labels', sample = fileNameFor(pattern, list!, activeRows(list!)[bad ? 0 : range.from], range.from + 1)
  const radio = (value: typeof which, label: ReactNode) => <label className="check block"><input type="radio" name="merge-records" data-autofocus={value === 'all' || undefined} checked={which === value} onChange={() => setWhich(value)} />{label}</label>
  const go = () => { setTimeout(() => void (to === 'document' ? mergeToNewDocument(range) : to === 'printer' ? mergeToPrinter(range) : mergeToFiles(range, format, pattern)).catch(report), 0) }
  const choose = () => void window.api.merge.chooseFolder().then(f => { if (f) setFolder(f) }).catch(report)
  if (to === 'files' && kind === 'directory') return <Modal title={TITLES[to]}><p>A directory puts all recipients in one document. Choose Edit Individual Documents instead.</p></Modal>
  return <Modal title={TITLES[to]} width={460} onOk={go} okLabel={to === 'files' ? 'Save Files' : 'OK'} okDisabled={bad || to === 'files' && (!folder || !sample)}>
    <fieldset className="box"><legend>Records</legend>
      {radio('all', `All (${count.toLocaleString()})`)}{radio('current', `Current record (${index + 1})`)}
      {radio('range', <>From <input aria-label="From record" inputMode="numeric" style={{ width: 70 }} value={from} onFocus={() => setWhich('range')} onChange={e => setFrom(e.target.value)} /> to <input aria-label="To record" inputMode="numeric" style={{ width: 70 }} value={until} onFocus={() => setWhich('range')} onChange={e => setUntil(e.target.value)} /></>)}
      {bad && <p className="error" role="alert">Enter record numbers from 1 to {count}.</p>}
    </fieldset>
    {to === 'files' && <>
      <Field label="File type"><select value={format} onChange={e => setFormat(e.target.value as 'docx' | 'pdf')}><option value="pdf">PDF (.pdf)</option><option value="docx">Word Document (.docx)</option></select></Field>
      <div className="row gap"><Field label="File name" className="flex"><input value={pattern} onChange={e => setPattern(e.target.value)} /></Field>
        <Field label="Add field"><select value="" onChange={e => { if (e.target.value) setPattern(p => `${p}${p && !p.endsWith(' ') ? ' ' : ''}${e.target.value}`) }}><option value="">Choose…</option><option value="{Record}">Record number</option>{list!.fields.map(f => <option key={f} value={`«${f}»`}>{f}</option>)}</select></Field></div>
      <p className="muted small">Example: {sample ? `${sample}.${format}` : '(empty name)'}. Files that already exist are kept; new ones get a number.{sheet ? ' Labels are saved one file per sheet.' : ''}</p>
      <div className="row gap"><button type="button" className="btn" onClick={choose}>Choose Folder…</button><span className="ellipsis" title={folder ?? undefined}>{folder ?? <span className="muted">No folder chosen</span>}</span></div>
    </>}
  </Modal>
}

export function MergeProgressDialog(): JSX.Element {
  const task = useMailings(s => s.task)
  return <Modal title={task?.title ?? 'Mail Merge'} width={400} cancelLabel="Cancel" onCancel={cancelMerge}>
    <progress className="merge-progress" aria-label="Merge progress" max={task?.total || 1} value={task?.note && !task.cancelled ? undefined : task?.done ?? 0} />
    <p role="status">{task?.note ?? `Record ${(task?.done ?? 0).toLocaleString()} of ${(task?.total ?? 0).toLocaleString()}`}</p>
  </Modal>
}
