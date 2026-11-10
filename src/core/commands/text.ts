import type { Command } from 'prosemirror-state'
import { findBlockById } from '../model/document'
export type CaseMode = 'upper' | 'lower' | 'title' | 'sentence' | 'toggle'
export const changeCase = (mode: CaseMode): Command => (state, dispatch) => {
  const { from, to } = state.selection
  if (from === to) return false
  const pieces: { from: number; to: number; text: string; marks: readonly import('prosemirror-model').Mark[] }[] = []
  let wordStart = true, sentenceStart = true
  state.doc.nodesBetween(from, to, (n, pos) => {
    if (n.type.name === 'paragraph') { wordStart = true; sentenceStart = true; return true }
    if (!n.isText || n.marks.some(m => m.type.name === 'deletion')) return true
    const a = Math.max(from, pos), b = Math.min(to, pos + n.nodeSize)
    const source = n.text!.slice(a - pos, b - pos)
    let text = ''
    for (const c of source) {
      const letter = /\p{L}/u.test(c)
      text += mode === 'upper' ? c.toUpperCase() : mode === 'lower' ? c.toLowerCase() : mode === 'toggle' ? c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase() : mode === 'title' ? wordStart ? c.toUpperCase() : c.toLowerCase() : sentenceStart && letter ? c.toUpperCase() : c.toLowerCase()
      if (letter) sentenceStart = false
      if (/[.!?]/u.test(c)) sentenceStart = true
      wordStart = !/[\p{L}\p{N}'’]/u.test(c)
    }
    pieces.push({ from: a, to: b, text, marks: n.marks }); return false
  })
  if (dispatch) { const tr = state.tr; for (const p of pieces.reverse()) tr.replaceWith(p.from, p.to, state.schema.text(p.text, p.marks)); dispatch(tr) }
  return true
}
export const deleteBlocks = (ids: string[]): Command => (state, dispatch) => {
  const blocks = [...new Set(ids)].map(id => { const b = findBlockById(state.doc, id); if (!b) throw new Error(`Block not found: ${id}`); return b })
  const roots = blocks.filter(b => !blocks.some(p => p !== b && p.pos < b.pos && p.pos + p.node.nodeSize >= b.pos + b.node.nodeSize)).sort((a, b) => b.pos - a.pos)
  if (!roots.length) return false
  if (dispatch) { const tr = state.tr; for (const b of roots) tr.delete(b.pos, b.pos + b.node.nodeSize); dispatch(tr) }
  return true
}
export const moveBlock = (id: string, direction: 1 | -1 | 'up' | 'down'): Command => (state, dispatch) => {
  const found = findBlockById(state.doc, id)
  if (!found) return false
  const $pos = state.doc.resolve(found.pos), parent = $pos.parent, index = $pos.index(), dir = direction === 'up' || direction === -1 ? -1 : 1
  const target = index + dir
  if (target < 0 || target >= parent.childCount) return false
  const sibling = parent.child(target)
  const from = dir < 0 ? found.pos - sibling.nodeSize : found.pos
  const to = dir < 0 ? found.pos + found.node.nodeSize : found.pos + found.node.nodeSize + sibling.nodeSize
  if (dispatch) dispatch(state.tr.replaceWith(from, to, dir < 0 ? [found.node, sibling] : [sibling, found.node]).setMeta('quill:revision-resolution', true))
  return true
}
