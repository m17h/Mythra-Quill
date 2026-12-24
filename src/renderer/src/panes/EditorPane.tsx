/** Editor pane (F7): spelling, grammar and style issues, one at a time, with counts per category. */
import { useEffect, useMemo, useRef, useState, type JSX } from 'react'
import { ArrowDown, ArrowUp, Check, Settings2 } from 'lucide-react'
import { isEnglish, languageName } from '@core/proofing/languages'
import { useDoc } from '@renderer/state/doc'
import { useSettings } from '@renderer/state/settings'
import { toast, useUi } from '@renderer/state/ui'
import { useEditorView } from '@renderer/editor/viewState'
import { placedIssues, type PlacedIssue } from '@renderer/editor/proofing'
import { exec } from '@renderer/commands/focus'
import { selectRange } from '@renderer/commands/actions/common'
import { stableDocAttrs } from '@renderer/toolbar/commandState'
import { clearIgnoredOnce, fixIssues, ignoreOnce, ignoreRule, suggestionsFor, useProofing } from '@renderer/proofing/checker'
import { describeRule } from '@renderer/proofing/grammar'
import { ruleName, type GrammarSuggestion, type IssueCategory } from '@renderer/proofing/rules'
import { addToDictionary, ignoreAll } from '@renderer/spelling/client'

const CATEGORIES: [IssueCategory, string][] = [['spelling', 'Spelling'], ['grammar', 'Grammar'], ['style', 'Style']]
/** What a suggestion will leave in place of the problem, for its button. */
export const suggestionLabel = (s: GrammarSuggestion, text: string): string => s.kind === 'remove' ? 'Remove' : s.kind === 'insertAfter' ? `${text}${s.text}` : s.text.trim() || '(space)'

function IssueCard({ item, all, readOnly, onDone }: { item: PlacedIssue; all: PlacedIssue[]; readOnly: boolean; onDone: () => void }): JSX.Element {
  const { issue } = item
  const [suggestions, setSuggestions] = useState<GrammarSuggestion[] | null>(issue.suggestions)
  const [custom, setCustom] = useState('')
  const [why, setWhy] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    setSuggestions(issue.suggestions); setCustom(''); setWhy(null)
    void suggestionsFor(issue).then(s => { if (live) setSuggestions(s) }).catch(() => { if (live) setSuggestions([]) })
    return () => { live = false }
  }, [issue])
  const same = all.filter(i => i.issue.rule === issue.rule && i.issue.text === issue.text)
  const change = (s: GrammarSuggestion, items: PlacedIssue[]) => { if (exec(fixIssues(items, s), false)) onDone(); else toast('That text can no longer be changed.') }
  const spelling = issue.category === 'spelling'
  const own = (): GrammarSuggestion => ({ kind: 'replace', text: custom })
  return <div className={`proof-card proof-card-${issue.category}`}>
    <strong className="proof-kind">{spelling ? 'Spelling' : ruleName(issue.rule)}</strong>
    <p className="proof-context">{issue.before.length >= 30 && '…'}{issue.before.replace(/\ufffc/g, ' ')}<mark>{issue.text === ' ' ? '\u00a0' : issue.text}</mark>{issue.after.replace(/\ufffc/g, ' ')}{issue.after.length >= 30 && '…'}</p>
    <p className="small">{issue.message}</p>
    <div className="proof-suggestions" role="group" aria-label="Suggestions">
      {suggestions === null ? <span className="muted small">Looking for suggestions…</span> : suggestions.length ? suggestions.map((s, i) => <span key={i} className="proof-suggestion">
        <button type="button" className="btn" disabled={readOnly} title="Change" onClick={() => change(s, [item])}>{suggestionLabel(s, issue.text)}</button>
        {same.length > 1 && <button type="button" className="btn small-btn" disabled={readOnly} aria-label={`Change all to ${suggestionLabel(s, issue.text)}`} onClick={() => change(s, same)}>All {same.length}</button>}
      </span>) : <span className="muted small">No suggestions</span>}
    </div>
    <div className="row gap proof-custom"><input value={custom} placeholder="Change to…" aria-label="Change to" spellCheck={false} disabled={readOnly} onChange={e => setCustom(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && custom) change(own(), [item]) }} />
      <button type="button" className="btn" disabled={readOnly || !custom} onClick={() => change(own(), [item])}>Change</button>
      {same.length > 1 && <button type="button" className="btn" disabled={readOnly || !custom} onClick={() => change(own(), same)}>Change All</button>}</div>
    <div className="row gap wrap">
      <button type="button" className="btn small-btn" onClick={() => { ignoreOnce(issue); onDone() }}>Ignore Once</button>
      {spelling ? <>
        <button type="button" className="btn small-btn" onClick={() => { ignoreAll(issue.text); onDone() }}>Ignore All</button>
        <button type="button" className="btn small-btn" onClick={() => { addToDictionary(issue.text); onDone() }}>Add to Dictionary</button>
      </> : <button type="button" className="btn small-btn" onClick={() => { ignoreRule(issue.rule); onDone() }}>Ignore This Rule</button>}
    </div>
    {!spelling && (why === null
      ? <button type="button" className="btn link-btn small" onClick={() => { void describeRule(issue.rule).then(t => setWhy(t || issue.message)).catch(() => setWhy(issue.message)) }}>About this rule</button>
      : <p className="small muted">{why}</p>)}
  </div>
}

export function EditorPane(): JSX.Element {
  const issues = useDoc(s => placedIssues(s.state))
  const language = useDoc(s => stableDocAttrs(s.state.doc).settings.language)
  const settings = useSettings(s => s.proofing)
  const { status, grammarError } = useProofing()
  const readOnly = useEditorView(s => s.mode) === 'read'
  const [filter, setFilter] = useState<IssueCategory | null>(null)
  const [current, setCurrent] = useState<PlacedIssue['issue'] | null>(null)
  const last = useRef(useDoc.getState().state.selection.from)
  const shown = useMemo(() => filter ? issues.filter(i => i.issue.category === filter) : issues, [issues, filter])
  let index = shown.findIndex(i => i.issue === current)
  if (index < 0 && shown.length) index = Math.max(0, shown.findIndex(i => i.to >= last.current))
  const item = index >= 0 ? shown[index] : null
  if (item) last.current = item.from
  const go = (i: number) => { const next = shown[(i + shown.length) % shown.length]; if (!next) return; last.current = next.from; setCurrent(next.issue); selectRange(next.from, next.to, false) }
  // Show the first issue in the document when the pane opens or the previous one is dealt with.
  const follow = useRef(true)
  useEffect(() => { if (item && follow.current) { follow.current = false; setCurrent(item.issue); selectRange(item.from, item.to, false) } }, [item?.issue])
  const checking = status === 'checking' || status === 'idle'
  return <div className="pane-body editor-pane">
    <div className="proof-counts" role="group" aria-label="Issues by category">
      {CATEGORIES.map(([id, name]) => <button key={id} type="button" className={`proof-count proof-count-${id} ${filter === id ? 'active' : ''}`} aria-pressed={filter === id} disabled={!settings[id]} onClick={() => { follow.current = true; setFilter(filter === id ? null : id) }}>
        <span>{name}</span><strong>{!settings[id] ? 'Off' : issues.filter(i => i.issue.category === id).length}</strong>
      </button>)}
    </div>
    {item ? <>
      <div className="row gap proof-nav"><span className="flex small muted" aria-live="polite">{index + 1} of {shown.length}{checking ? ', still checking…' : ''}</span>
        <button type="button" className="icon-btn" aria-label="Previous issue" title="Previous issue" onClick={() => go(index - 1)}><ArrowUp size={15} /></button>
        <button type="button" className="icon-btn" aria-label="Next issue" title="Next issue" onClick={() => go(index + 1)}><ArrowDown size={15} /></button></div>
      <IssueCard item={item} all={issues} readOnly={readOnly} onDone={() => { follow.current = true }} />
    </> : <div className="pane-empty">{checking ? <p>Checking the document…</p> : status === 'off' ? <p>{isEnglish(language) ? 'Checking is turned off.' : `Grammar and style checks are for English. Spelling in ${languageName(language)} uses this computer's dictionary, if it has one.`}</p>
      : <><Check size={28} color="var(--accent)" /><p>{filter ? `No ${filter} issues.` : 'No issues found.'}</p></>}
      {status === 'done' && <button type="button" className="btn" onClick={clearIgnoredOnce}>Show ignored issues</button>}</div>}
    {grammarError && settings.grammar && <p className="small muted">Grammar could not be checked: {grammarError}</p>}
    <div className="pane-footer proof-footer"><span className="flex small muted">{languageName(language)}</span><button type="button" className="btn small-btn" onClick={() => useUi.getState().openDialog({ type: 'autoCorrect', tab: 'proofing' })}><Settings2 size={12} /> Options…</button></div>
  </div>
}
