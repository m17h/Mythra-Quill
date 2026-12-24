/**
 * Spelling, grammar and style underlines. The decorations are the list of issues: they move with edits,
 * and an edit that touches one drops it until the paragraph is checked again (proofing/checker.ts).
 */
import { Plugin, PluginKey, type EditorState } from 'prosemirror-state'
import { Decoration, DecorationSet } from 'prosemirror-view'
import { docAttrs } from '@core/model/document'
import { isEnglish } from '@core/proofing/languages'
import type { GrammarSuggestion, IssueCategory } from '@renderer/proofing/rules'
import { useSettings } from '@renderer/state/settings'

export interface ProofIssue {
  category: IssueCategory
  rule: string
  /** Kind of problem, e.g. "Repetition". */
  label: string
  message: string
  text: string
  /** Text around the problem; identifies it for Ignore Once and is shown in the Editor pane. */
  before: string
  after: string
  /** null = ask the spelling engine when needed. */
  suggestions: GrammarSuggestion[] | null
}
export interface PlacedIssue { from: number; to: number; issue: ProofIssue }
/** New issues for whole paragraphs; everything underlined in those ranges is replaced. */
export interface ProofingMeta { ranges: { from: number; to: number; issues: PlacedIssue[] }[]; reset?: boolean }
export const proofingKey = new PluginKey<DecorationSet>('quill:proofing')

const decorate = (i: PlacedIssue): Decoration => Decoration.inline(i.from, i.to, { class: `q-proof q-proof-${i.issue.category}` }, { issue: i.issue })
export function proofingPlugin(): Plugin<DecorationSet> {
  return new Plugin<DecorationSet>({
    key: proofingKey,
    state: {
      init: () => DecorationSet.empty,
      apply(tr, value) {
        let set = value
        if (tr.docChanged && set !== DecorationSet.empty) {
          set = set.map(tr.mapping, tr.doc)
          tr.mapping.maps.forEach((map, i) => {
            const rest = tr.mapping.slice(i + 1)
            map.forEach((_a, _b, from, to) => { const touched = set.find(rest.map(from, -1), rest.map(to, 1)); if (touched.length) set = set.remove(touched) })
          })
        }
        const meta = tr.getMeta(proofingKey) as ProofingMeta | undefined
        if (!meta) return set
        if (meta.reset) set = DecorationSet.empty
        const old = set === DecorationSet.empty ? [] : meta.ranges.flatMap(r => set.find(r.from, r.to))
        return set.remove(old).add(tr.doc, meta.ranges.flatMap(r => r.issues.map(decorate)))
      }
    },
    props: { decorations: state => proofingKey.getState(state) }
  })
}

const lists = new WeakMap<DecorationSet, PlacedIssue[]>()
/** Every underlined issue in document order. */
export function placedIssues(state: EditorState): PlacedIssue[] {
  const set = proofingKey.getState(state)
  if (!set) return []
  let list = lists.get(set)
  if (!list) {
    list = set.find().map(d => ({ from: d.from, to: d.to, issue: (d.spec as { issue: ProofIssue }).issue })).sort((a, b) => a.from - b.from || a.to - b.to)
    lists.set(set, list)
  }
  return list
}
export const issueAt = (state: EditorState, pos: number): PlacedIssue | null => {
  const hits = placedIssues(state).filter(i => i.from <= pos && i.to >= pos)
  return hits.find(i => i.issue.category === 'spelling') ?? hits[0] ?? null
}

/** English is checked by the app; other languages use the system's spelling checker. */
export const nativeSpelling = (state: EditorState): 'true' | 'false' => useSettings.getState().proofing.spelling && !isEnglish(docAttrs(state.doc).settings.language) ? 'true' : 'false'
