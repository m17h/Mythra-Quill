/** Thesaurus pane (Shift+F7): meanings, synonyms, opposites and definitions, all offline. */
import { useEffect, useState, type JSX } from 'react'
import { ArrowLeft, Search } from 'lucide-react'
import { useUi, openMenu } from '@renderer/state/ui'
import { useEditorView } from '@renderer/editor/viewState'
import { lookUp } from '@renderer/thesaurus/client'
import type { ThesaurusEntry } from '@renderer/thesaurus/lookup'
import { insertSynonym, thesaurusWord, useThesaurus } from '@renderer/thesaurus/target'

const POS = { n: 'noun', v: 'verb', a: 'adjective', r: 'adverb' } as const

export function ThesaurusPane(): JSX.Element {
  const { word, history } = useThesaurus()
  const [text, setText] = useState(word)
  const [entry, setEntry] = useState<ThesaurusEntry | null>(null)
  const [error, setError] = useState<string | null>(null)
  const readOnly = useEditorView(s => s.mode) === 'read'
  const go = (w: string) => { if (w.trim()) useThesaurus.setState(s => ({ word: w.trim(), history: s.word && s.word !== w.trim() ? [...s.history, s.word].slice(-30) : s.history })) }
  useEffect(() => { if (!useThesaurus.getState().word) { const w = thesaurusWord(); if (w) useThesaurus.setState({ word: w.word }) } }, [])
  useEffect(() => {
    let live = true
    setText(word); setError(null)
    if (!word) { setEntry(null); return }
    void lookUp(word).then(e => { if (live) setEntry(e) }).catch(e => { if (live) setError(e instanceof Error ? e.message : String(e)) })
    return () => { live = false }
  }, [word])
  const terms = (label: string, list: string[]) => list.length > 0 && <div className="thes-terms">
    {label && <span className="muted small">{label}</span>}
    {list.map(s => <span key={s} className="thes-term"><button type="button" className="thes-word" title={`Look up “${s}”`} onClick={() => go(s)} onContextMenu={e => { e.preventDefault(); e.stopPropagation(); menu(e.clientX, e.clientY, s) }}>{s}</button>
      <button type="button" className="btn small-btn thes-insert" disabled={readOnly} aria-label={`Insert ${s}`} onClick={() => insertSynonym(s)}>Insert</button></span>)}
  </div>
  const menu = (x: number, y: number, s: string) => openMenu(x, y, [{ label: 'Insert', action: () => insertSynonym(s), disabled: readOnly }, { label: 'Look Up', action: () => go(s) }, { label: 'Copy', action: () => { void navigator.clipboard.writeText(s) } }])
  return <div className="pane-body thesaurus-pane">
    <form className="row gap" onSubmit={e => { e.preventDefault(); go(text) }}>
      <button type="button" className="icon-btn" aria-label="Back" title="Back" disabled={!history.length} onClick={() => useThesaurus.setState(s => ({ word: s.history.at(-1)!, history: s.history.slice(0, -1) }))}><ArrowLeft size={15} /></button>
      <input className="flex" value={text} placeholder="Look up a word" aria-label="Look up a word" onChange={e => setText(e.target.value)} />
      <button type="submit" className="icon-btn" aria-label="Look up" title="Look up"><Search size={15} /></button>
    </form>
    {error ? <p className="pane-empty">The thesaurus could not be opened: {error}</p>
      : !word ? <p className="pane-empty">Select a word in the document, or type one above.</p>
      : entry && !entry.meanings.length ? <p className="pane-empty">Nothing found for “{word}”.</p>
      : entry?.meanings.map((m, i) => <section key={i} className="thes-meaning">
        <p className="small"><em className="muted">{POS[m.pos]}{m.lemma !== entry.word && `, from “${m.lemma}”`}</em> {m.definition}</p>
        {terms('', m.synonyms)}{terms(m.synonyms.length ? 'Similar' : 'Related', m.related)}{terms('Opposite', m.antonyms)}
      </section>)}
    <div className="pane-footer small muted">English. From WordNet, © Princeton University.</div>
  </div>
}
export const openThesaurus = (word?: string): void => { useThesaurus.setState({ word: word ?? thesaurusWord()?.word ?? '', history: [] }); useUi.getState().set({ rightPane: 'thesaurus' }) }
