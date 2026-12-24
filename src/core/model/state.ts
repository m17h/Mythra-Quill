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
import { Fragment, type Node as PMNode } from 'prosemirror-model'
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
    appendTransaction(trs, old, state) {
      if (!trs.some(tr => tr.docChanged) || blockIdsStillUnique(old.doc, state.doc)) return null
      const tr = fixBlockIds(state.doc, state.tr)
      if (!tr.docChanged) { checkedDocs.add(state.doc); return null }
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
/** Documents whose block ids are known to be present and unique. */
const checkedDocs = new WeakSet<PMNode>()
/**
 * Quick check after an edit: only blocks that differ from a checked document are read. True when their ids are
 * present, unique among themselves and all come from the blocks they replace, so no other block can have them.
 * Anything else (paste, split, new blocks) returns false and gets the full fixBlockIds walk.
 */
function blockIdsStillUnique(before: PMNode, after: PMNode): boolean {
  if (checkedDocs.has(after)) return true
  if (!checkedDocs.has(before)) return false
  const oldIds = new Set<string>(), newIds = new Set<string>()
  const collect = (node: PMNode, ids: Set<string>): boolean => {
    let ok = true
    const one = (n: PMNode): boolean => {
      if (ID_PREFIX[n.type.name]) {
        const id = n.attrs.id as string | null
        if (!id || ids.has(id)) ok = false
        else ids.add(id)
      }
      return !n.isInline && n.type.name !== 'paragraph'
    }
    if (one(node)) node.descendants(one)
    return ok
  }
  /** Collect the ids of the children that differ, comparing identical children at both ends by reference. */
  const compare = (a: PMNode, b: PMNode): boolean => {
    let start = 0, endA = a.childCount, endB = b.childCount
    while (start < endA && start < endB && a.child(start) === b.child(start)) start++
    while (endA > start && endB > start && a.child(endA - 1) === b.child(endB - 1)) { endA--; endB-- }
    if (endA - start === 1 && endB - start === 1) {
      const x = a.child(start), y = b.child(start)
      if (x.type.name === 'section' && y.type.name === 'section' && x.attrs.id && x.attrs.id === y.attrs.id) { oldIds.add(x.attrs.id as string); newIds.add(x.attrs.id as string); return compare(x, y) }
    }
    for (let i = start; i < endA; i++) collect(a.child(i), oldIds)
    for (let i = start; i < endB; i++) if (!collect(b.child(i), newIds)) return false
    return true
  }
  if (!compare(before, after)) return false
  for (const id of newIds) if (!oldIds.has(id)) return false
  checkedDocs.add(after)
  return true
}
/** Same as fixBlockIds but returns a new document (for importers that build docs without a state). */
export function withBlockIds(doc: PMNode): PMNode {
  if (checkedDocs.has(doc)) return doc
  // Rebuilds the changed nodes in one walk: a transaction step per block takes long in big documents.
  const seen = new Set<string>()
  const visit = (node: PMNode): PMNode => {
    const prefix = ID_PREFIX[node.type.name]
    let id = node.attrs.id as string | null
    if (prefix) { if (!id || seen.has(id)) id = newId(prefix); seen.add(id) }
    const fresh = !!prefix && id !== node.attrs.id
    let content = node.content
    if (!node.isInline && node.type.name !== 'paragraph') {
      let changed = false
      const children: PMNode[] = []
      node.forEach(child => { const next = visit(child); if (next !== child) changed = true; children.push(next) })
      if (changed) content = Fragment.fromArray(children)
    }
    return fresh ? node.type.create({ ...node.attrs, id }, content, node.marks) : content === node.content ? node : node.copy(content)
  }
  const result = visit(doc)
  checkedDocs.add(result)
  return result
}

/** Core plugins present in every state. Additional core plugins (e.g. track changes) are appended here. */
export const corePluginFactories: (() => Plugin)[] = [() => history({ depth: 500, newGroupDelay: 600 }), blockIdPlugin, trackChangesPlugin, protectionPlugin]

export function createEditorState(doc: PMNode = createDocument(), extraPlugins: Plugin[] = []): EditorState {
  return EditorState.create({ doc: withBlockIds(doc), plugins: [...corePluginFactories.map(f => f()), ...extraPlugins] })
}

