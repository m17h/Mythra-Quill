/**
 * Background proofing of the document: spelling (Hunspell, or Harper's word list for non-US English) and
 * grammar and style (Harper), both in workers. Only paragraphs that changed are checked, a moment after
 * typing stops, starting with those near the cursor.
 */
import { create } from 'zustand'
import type { Node as PMNode } from 'prosemirror-model'
import type { EditorState, Transaction } from 'prosemirror-state'
import { docAttrs } from '@core/model/document'
import { dialectOf, isEnglish, type Dialect } from '@core/proofing/languages'
import { mapRange, proofText, proofWords, replaceProofRange, segmentsIn, textOffset, type ProofText } from '@core/proofing/text'
import { placedIssues, proofingKey, type PlacedIssue, type ProofingMeta, type ProofIssue } from '@renderer/editor/proofing'
import { customWords, isIgnored, misspelled, suggestions as suggestFor, useSpelling } from '@renderer/spelling/client'
import { useDoc } from '@renderer/state/doc'
import { useSettings } from '@renderer/state/settings'
import type { ProofingSettings } from '@renderer/state/proofSettings'
import { appExtras } from '@renderer/util/native'
import { lintTexts } from './grammar'
import { isSpellingVariant, type GrammarIssue, type GrammarSuggestion } from './rules'

export interface ProofingStatus {
  /** 'off' = nothing to check (switched off, or not English). */
  status: 'idle' | 'off' | 'checking' | 'done'
  /** Why grammar is missing, if it could not be loaded. */
  grammarError: string | null
  remaining: number
}
export const useProofing = create<ProofingStatus>(() => ({ status: 'idle', grammarError: null, remaining: 0 }))

interface Found { start: number; end: number; issue: ProofIssue }
interface Para { node: PMNode; pos: number; plain: boolean }
export interface Engines { misspelled(words: string[]): Promise<Set<string>>; suggest(word: string): Promise<string[]>; lint: typeof lintTexts }
const engines: Engines = { misspelled, suggest: suggestFor, lint: lintTexts }

const ignoredOnce = new Set<string>()
const keyOf = (i: ProofIssue): string => `${i.rule}|${i.text}|${i.before}|${i.after}`

/** Language most of the paragraph's letters are in, or null when none of it should be checked. */
function languageOf(p: ProofText, language: string): string | null {
  const letters = new Map<string, number>()
  for (const s of p.segments) if (!s.noProof && s.editable) { const n = p.text.slice(s.start, s.start + s.length).match(/\p{L}/gu)?.length ?? 0; if (n) { const l = s.lang ?? language; letters.set(l, (letters.get(l) ?? 0) + n) } }
  return [...letters].filter(([l]) => isEnglish(l)).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
}
const describe = (p: ProofText, start: number, end: number): Pick<ProofIssue, 'text' | 'before' | 'after'> => ({ text: p.text.slice(start, end), before: p.text.slice(Math.max(0, start - 30), start), after: p.text.slice(end, end + 30) })
/** Checked text must be ordinary, editable, in the language being checked and not marked "do not check". */
const checkable = (p: ProofText, start: number, end: number, language: string): boolean => {
  const segments = segmentsIn(p, start, end)
  return segments.length > 0 && segments.every(s => s.editable && !s.noProof && isEnglish(s.lang ?? language))
}

/** Check paragraphs of one dialect. Exported for tests. */
export async function checkParagraphs(paras: { text: ProofText; plain: boolean }[], dialect: Dialect, language: string, settings: ProofingSettings, use: Engines = engines): Promise<{ found: Found[][]; grammarError: string | null }> {
  const us = dialect === 'American', wantGrammar = settings.grammar || settings.style
  let grammarError: string | null = null, linted: GrammarIssue[][] = paras.map(() => [])
  if (wantGrammar || settings.spelling && !us) {
    try { linted = await use.lint(paras.map(p => p.text.text), { dialect, disabled: settings.disabledRules, optional: settings.optionalRules }) } catch (e) { grammarError = e instanceof Error ? e.message : String(e) }
  }
  const words = paras.map(p => proofWords(p.text.text))
  const wrong = settings.spelling ? await use.misspelled([...new Set(words.flat().map(w => w.word))]) : new Set<string>()
  const own = us ? null : new Set(customWords())
  const found = await Promise.all(paras.map(async (p, i) => {
    const out: Found[] = [], text = p.text.text
    const add = (start: number, end: number, issue: Omit<ProofIssue, 'text' | 'before' | 'after'>): void => { if (checkable(p.text, start, end, language)) out.push({ start, end, issue: { ...issue, ...describe(p.text, start, end) } }) }
    const spelling = (start: number, end: number, suggestions: GrammarSuggestion[] | null): void => add(start, end, { category: 'spelling', rule: 'Spelling', label: 'Spelling', message: 'Not in the dictionary.', suggestions })
    if (settings.spelling) for (const w of words[i]) {
      if (isIgnored(w.word) || settings.ignoreUppercase && w.word.length > 1 && w.word === w.word.toUpperCase()) continue
      if (us) { if (wrong.has(w.word)) spelling(w.start, w.end, null); continue }
      if (own!.has(w.word)) continue
      const hit = linted[i].find(l => l.category === 'spelling' && l.start === w.start)
      if (grammarError) { if (wrong.has(w.word) && !(await use.suggest(w.word)).some(s => isSpellingVariant(s, w.word))) spelling(w.start, w.end, null) }
      else if (hit && (wrong.has(w.word) || hit.suggestions[0] && isSpellingVariant(hit.suggestions[0].text, w.word))) spelling(w.start, w.end, hit.suggestions)
    }
    const taken = [...out]
    for (const l of linted[i]) {
      if (l.category === 'spelling' || !settings[l.category]) continue
      // Headings, list items and cells are often fragments.
      if (p.plain && l.rule === 'SentenceCapitalization' && !text.slice(0, l.start).trim()) continue
      if (taken.some(t => t.start < l.end && t.end > l.start)) continue
      const f = out.length
      add(l.start, l.end, { category: l.category, rule: l.rule, label: l.label, message: l.message, suggestions: l.suggestions })
      if (out.length > f) taken.push(out[f])
    }
    return out.sort((a, b) => a.start - b.start)
  }))
  return { found, grammarError }
}

let epoch = 0
const cache = new WeakMap<PMNode, { epoch: number; plain: boolean; found: Found[] }>()
let held: number | null = null

function paragraphs(doc: PMNode): Para[] {
  const out: Para[] = []
  doc.descendants((node, pos, parent) => {
    if (node.type.name === 'toc') return false
    if (node.type.name !== 'paragraph') return !node.isInline
    if (node.content.size) out.push({ node, pos, plain: Boolean(node.attrs.numId) || parent?.type.name !== 'section' || /^(Heading|Title|Subtitle|Caption)/.test(String(node.attrs.styleId)) || !/[.!?]["'”’)]*\s*$/.test(proofText(node).text) })
    return false
  })
  return out
}

/** Bring the underlines in line with everything checked so far, in one view-only transaction. */
function paint(state: EditorState): void {
  const shown = placedIssues(state), meta: ProofingMeta = { ranges: [] }
  const caret = state.selection.empty ? state.selection.head : -1
  held = null
  let k = 0
  for (const para of paragraphs(state.doc)) {
    const end = para.pos + para.node.nodeSize
    while (k < shown.length && shown[k].from < para.pos) k++
    const first = k
    while (k < shown.length && shown[k].from < end) k++
    const hit = cache.get(para.node)
    if (!hit || hit.epoch !== epoch) continue
    const p = proofText(para.node), issues: PlacedIssue[] = []
    for (const f of hit.found) {
      const r = mapRange(p, f.start, f.end)
      if (!r || ignoredOnce.has(keyOf(f.issue))) continue
      const from = para.pos + 1 + r.from, to = para.pos + 1 + r.to
      // The word being typed is not wrong yet.
      if (to === caret && f.issue.category === 'spelling') { held = caret; continue }
      issues.push({ from, to, issue: f.issue })
    }
    if (issues.length !== k - first || issues.some((x, i) => x.from !== shown[first + i].from || x.to !== shown[first + i].to || x.issue !== shown[first + i].issue)) meta.ranges.push({ from: para.pos + 1, to: end - 1, issues })
  }
  if (meta.ranges.length) useDoc.getState().dispatch(viewOnly(state.tr.setMeta(proofingKey, meta)))
}
let told = ''
/** Text in other languages is checked by the system's spelling checker: tell it which ones. */
function tellSystem(all: Para[], language: string): void {
  const used = new Set([language])
  for (const p of all) for (const s of proofText(p.node).segments) if (s.lang) used.add(s.lang)
  const others = [...used].filter(l => !isEnglish(l)).sort(), key = others.join()
  if (key === told) return
  told = key
  appExtras().setSpellLanguages?.(others)
}
const viewOnly = (tr: Transaction): Transaction => tr.setMeta('addToHistory', false)

let running = false, again = false
async function run(): Promise<void> {
  if (running) { again = true; return }
  running = true
  try {
    for (let first = true; ; first = false) {
      again = false
      const { state } = useDoc.getState(), settings = useSettings.getState().proofing, language = docAttrs(state.doc).settings.language, at = epoch
      const any = settings.spelling || settings.grammar || settings.style
      if (!any) {
        if (placedIssues(state).length) useDoc.getState().dispatch(viewOnly(state.tr.setMeta(proofingKey, { ranges: [], reset: true } satisfies ProofingMeta)))
        useProofing.setState({ status: 'off', remaining: 0 }); return
      }
      const all = paragraphs(state.doc)
      const todo = all.filter(p => { const c = cache.get(p.node); return !c || c.epoch !== at || c.plain !== p.plain })
      if (!todo.length) {
        paint(state)
        tellSystem(all, language)
        useProofing.setState({ status: isEnglish(language) || all.some(p => languageOf(proofText(p.node), language)) ? 'done' : 'off', remaining: 0 })
        return
      }
      const here = state.selection.head
      todo.sort((a, b) => Math.abs(a.pos - here) - Math.abs(b.pos - here))
      const batch: Para[] = []
      let size = 0, dialect: Dialect | null = null
      for (const p of todo) {
        const l = languageOf(proofText(p.node), language)
        if (!l) { cache.set(p.node, { epoch: at, plain: p.plain, found: [] }); continue }
        dialect ??= dialectOf(l)
        if (dialectOf(l) !== dialect) continue
        batch.push(p); size += p.node.content.size
        if (size > (first ? 4000 : 20000)) break
      }
      if (batch.length) {
        useProofing.setState({ status: 'checking', remaining: todo.length })
        const { found, grammarError } = await checkParagraphs(batch.map(p => ({ text: proofText(p.node), plain: p.plain })), dialect ?? 'American', language, settings)
        if (grammarError !== useProofing.getState().grammarError) useProofing.setState({ grammarError })
        if (at === epoch) batch.forEach((p, i) => cache.set(p.node, { epoch: at, plain: p.plain, found: found[i] }))
      }
      // While someone is typing, the next check is already scheduled; show results then.
      if (!pending) paint(useDoc.getState().state)
      if (pending && again) return
    }
  } catch (e) {
    useProofing.setState({ status: 'done', remaining: 0 })
    console.error('Proofing failed', e)
  } finally {
    running = false
    if (again && !pending) schedule(0)
  }
}

let pending: ReturnType<typeof setTimeout> | undefined
function schedule(delay: number): void {
  if (pending) clearTimeout(pending)
  pending = setTimeout(() => { pending = undefined; void run() }, delay)
}
/** Check everything again (settings, dictionary or language changed). */
export function recheck(): void { epoch++; schedule(50) }

let installed = false
export function installProofing(delay = 600, startAfter = 1500): () => void {
  if (installed) return () => {}
  installed = true
  const offs = [
    useDoc.subscribe((s, prev) => {
      if (s.state.doc !== prev.state.doc) {
        if (docAttrs(s.state.doc).settings.language !== docAttrs(prev.state.doc).settings.language) epoch++
        schedule(s.generation === prev.generation ? delay : 300)
      } else if (held !== null && s.state.selection.head !== held) { held = null; schedule(150) }
    }),
    useSettings.subscribe((s, prev) => { if (s.proofing !== prev.proofing && ['spelling', 'grammar', 'style', 'disabledRules', 'optionalRules', 'ignoreUppercase'].some(k => s.proofing[k as keyof ProofingSettings] !== prev.proofing[k as keyof ProofingSettings])) recheck() }),
    useSpelling.subscribe((s, prev) => { if (s.revision !== prev.revision) recheck() })
  ]
  // The first check waits until the app has settled, so opening a document stays quick.
  schedule(startAfter)
  return () => { installed = false; if (pending) clearTimeout(pending); pending = undefined; offs.forEach(off => off()) }
}

/** Hide this one occurrence for the session. */
export function ignoreOnce(issue: ProofIssue): void { ignoredOnce.add(keyOf(issue)); paint(useDoc.getState().state) }
export function clearIgnoredOnce(): void { ignoredOnce.clear(); schedule(0) }
/** Never show a grammar or style rule again (undone in the options). */
export function ignoreRule(rule: string): void {
  const { proofing, update } = useSettings.getState()
  update({ proofing: { ...proofing, disabledRules: [...new Set([...proofing.disabledRules, rule])] } })
}
export async function suggestionsFor(issue: ProofIssue): Promise<GrammarSuggestion[]> {
  return issue.suggestions ?? (await suggestFor(issue.text)).slice(0, 8).map(text => ({ kind: 'replace', text }))
}

/** Apply a suggestion to one or more issues in a single undo step. */
export function fixIssues(items: PlacedIssue[], suggestion: GrammarSuggestion): (state: EditorState, dispatch?: (tr: Transaction) => void) => boolean {
  return (state, dispatch) => {
    const tr = state.tr
    let changed = false
    for (const item of [...items].sort((a, b) => b.from - a.from)) {
      const $from = state.doc.resolve(item.from)
      if ($from.parent.type.name !== 'paragraph') continue
      const p = proofText($from.parent), start = textOffset(p, $from.parentOffset), end = start + item.issue.text.length
      if (p.text.slice(start, end) !== item.issue.text) continue
      changed = (suggestion.kind === 'insertAfter' ? replaceProofRange(tr, $from.before(), end, end, suggestion.text) : replaceProofRange(tr, $from.before(), start, end, suggestion.kind === 'remove' ? '' : suggestion.text)) || changed
    }
    if (changed && dispatch) dispatch(tr.scrollIntoView())
    return changed
  }
}
