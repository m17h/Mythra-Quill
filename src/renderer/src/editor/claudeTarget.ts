/**
 * Where a Claude quick action applies. The range is mapped through every transaction, so the document can be edited
 * while Claude writes. Also draws the quiet "draft with Claude" hint on the empty paragraph holding the cursor.
 * Must not import the doc store (see plugins.ts).
 */
import { Plugin, PluginKey, type EditorState, type Transaction } from 'prosemirror-state'
import { Decoration, DecorationSet } from 'prosemirror-view'

export interface ClaudeTarget { from: number; to: number; /** Show which text the request is about. */ visible: boolean }
export const claudeTargetKey = new PluginKey<ClaudeTarget | null>('quill-claude-target')

/** Set by the app: the hint's words, or null for no hint (turned off, read mode, a card is open). */
export const claudeHint: { text: () => string | null } = { text: () => null }

export function claudeTargetPlugin(): Plugin<ClaudeTarget | null> {
  return new Plugin<ClaudeTarget | null>({
    key: claudeTargetKey,
    state: {
      init: () => null,
      apply(tr, value) {
        const meta = tr.getMeta(claudeTargetKey) as ClaudeTarget | null | undefined
        if (meta !== undefined) return meta
        if (!value || !tr.docChanged) return value
        if (value.from === value.to) { const at = tr.mapping.map(value.from, -1); return { ...value, from: at, to: at } }
        // Text typed right before or after the passage is not part of it.
        const from = tr.mapping.map(value.from, 1), to = tr.mapping.map(value.to, -1)
        return { ...value, from: Math.min(from, to), to: Math.max(from, to) }
      }
    },
    props: {
      decorations(state) {
        const target = claudeTargetKey.getState(state), list: Decoration[] = []
        if (target?.visible && target.to > target.from) list.push(Decoration.inline(target.from, target.to, { class: 'q-claude-target' }))
        const hint = emptyParagraph(state), text = hint === null ? null : claudeHint.text()
        if (hint !== null && text) list.push(Decoration.node(hint, hint + 2, { 'data-claude-hint': text }))
        return list.length ? DecorationSet.create(state.doc, list) : null
      }
    }
  })
}
export function setClaudeTarget(tr: Transaction, target: ClaudeTarget | null): Transaction { return tr.setMeta(claudeTargetKey, target).setMeta('addToHistory', false) }
export const claudeTarget = (state: EditorState): ClaudeTarget | null => claudeTargetKey.getState(state) ?? null

/** Position of the empty body paragraph holding the cursor: not in a table or a list, where the hint would be in the way. */
function emptyParagraph(state: EditorState): number | null {
  const { selection } = state, $from = selection.$from
  if (!selection.empty || $from.depth !== 2 || $from.parent.type.name !== 'paragraph' || $from.parent.content.size) return null
  return $from.parent.attrs.numId ? null : $from.before()
}
