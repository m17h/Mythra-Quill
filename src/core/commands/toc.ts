import type { Command } from 'prosemirror-state'
import type { Node as PMNode } from 'prosemirror-model'
import { schema } from '../model/schema'
import { documentOutline, newId } from '../model/document'
import { insertBlock } from './insert'
export function tocEntries(doc: PMNode, levels = 3): { text: string; level: number; target: string | null; page: number | null }[] {
  return documentOutline(doc).filter(e => e.level <= levels).map(e => ({ text: e.text, level: e.level, target: e.id, page: null }))
}
export const insertToc = (opts: { levels?: number; title?: string } = {}): Command => (state, dispatch) => insertBlock(schema.nodes.toc.create({ id: newId('toc'), ...opts, entries: tocEntries(state.doc, opts.levels) }))(state, dispatch)
export const updateToc = (pageOf?: (pos: number) => number | null, displayPageOfPos?: (pos: number) => string | null): Command => (state, dispatch) => {
  if (dispatch) {
    const tr = state.tr.setMeta('addToHistory', false).setMeta('quill:origin', 'system'), outline = documentOutline(state.doc)
    state.doc.descendants((node, pos) => {
      if (node.type.name === 'toc') tr.setNodeAttribute(pos, 'entries', outline.filter(e => e.level <= node.attrs.levels).map(e => ({ text: e.text, level: e.level, target: e.id, page: displayPageOfPos?.(e.pos) ?? pageOf?.(e.pos) ?? null })))
    })
    if (tr.docChanged) dispatch(tr)
  }
  return true
}
