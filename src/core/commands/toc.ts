import type { Command } from 'prosemirror-state'
import type { Node as PMNode } from 'prosemirror-model'
import { contentsEntries, insertContents, refreshLists, type ListEntry } from './generatedLists'
export function tocEntries(doc: PMNode, levels = 3): ListEntry[] { return contentsEntries(doc, levels) }
export const insertToc = (opts: { levels?: number; title?: string } = {}): Command => insertContents(opts)
/** Update every generated list: contents, figures, index and bibliography. */
export const updateToc = (pageOf?: (pos: number) => number | null, displayPageOfPos?: (pos: number) => string | null): Command => (state, dispatch) => {
  if (dispatch) { const tr = refreshLists(state.tr.setMeta('addToHistory', false).setMeta('quill:origin', 'system'), { pageOf, displayPageOfPos }); if (tr.docChanged) dispatch(tr) }
  return true
}
