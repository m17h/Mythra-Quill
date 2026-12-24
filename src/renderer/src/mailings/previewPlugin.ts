/**
 * Preview Results: shows the values of one record in the merge fields without changing the document. Costs
 * nothing while the preview is off. Values are computed outside (actions.ts) and handed over by position.
 */
import { Plugin, PluginKey, type EditorState } from 'prosemirror-state'
import { Decoration, DecorationSet } from 'prosemirror-view'
import type { Node as PMNode } from 'prosemirror-model'

export const mergePreviewKey = new PluginKey<DecorationSet>('quill:mergePreview')
/** Called when the document changed under an open preview, so new fields get their value. */
export const previewHooks: { changed: (() => void) | null } = { changed: null }

const build = (doc: PMNode, values: Map<number, string>): DecorationSet => DecorationSet.create(doc, [...values].map(([pos, mergeText]) => Decoration.node(pos, pos + 1, { class: 'q-merge-value' }, { mergeText })))

export function mergePreviewPlugin(): Plugin<DecorationSet> {
  return new Plugin<DecorationSet>({
    key: mergePreviewKey,
    state: {
      init: () => DecorationSet.empty,
      apply(tr, value) {
        const next = tr.getMeta(mergePreviewKey) as { values: Map<number, string> | null } | undefined
        if (next) return next.values?.size ? build(tr.doc, next.values) : DecorationSet.empty
        return tr.docChanged && value !== DecorationSet.empty ? value.map(tr.mapping, tr.doc) : value
      }
    },
    props: { decorations: (state: EditorState) => mergePreviewKey.getState(state) },
    view: () => ({ update: (view, prev) => { if (view.state.doc !== prev.doc) previewHooks.changed?.() } })
  })
}
