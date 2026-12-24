/** Find and Replace's search options: matching rules, where to search, special characters and formatting. */
import { useRef, useState, type JSX } from 'react'
import { ChevronDown } from 'lucide-react'
import { describeFormat, hasFormat, type FindFormat, type FindScope } from '@core/commands'
import { docAttrs } from '@core/model/document'
import { docState } from '@renderer/commands/focus'
import { setFindScope, useFind, type FindOpts } from '@renderer/state/find'
import { openMenuAt, type MenuItem } from '@renderer/state/ui'
import { FONT_SIZES, useFonts } from '@renderer/toolbar/fonts'
import { ColorInput, Field, Modal } from './Modal'

const SPECIAL: [label: string, code: string, where: 'both' | 'find' | 'plain' | 'replace'][] = [
  ['Paragraph Mark', '^p', 'both'], ['Tab Character', '^t', 'both'], ['Any Character', '^?', 'plain'], ['Any Digit', '^#', 'plain'], ['Any Letter', '^$', 'plain'], ['White Space', '^w', 'plain'],
  ['Found Text', '^&', 'replace'], ['Manual Line Break', '^l', 'both'], ['Manual Page Break', '^m', 'both'], ['Column Break', '^n', 'both'], ['Em Dash', '^+', 'both'], ['En Dash', '^=', 'both'],
  ['Nonbreaking Space', '^s', 'both'], ['Nonbreaking Hyphen', '^~', 'both'], ['Optional Hyphen', '^-', 'both'], ['Caret Character', '^^', 'both'], ['Graphic', '^g', 'find'], ['Footnote Mark', '^f', 'find'], ['Endnote Mark', '^e', 'find'], ['Field', '^d', 'find']
]
const WILDCARDS: [label: string, code: string][] = [['Any Character', '?'], ['Character in Range', '[a-z]'], ['Character Not in Range', '[!a-z]'], ['Beginning of Word', '<'], ['End of Word', '>'], ['Group', '()'], ['1 or More', '@'], ['0 or More Characters', '*'], ['Number of Times', '{2,5}']]
export function specialMenu(field: 'find' | 'replace', wildcards: boolean, insert: (code: string) => void): MenuItem[] {
  const item = (label: string, code: string): MenuItem => ({ label, shortcut: code, action: () => insert(code) })
  return [
    ...(wildcards && field === 'find' ? [...WILDCARDS.map(([l, c]) => item(l, c)), { separator: true } as MenuItem] : []),
    ...(wildcards && field === 'replace' ? [item('Group 1', '\\1'), item('Group 2', '\\2'), { separator: true } as MenuItem] : []),
    ...SPECIAL.filter(([, , w]) => w === 'both' || (field === 'replace' ? w === 'replace' : w === 'find' || (w === 'plain' && !wildcards))).map(([l, c]) => item(l, c))
  ]
}

type Tri = boolean | undefined
/** Yes / no / doesn't matter, as in Word's Find Font box. */
function TriCheck({ label, value, onChange }: { label: string; value: Tri; onChange: (v: Tri) => void }): JSX.Element {
  return <label className="check"><input type="checkbox" checked={value === true} aria-checked={value === undefined ? 'mixed' : value} ref={el => { if (el) el.indeterminate = value === undefined }}
    onChange={() => onChange(value === undefined ? true : value ? false : undefined)} />{value === false ? `Not ${label}` : label}</label>
}

export function FindFormatDialog({ title, value, onClose, onApply }: { title: string; value: FindFormat | null; onClose: () => void; onApply: (f: FindFormat | null) => void }): JSX.Element {
  const [f, setF] = useState<FindFormat>(value ?? {})
  const fonts = useFonts(s => s.fonts), styles = docAttrs(docState().doc).styles.styles.filter(s => s.type !== 'table' && !s.hidden)
  const set = (patch: Partial<FindFormat>): void => setF(old => ({ ...old, ...patch }))
  const flags: [keyof FindFormat, string][] = [['bold', 'Bold'], ['italic', 'Italic'], ['underline', 'Underline'], ['strike', 'Strikethrough'], ['caps', 'All caps'], ['smallCaps', 'Small caps'], ['hidden', 'Hidden']]
  return <Modal title={title} width={430} onClose={onClose} onOk={() => onApply(hasFormat(f) ? Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined)) as FindFormat : null)}
    footer={<button type="button" className="btn left" onClick={() => setF({})}>No Formatting</button>}>
    <Field label="Style:"><select data-autofocus value={f.styleId ?? f.charStyleId ?? ''} onChange={e => { const s = styles.find(x => x.id === e.target.value); set({ styleId: s?.type === 'paragraph' ? s.id : undefined, charStyleId: s?.type === 'character' ? s.id : undefined }) }}>
      <option value="">(any style)</option>{styles.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
    <div className="row gap">
      <Field label="Font:" className="flex"><input list="find-fonts" value={f.fontFamily ?? ''} placeholder="(any font)" onChange={e => set({ fontFamily: e.target.value.trim() ? e.target.value : undefined })} /></Field><datalist id="find-fonts">{fonts.map(x => <option key={x} value={x} />)}</datalist>
      <Field label="Size:"><input list="find-sizes" value={f.fontSize ?? ''} inputMode="decimal" style={{ width: 90 }} placeholder="(any)" onChange={e => { const n = Number(e.target.value); set({ fontSize: e.target.value.trim() && n > 0 ? n : undefined }) }} /></Field><datalist id="find-sizes">{FONT_SIZES.map(x => <option key={x} value={x} />)}</datalist>
    </div>
    <div className="find-flags">{flags.map(([k, label]) => <TriCheck key={k} label={label} value={f[k] as Tri} onChange={v => set({ [k]: v })} />)}</div>
    <div className="row gap wrap">
      <Field label="Alignment:"><select value={f.align ?? ''} onChange={e => set({ align: (e.target.value || undefined) as FindFormat['align'] })}><option value="">(any)</option><option value="left">Left</option><option value="center">Centered</option><option value="right">Right</option><option value="justify">Justified</option></select></Field>
      <Field label="Position:"><select value={f.vertAlign ?? ''} onChange={e => set({ vertAlign: (e.target.value || undefined) as FindFormat['vertAlign'] })}><option value="">(any)</option><option value="superscript">Superscript</option><option value="subscript">Subscript</option><option value="none">Normal</option></select></Field>
      <Field label="Highlight:"><select value={f.highlight ?? ''} onChange={e => set({ highlight: e.target.value || undefined })}><option value="">(any)</option><option value="any">Highlighted</option><option value="none">Not highlighted</option></select></Field>
    </div>
    <Field label="Font color:" inline><ColorInput ariaLabel="Font color" allowNone noneLabel="Any" value={f.color ?? null} onChange={c => set({ color: c ?? undefined })} /></Field>
  </Modal>
}

export const formatText = (f: FindFormat | null): string => describeFormat(f, docAttrs(docState().doc).styles)

export function FindOptions({ field, replaceFormat, setReplaceFormat, insert }: { field: 'find' | 'replace'; replaceFormat: FindFormat | null; setReplaceFormat: (f: FindFormat | null) => void; insert: (code: string) => void }): JSX.Element {
  const { opts, format, scope } = useFind()
  const [editing, setEditing] = useState(false)
  const special = useRef<HTMLButtonElement>(null)
  const set = (patch: Partial<FindOpts>): void => useFind.getState().set({ opts: { ...opts, ...patch } })
  const box = (key: keyof FindOpts, label: string, extra: Partial<FindOpts> = {}, disabled = false): JSX.Element => <label className="check"><input type="checkbox" checked={Boolean(opts[key])} disabled={disabled} onChange={e => set({ [key]: e.target.checked, ...(e.target.checked ? extra : {}) })} />{label}</label>
  const pattern = Boolean(opts.wildcards || opts.regex), target = field === 'find' ? 'Find what' : 'Replace with', current = field === 'find' ? format : replaceFormat
  return <fieldset className="box"><legend>Search Options</legend>
    <Field label="Search in:" inline><select value={scope} onChange={e => setFindScope(e.target.value as FindScope)}><option value="main">Main text</option><option value="selection">Current selection</option><option value="headersFooters">Headers and footers</option><option value="notes">Footnotes and endnotes</option><option value="everywhere">Everywhere</option></select></Field>
    <div className="find-flags">
      {box('caseSensitive', 'Match case', {}, opts.wildcards)}
      {box('matchPrefix', 'Match prefix', { wholeWord: false }, pattern)}
      {box('wholeWord', 'Find whole words only', { matchPrefix: false, matchSuffix: false }, pattern)}
      {box('matchSuffix', 'Match suffix', { wholeWord: false }, pattern)}
      {box('wildcards', 'Use wildcards', { regex: false, wholeWord: false, matchPrefix: false, matchSuffix: false })}
      {box('regex', 'Use regular expressions', { wildcards: false, wholeWord: false, matchPrefix: false, matchSuffix: false })}
    </div>
    <div className="row gap">
      <button type="button" className="btn" title={`Formatting for “${target}”`} onClick={() => setEditing(true)}>Format…</button>
      <button ref={special} type="button" className="btn" title={`Insert a special character in “${target}”`} onMouseDown={e => e.preventDefault()} onClick={() => openMenuAt(special.current!, specialMenu(field, Boolean(opts.wildcards), insert))}>Special<ChevronDown size={12} /></button>
      <button type="button" className="btn" disabled={!hasFormat(current)} onClick={() => field === 'find' ? useFind.getState().set({ format: null }) : setReplaceFormat(null)}>No Formatting</button>
      <span className="muted small">for “{target}”</span>
    </div>
    {editing && <FindFormatDialog title={field === 'find' ? 'Find Formatting' : 'Replace Formatting'} value={current} onClose={() => setEditing(false)} onApply={f => { if (field === 'find') useFind.getState().set({ format: f }); else setReplaceFormat(f) }} />}
  </fieldset>
}
