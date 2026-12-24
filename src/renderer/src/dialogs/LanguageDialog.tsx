/** Set Proofing Language: for the selection or the whole document, and "Do not check spelling or grammar". */
import { useState, type JSX } from 'react'
import * as core from '@core/commands'
import { docAttrs } from '@core/model/document'
import { LANGUAGES, isEnglish, languageName } from '@core/proofing/languages'
import { docState, exec } from '@renderer/commands/focus'
import { Field, Modal } from './Modal'

export function LanguageDialog(): JSX.Element {
  const state = docState(), at = core.proofingAt(state), selected = !state.selection.empty, documentLanguage = docAttrs(state.doc).settings.language
  const [scope, setScope] = useState<'selection' | 'document'>(selected ? 'selection' : 'document')
  const [lang, setLang] = useState(selected ? at.lang : documentLanguage)
  const [filter, setFilter] = useState('')
  const [off, setOff] = useState<boolean | null>(selected ? at.noProof : false)
  const list = [...(lang && !LANGUAGES.some(([tag]) => tag === lang) ? [[lang, languageName(lang)] as [string, string]] : []), ...LANGUAGES].filter(([tag, name]) => `${name} ${tag}`.toLowerCase().includes(filter.trim().toLowerCase()))
  const pick = (s: 'selection' | 'document') => { setScope(s); setLang(s === 'document' ? documentLanguage : at.lang) }
  return <Modal title="Language" width={400} okDisabled={!lang && off === at.noProof} onOk={() => {
    if (scope === 'document') { if (lang && lang !== documentLanguage) exec(core.setDocumentLanguage(lang)) }
    else exec(core.setProofing({ ...(lang ? { lang } : {}), ...(off === null ? {} : { noProof: off }) }))
  }}>
    <fieldset className="box"><legend>Apply to</legend>
      <label className="check"><input type="radio" name="lang-scope" checked={scope === 'selection'} disabled={!selected} onChange={() => pick('selection')} />Selected text</label>
      <label className="check"><input type="radio" name="lang-scope" checked={scope === 'document'} onChange={() => pick('document')} />Whole document (now {languageName(documentLanguage)})</label>
    </fieldset>
    <Field label="Language:"><input value={filter} placeholder="Search languages" onChange={e => setFilter(e.target.value)} data-autofocus /></Field>
    <div className="list-box" role="listbox" aria-label="Languages" style={{ height: 200 }}>{list.map(([tag, name]) => <div key={tag} role="option" aria-selected={tag === lang} className={`list-item ${tag === lang ? 'active' : ''}`} onClick={() => setLang(tag)}>{name}</div>)}{!list.length && <div className="list-item muted">No matching language</div>}</div>
    {scope === 'selection' && <label className="check"><input type="checkbox" checked={off ?? false} ref={el => { if (el) el.indeterminate = off === null }} onChange={e => setOff(e.target.checked)} />Do not check spelling or grammar</label>}
    {lang && !isEnglish(lang) && <p className="muted small">Grammar checks are for English. Spelling in {languageName(lang)} uses this computer's dictionary, if it has one.</p>}
  </Modal>
}
