/**
 * EditorState factory + DOM-free core plugins. The renderer passes its view plugins (keymaps,
 * pagination, node views, ...) as `extraPlugins`; tests and headless tools use core plugins only.
 *
 * Transaction meta conventions (read by the doc store, history and Claude bridge):
 *   tr.setMeta(ORIGIN, 'user' | 'claude' | 'import' | 'system')   default 'user'
 *   tr.setMeta('addToHistory', false)                              not undoable (e.g. TOC page refresh)
 * One Claude tool call = one transaction = one undo step (see core/api).
 */
import { EditorState, Plugin, PluginKey, type Transaction } from 'prosemirror-state'
import { history } from 'prosemirror-history'
import type { Node as PMNode } from 'prosemirror-model'
import { createDocument, newId } from './document'
import { trackChangesPlugin } from '../commands/trackChanges'
import { protectionPlugin } from '../protection/protect'

export type ChangeOrigin = 'user' | 'claude' | 'import' | 'system'
export const ORIGIN = 'quill:origin'
export const originOf = (tr: Transaction): ChangeOrigin => (tr.getMeta(ORIGIN) as ChangeOrigin | undefined) ?? 'user'

const ID_PREFIX: Record<string, string> = { paragraph: 'p', table: 't', section: 's', toc: 'toc' }
export const blockIdsKey = new PluginKey('quill:blockIds')

/**
 * Keeps `id` attrs on paragraphs, tables, sections and TOCs present and unique (split/paste duplicate attrs).
 * Ids are stable handles for comments, TOC targets, cross-references and Claude tools.
 */
export function blockIdPlugin(): Plugin {
  return new Plugin({
    key: blockIdsKey,
    appendTransaction(trs, _old, state) {
      if (!trs.some(tr => tr.docChanged)) return null
      const tr = fixBlockIds(state.doc, state.tr)
      if (!tr.docChanged) return null
      return tr.setMeta('addToHistory', false).setMeta(ORIGIN, 'system')
    }
  })
}
/** Assign missing/duplicate block ids on `tr` (pure helper, also used by importers). */
export function fixBlockIds(doc: PMNode, tr: Transaction): Transaction {
  const seen = new Set<string>()
  doc.descendants((node, pos) => {
    const prefix = ID_PREFIX[node.type.name]
    if (prefix) {
      const id = node.attrs.id as string | null
      if (!id || seen.has(id)) { const fresh = newId(prefix); tr.setNodeAttribute(pos, 'id', fresh); seen.add(fresh) }
      else seen.add(id)
    }
    return !node.isInline && node.type.name !== 'paragraph'
  })
  return tr
}
/** Same as fixBlockIds but returns a new document (for importers that build docs without a state). */
export function withBlockIds(doc: PMNode): PMNode {
  const state = EditorState.create({ doc })
  return fixBlockIds(doc, state.tr).doc
}

/** Core plugins present in every state. Additional core plugins (e.g. track changes) are appended here. */
export const corePluginFactories: (() => Plugin)[] = [() => history({ depth: 500, newGroupDelay: 600 }), blockIdPlugin, trackChangesPlugin, protectionPlugin]

export function createEditorState(doc: PMNode = createDocument(), extraPlugins: Plugin[] = []): EditorState {
  return EditorState.create({ doc: withBlockIds(doc), plugins: [...corePluginFactories.map(f => f()), ...extraPlugins] })
}

