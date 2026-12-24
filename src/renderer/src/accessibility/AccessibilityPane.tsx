/** Accessibility Checker (Review > Check Accessibility): what is hard to use for some readers, why, and how to fix it. */
import { useEffect, useMemo, useState, type JSX } from 'react'
import { ChevronDown, ChevronRight, CircleAlert, CircleCheck, Info, TriangleAlert } from 'lucide-react'
import { closeHistory } from 'prosemirror-history'
import { ACCESSIBILITY_RULES, applyAccessibilityFix, applyAccessibilityFixes, type AccessibilityIssue, type AccessibilityRule, type Severity } from '@core/accessibility'
import { useDoc } from '@renderer/state/doc'
import { toast, useUi } from '@renderer/state/ui'
import { run } from '@renderer/commands/registry'
import { readOnly, selectNodeAt, selectRange } from '@renderer/commands/actions/common'
import { checkNow, useAccessibility } from './checker'

const SEVERITY: Record<Severity, { title: string; icon: JSX.Element }> = {
  error: { title: 'Errors', icon: <CircleAlert size={14} className="a11y-error" /> },
  warning: { title: 'Warnings', icon: <TriangleAlert size={14} className="a11y-warning" /> },
  tip: { title: 'Tips', icon: <Info size={14} className="a11y-tip" /> }
}
const NODES = new Set<AccessibilityRule>(['altText', 'chartTitle', 'floatingObject'])
const WHOLE = new Set<AccessibilityRule>(['documentTitle', 'documentLanguage'])

function goTo(issue: AccessibilityIssue): void {
  if (WHOLE.has(issue.rule)) return
  if (NODES.has(issue.rule)) selectNodeAt(issue.from); else selectRange(issue.from, issue.to, false)
}
/** Issues are found again right before a fix, so a stale list never changes the wrong place. */
function fix(ids: Set<string>): void {
  const issues = checkNow().filter(i => ids.has(i.id) && i.fix), { state, dispatch } = useDoc.getState()
  if (!issues.length) { toast('That is already fixed.'); return }
  const tr = state.tr
  if (issues.length === 1) applyAccessibilityFix(tr, issues[0]); else applyAccessibilityFixes(tr, issues)
  if (!tr.docChanged) { toast('This can’t be fixed automatically.'); return }
  dispatch(closeHistory(tr)); checkNow()
}
/** Fixes that need the user's words open the right dialog. */
function byHand(issue: AccessibilityIssue): { label: string; run: () => void } | null {
  if (issue.rule === 'altText') return { label: 'Add alt text…', run: () => { selectNodeAt(issue.from); useUi.getState().openDialog({ type: 'altText', pos: issue.from }) } }
  if (issue.rule === 'chartTitle') return { label: 'Edit chart…', run: () => { selectNodeAt(issue.from); useUi.getState().openDialog({ type: 'chart', pos: issue.from }) } }
  if (issue.rule === 'linkText') return { label: 'Edit link…', run: () => { selectRange(issue.from, issue.to, false); run('insert.link') } }
  return null
}

function Rule({ rule, issues, open, toggle }: { rule: AccessibilityRule; issues: AccessibilityIssue[]; open: boolean; toggle: () => void }): JSX.Element {
  const [shown, setShown] = useState(50), about = ACCESSIBILITY_RULES[rule], locked = readOnly(), fixable = issues.filter(i => i.fix)
  return <section className="a11y-rule">
    <button type="button" className="a11y-rule-head" aria-expanded={open} onClick={toggle}>{open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}<span>{about.title}</span><small>{issues.length}</small></button>
    {open && <>
      <p className="a11y-why">{about.why}</p>
      {fixable.length > 1 && <button type="button" className="btn small-btn" disabled={locked} onClick={() => fix(new Set(fixable.map(i => i.id)))}>Fix all {fixable.length}</button>}
      <ul>{issues.slice(0, shown).map(i => { const manual = byHand(i); return <li key={i.id}>
        {WHOLE.has(i.rule) ? <span className="a11y-detail">{i.detail}</span> : <button type="button" className="a11y-detail" title="Go to it in the document" onClick={() => goTo(i)}>{i.detail}</button>}
        {i.fix && <button type="button" className="btn small-btn" disabled={locked} onClick={() => fix(new Set([i.id]))}>{i.fix}</button>}
        {!i.fix && manual && <button type="button" className="btn small-btn" disabled={locked} onClick={manual.run}>{manual.label}</button>}
      </li> })}</ul>
      {issues.length > shown && <button type="button" className="btn small-btn" onClick={() => setShown(n => n + 200)}>Show more ({issues.length - shown} left)</button>}
    </>}
  </section>
}

export function AccessibilityPane(): JSX.Element {
  const issues = useAccessibility(s => s.issues)
  const [closed, setClosed] = useState<Set<string>>(new Set())
  useEffect(() => { checkNow() }, [])
  const groups = useMemo(() => (['error', 'warning', 'tip'] as const).map(severity => {
    const rules = new Map<AccessibilityRule, AccessibilityIssue[]>()
    for (const i of issues) if (ACCESSIBILITY_RULES[i.rule].severity === severity) rules.set(i.rule, [...(rules.get(i.rule) ?? []), i])
    return { severity, rules: [...rules], count: [...rules.values()].reduce((n, r) => n + r.length, 0) }
  }).filter(g => g.count), [issues])
  if (!issues.length) return <div className="pane-body a11y-pane"><p className="pane-empty"><CircleCheck size={26} className="a11y-good" /><br />No accessibility problems found.<br /><br />Mythra Quill keeps checking while you work.</p></div>
  return <div className="pane-body a11y-pane">
    <p className="muted small">Fixing these makes the document easier to use for people with disabilities. Choose an item to see it in the document.</p>
    {groups.map(g => <div key={g.severity} className="a11y-group"><h3>{SEVERITY[g.severity].icon}{SEVERITY[g.severity].title}<small>{g.count}</small></h3>
      {g.rules.map(([rule, list]) => <Rule key={rule} rule={rule} issues={list} open={!closed.has(rule)} toggle={() => setClosed(c => { const next = new Set(c); if (!next.delete(rule)) next.add(rule); return next })} />)}</div>)}
  </div>
}
