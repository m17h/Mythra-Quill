/** The part of the document "Search in: Current selection" looks at: kept through edits and lightly tinted. */
import { Plugin, PluginKey, type EditorState } from 'prosemirror-state'
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view'

export interface FindRange { from: number; to: number }
const key = new PluginKey<FindRange | null>('quill-find-range')
export function findRangePlugin(): Plugin<FindRange | null> {
  return new Plugin<FindRange | null>({
    key,
    state: {
      init: () => null,
      apply(tr, range) {
        const meta = tr.getMeta(key) as { range: FindRange | null } | undefined
        if (meta) return meta.range
        if (!range || !tr.docChanged) return range
        const from = tr.mapping.map(range.from, -1), to = tr.mapping.map(range.to, 1)
        return to > from ? { from, to } : null
      }
    },
    props: { decorations: state => { const r = key.getState(state); return r ? DecorationSet.create(state.doc, [Decoration.inline(r.from, r.to, { class: 'q-find-range' })]) : null } }
  })
}
export const findRangeOf = (state: EditorState): FindRange | null => key.getState(state) ?? null
export function setFindRange(view: EditorView | null, range: FindRange | null): void {
  if (view && !view.isDestroyed && (range || findRangeOf(view.state))) view.dispatch(view.state.tr.setMeta(key, { range }).setMeta('addToHistory', false))
}
