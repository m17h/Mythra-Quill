/**
 * A small ProseMirror editor over block JSON (header/footer, footnote body), same schema as the main
 * document. The nested doc carries the main doc's attrs so styles/numbering render identically.
 */
import { EditorState, TextSelection } from 'prosemirror-state'
import { EditorView } from 'prosemirror-view'
import { history } from 'prosemirror-history'
import type { Node as PMNode } from 'prosemirror-model'
import { schema, type BlockJSON } from '@core/model/schema'
import { blocksFromJSON } from '@core/model/document'
import { editingKeymaps } from './keymap'
import { autoCorrectPlugin } from './autocorrect'
import { formattingPlugin } from './formatting'
import { viewOptionsPlugin } from './options'
import { createNodeViews, markViews } from './nodeviews'
import { columnResizing, tableEditing } from 'prosemirror-tables'
import { keymap } from 'prosemirror-keymap'
import { QuillTableView } from './tableView'

export interface NestedEditor {
  view: EditorView
  blocks(): BlockJSON[]
  changed(): boolean
  destroy(): void
}

export function createNestedEditor(mount: HTMLElement, blocks: BlockJSON[] | null | undefined, mainDoc: PMNode, opts: { defaultStyle?: string; onEscape?: () => void; onCommit?: () => void; onChange?: () => void; className?: string; readOnly?: boolean } = {}): NestedEditor {
  const content = blocks && blocks.length ? blocksFromJSON(blocks) : [schema.nodes.paragraph.create({ styleId: opts.defaultStyle ?? 'Normal' })]
  const doc = schema.nodes.doc.create(mainDoc.attrs, [schema.nodes.section.create(null, content)])
  const initial = JSON.stringify(doc.firstChild!.content.toJSON())
  const state = EditorState.create({
    doc,
    plugins: [
      keymap({ Escape: () => { opts.onEscape?.(); return true } }),
      history(), autoCorrectPlugin(), ...editingKeymaps(),
      columnResizing({ cellMinWidth: 24, View: QuillTableView }), tableEditing(),
      viewOptionsPlugin({ mode: 'web', hfEditing: false }), formattingPlugin()
    ]
  })
  const view: EditorView = new EditorView(mount, {
    state,
    dispatchTransaction: tr => { view.updateState(view.state.apply(tr)); if (tr.docChanged) opts.onChange?.() },
    nodeViews: createNodeViews({ nested: true }),
    markViews,
    editable: () => !opts.readOnly,
    attributes: { class: `q-editor q-nested ${opts.className ?? ''}`, spellcheck: 'true' }
  })
  view.dispatch(view.state.tr.setSelection(TextSelection.atEnd(view.state.doc)))
  open.add(view)
  lastFocused = view
  view.dom.addEventListener('focusin', () => { lastFocused = view })
  return {
    view,
    blocks: () => (view.state.doc.firstChild!.content.toJSON() as BlockJSON[]) ?? [],
    changed: () => JSON.stringify(view.state.doc.firstChild!.content.toJSON()) !== initial,
    destroy: () => { open.delete(view); if (lastFocused === view) lastFocused = [...open].at(-1) ?? null; view.destroy() }
  }
}

const open = new Set<EditorView>()
let lastFocused: EditorView | null = null
/**
 * The nested EditorView (header/footer or footnote body) whose session is open and most recently had
 * focus, or null when no nested session is open. Chrome runs formatting commands against it.
 */
export function getActiveNestedView(): EditorView | null {
  return lastFocused && !lastFocused.isDestroyed && open.has(lastFocused) ? lastFocused : null
}
