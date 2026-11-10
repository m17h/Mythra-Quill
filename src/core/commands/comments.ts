import type { Command } from 'prosemirror-state'
import type { Node as PMNode } from 'prosemirror-model'
import { docAttrs, newId } from '../model/document'
import type { CommentDef } from '../model/schema'

export function listComments(doc: PMNode): { def: CommentDef; from: number; to: number; quote: string; replies: CommentDef[] }[] {
  const defs = docAttrs(doc).comments
  return defs.filter(d => !d.parentId).map(def => {
    let from = -1, to = -1, quote = ''
    doc.descendants((node, pos) => {
      if (node.isInline && node.marks.some(m => m.type.name === 'comment' && m.attrs.id === def.id)) { if (from < 0) from = pos; to = pos + node.nodeSize; quote += node.text ?? '' }
    })
    const replies: CommentDef[] = []
    const ids = new Set([def.id])
    for (let added = true; added;) { added = false; for (const d of defs) if (d.parentId && ids.has(d.parentId) && !ids.has(d.id)) { ids.add(d.id); replies.push(d); added = true } }
    return { def, from, to, quote, replies }
  })
}
export const addComment = (text: string, author: string): Command => (state, dispatch) => {
  if (state.selection.empty || !text.trim()) return false
  if (dispatch) {
    const def: CommentDef = { id: newId('c'), text, author, date: new Date().toISOString(), resolved: false }
    dispatch(state.tr.addMark(state.selection.from, state.selection.to, state.schema.marks.comment.create({ id: def.id })).setDocAttribute('comments', [...docAttrs(state.doc).comments, def]))
  }
  return true
}
export const replyToComment = (parentId: string, text: string, author: string): Command => (state, dispatch) => {
  const defs = docAttrs(state.doc).comments
  if (!defs.some(d => d.id === parentId) || !text.trim()) return false
  if (dispatch) dispatch(state.tr.setDocAttribute('comments', [...defs, { id: newId('c'), parentId, text, author, date: new Date().toISOString(), resolved: false }]))
  return true
}
const patchComment = (id: string, patch: Partial<CommentDef>): Command => (state, dispatch) => {
  const defs = docAttrs(state.doc).comments
  if (!defs.some(d => d.id === id)) return false
  if (dispatch) dispatch(state.tr.setDocAttribute('comments', defs.map(d => d.id === id ? { ...d, ...patch } : d)))
  return true
}
export const editComment = (id: string, text: string): Command => patchComment(id, { text })
export const resolveComment = (id: string, resolved = true): Command => patchComment(id, { resolved })
export const deleteComment = (id: string): Command => (state, dispatch) => {
  const defs = docAttrs(state.doc).comments
  if (!defs.some(d => d.id === id)) return false
  const ids = new Set([id])
  for (let added = true; added;) { added = false; for (const d of defs) if (d.parentId && ids.has(d.parentId) && !ids.has(d.id)) { ids.add(d.id); added = true } }
  if (dispatch) {
    const tr = state.tr.setDocAttribute('comments', defs.filter(d => !ids.has(d.id)))
    state.doc.descendants((node, pos) => { for (const m of node.marks) if (m.type.name === 'comment' && ids.has(m.attrs.id)) tr.removeMark(pos, pos + node.nodeSize, m) })
    dispatch(tr)
  }
  return true
}
