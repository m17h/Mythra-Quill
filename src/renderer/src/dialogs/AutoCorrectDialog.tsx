/** AutoCorrect, AutoFormat As You Type, exceptions and proofing options. */
import { useMemo, useState, type JSX } from 'react'
import { captureSelection } from '@core/proofing/buildingBlocks'
import { autoCorrectEntries, DEFAULT_AUTOCORRECT, type AutoCorrectEntry, type AutoCorrectSettings } from '@core/proofing/autocorrect'
import { blockText } from '@core/proofing/buildingBlocks'
import { docState } from '@renderer/commands/focus'
import { OPTIONAL_RULES, ruleName } from '@renderer/proofing/rules'
import { addToDictionary, customWords, removeFromDictionary } from '@renderer/spelling/client'
import type { ProofingSettings } from '@renderer/state/proofSettings'
import { useSettings } from '@renderer/state/settings'
import { Field, Modal, Tabs } from './Modal'

type Tab = 'autocorrect' | 'autoformat' | 'exceptions' | 'proofing'
type Toggle = { [K in keyof AutoCorrectSettings]: AutoCorrectSettings[K] extends boolean ? K : never }[keyof AutoCorrectSettings]
const CORRECT: [Toggle, string][] = [['twoInitials', 'Correct TWo INitial CApitals'], ['sentences', 'Capitalize first letter of sentences'], ['tableCells', 'Capitalize first letter of table cells'], ['days', 'Capitalize names of days'], ['capsLock', 'Correct accidental use of cAPS LOCK']]
const REPLACE: [Toggle, string][] = [['smartQuotes', '"Straight quotes" with “smart quotes”'], ['ordinals', 'Ordinals (1st) with superscript'], ['fractions', 'Fractions (1/2) with fraction character (½)'], ['dashes', 'Hyphens (--) with dash (—)'], ['boldItalic', '*Bold* and _italic_ with real formatting'], ['links', 'Internet and e-mail addresses with hyperlinks']]
const APPLY: [Toggle, string][] = [['bulletLists', 'Automatic bulleted lists (* or - and a space)'], ['numberLists', 'Automatic numbered lists (1. a) i. A.)'], ['borders', 'Border lines (--- or === and Enter)']]

function WordList({ words, onChange, label, normalize = w => w }: { words: string[]; onChange: (words: string[]) => void; label: string; normalize?: (word: string) => string }): JSX.Element {
  const [text, setText] = useState('')
  const [chosen, setChosen] = useState<string | null>(null)
  const add = () => { const w = normalize(text.trim()); if (w && !words.includes(w)) onChange([...words, w].sort((a, b) => a.localeCompare(b))); setText('') }
  return <div className="word-list no-enter">
    <div className="row gap"><input className="flex" value={text} aria-label={label} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add() } }} /><button type="button" className="btn small-btn" disabled={!text.trim()} onClick={add}>Add</button><button type="button" className="btn small-btn" disabled={!chosen} onClick={() => { onChange(words.filter(w => w !== chosen)); setChosen(null) }}>Delete</button></div>
    <div className="list-box" role="listbox" aria-label={label} style={{ height: 92 }}>{words.length ? words.map(w => <div key={w} role="option" aria-selected={w === chosen} className={`list-item ${w === chosen ? 'active' : ''}`} onClick={() => setChosen(w)}>{w}</div>) : <div className="list-item muted">(none added)</div>}</div>
  </div>
}

export function AutoCorrectDialog({ tab: first = 'autocorrect' }: { tab?: Tab }): JSX.Element {
  const [tab, setTab] = useState<Tab>(first)
  const [ac, setAc] = useState(() => useSettings.getState().autoCorrect)
  const [proof, setProof] = useState(() => useSettings.getState().proofing)
  const [words, setWords] = useState(customWords)
  // Text selected in the document can become the replacement, with or without its formatting (Word).
  const selection = useMemo(() => { const c = captureSelection(docState()); return c?.insertAs === 'text' ? { text: blockText(c), rich: c.content as unknown[] } : null }, [])
  const [from, setFrom] = useState('')
  const [to, setTo] = useState(selection?.text ?? '')
  const [rich, setRich] = useState(false)
  const set = (patch: Partial<AutoCorrectSettings>) => setAc(s => ({ ...s, ...patch }))
  const setP = (patch: Partial<ProofingSettings>) => setProof(s => ({ ...s, ...patch }))
  const check = ([id, label]: [Toggle, string]) => <label key={id} className="check block"><input type="checkbox" checked={ac[id]} onChange={e => set({ [id]: e.target.checked })} />{label}</label>
  const entries = useMemo(() => autoCorrectEntries(ac).sort((a, b) => a.from.localeCompare(b.from)), [ac.entries, ac.removed])
  const visible = useMemo(() => { const q = from.toLowerCase(); return q ? entries.filter(e => e.from.toLowerCase().startsWith(q)) : entries }, [entries, from])
  const existing = entries.find(e => e.from === from)
  const save = () => {
    const entry: AutoCorrectEntry = { from: from.trim(), to: rich && selection ? selection.text : to, ...(rich && selection ? { rich: selection.rich } : {}) }
    set({ entries: [...ac.entries.filter(e => e.from !== entry.from), entry], removed: ac.removed.filter(r => r !== entry.from) })
    setFrom(''); setTo(''); setRich(false)
  }
  const remove = () => { if (!existing) return; set({ entries: ac.entries.filter(e => e.from !== from), removed: existing.builtin ? [...ac.removed, from] : ac.removed }); setFrom(''); setTo('') }
  const ok = () => {
    useSettings.getState().update({ autoCorrect: ac, proofing: { ...useSettings.getState().proofing, ...proof } })
    const before = customWords()
    for (const w of words.filter(w => !before.includes(w))) addToDictionary(w)
    for (const w of before.filter(w => !words.includes(w))) removeFromDictionary(w)
  }
  const toggleRule = (id: string, on: boolean) => setP({ optionalRules: on ? [...proof.optionalRules, id] : proof.optionalRules.filter(r => r !== id) })
  return <Modal title="AutoCorrect and Proofing" width={520} onOk={ok} className="autocorrect-dialog">
    <Tabs<Tab> tabs={[['autocorrect', 'AutoCorrect'], ['autoformat', 'AutoFormat As You Type'], ['exceptions', 'Exceptions'], ['proofing', 'Proofing']]} value={tab} onChange={setTab} />
    {tab === 'autocorrect' && <>
      <div>{CORRECT.map(check)}</div>
      <label className="check block"><input type="checkbox" checked={ac.replaceText} onChange={e => set({ replaceText: e.target.checked })} />Replace text as you type</label>
      <div className="ac-edit no-enter">
        <Field label="Replace:"><input value={from} maxLength={255} spellCheck={false} onChange={e => { setFrom(e.target.value); const hit = entries.find(x => x.from === e.target.value); if (hit) setTo(hit.to) }} /></Field>
        <Field label="With:"><input value={rich ? selection!.text : to} disabled={rich} spellCheck={false} onChange={e => setTo(e.target.value)} /></Field>
        <button type="button" className="btn" disabled={!from.trim() || !(to || rich) || existing?.to === to && !rich} onClick={save}>{existing ? 'Replace' : 'Add'}</button>
        <button type="button" className="btn" disabled={!existing} onClick={remove}>Delete</button>
      </div>
      {selection && <label className="check"><input type="checkbox" checked={rich} onChange={e => setRich(e.target.checked)} />Keep the formatting of the selected text</label>}
      <div className="list-box ac-list" role="listbox" aria-label="AutoCorrect entries">{visible.map(e => <div key={e.from} role="option" aria-selected={e.from === from} className={`list-item ${e.from === from ? 'active' : ''}`} onClick={() => { setFrom(e.from); setTo(e.to); setRich(false) }}><span className="ac-from">{e.from}</span><span className="ac-to">{e.to}</span>{e.rich && <span className="muted small">formatted</span>}</div>)}{!visible.length && <div className="list-item muted">No entry starts with “{from}”.</div>}</div>
      {(ac.entries.length > 0 || ac.removed.length > 0) && <button type="button" className="btn link-btn" onClick={() => set({ entries: [], removed: [] })}>Reset the list ({ac.entries.length} added, {ac.removed.length} deleted)</button>}
    </>}
    {tab === 'autoformat' && <>
      <fieldset className="box"><legend>Replace as you type</legend>{REPLACE.map(check)}</fieldset>
      <fieldset className="box"><legend>Apply as you type</legend>{APPLY.map(check)}</fieldset>
      <button type="button" className="btn link-btn" onClick={() => set({ ...DEFAULT_AUTOCORRECT, entries: ac.entries, removed: ac.removed, firstLetter: ac.firstLetter, initialCaps: ac.initialCaps })}>Restore the default options</button>
    </>}
    {tab === 'exceptions' && <>
      <fieldset className="box"><legend>Don't capitalize after (abbreviations)</legend><WordList label="Abbreviation" words={ac.firstLetter} normalize={w => w.replace(/\.?$/, '.')} onChange={firstLetter => set({ firstLetter })} /></fieldset>
      <fieldset className="box"><legend>Keep two initial capitals (like CDs)</legend><WordList label="Word with two initial capitals" words={ac.initialCaps} onChange={initialCaps => set({ initialCaps })} /></fieldset>
      <p className="muted small">Common ones such as “approx.” and “CDs” are already known.</p>
    </>}
    {tab === 'proofing' && <>
      <fieldset className="box"><legend>Check as you type</legend>
        {([['spelling', 'Spelling'], ['grammar', 'Grammar (English)'], ['style', 'Style (English)'], ['ignoreUppercase', 'Ignore words in UPPERCASE']] as const).map(([id, label]) => <label key={id} className="check block"><input type="checkbox" checked={proof[id]} onChange={e => setP({ [id]: e.target.checked })} />{label}</label>)}
      </fieldset>
      <fieldset className="box"><legend>Extra rules</legend>{OPTIONAL_RULES.map(r => <label key={r.id} className="check block" title={r.hint}><input type="checkbox" checked={proof.optionalRules.includes(r.id)} onChange={e => toggleRule(r.id, e.target.checked)} />{r.name}</label>)}</fieldset>
      {proof.disabledRules.length > 0 && <fieldset className="box"><legend>Ignored rules</legend>{proof.disabledRules.map(r => <div key={r} className="row gap"><span className="flex">{ruleName(r)}</span><button type="button" className="btn small-btn" onClick={() => setP({ disabledRules: proof.disabledRules.filter(x => x !== r) })}>Use Again</button></div>)}</fieldset>}
      <fieldset className="box"><legend>Custom dictionary</legend><WordList label="Dictionary word" words={words} onChange={setWords} /></fieldset>
    </>}
  </Modal>
}
