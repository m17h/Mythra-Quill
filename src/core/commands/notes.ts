import type { Command } from 'prosemirror-state'
import type { Node as PMNode } from 'prosemirror-model'
import { schema, type BlockJSON } from '../model/schema'
import { blocksFromJSON, newId } from '../model/document'
import { insertInline } from './insert'
export type NoteKind = 'footnote' | 'endnote'
/** The reference mark goes after the selected text or object, as in Word. */
export const insertNote = (kind: NoteKind, text = ''): Command => insertInline(schema.nodes.footnote.create({ id: newId('note'), kind, content: [schema.nodes.paragraph.create(null, text ? schema.text(text) : undefined).toJSON()] }), true)
export const setNoteContent = (pos: number, blocks: BlockJSON[]): Command => (state, dispatch) => {
  const node = state.doc.nodeAt(pos)
  if (node?.type.name !== 'footnote') return false
  for (const b of blocks) { const n = schema.nodeFromJSON(b); n.check(); if (!n.type.spec.group?.split(' ').includes('block')) throw new Error('Note content must contain document blocks, not sections or inline nodes.') }
  if (dispatch) dispatch(state.tr.setNodeAttribute(pos, 'content', blocks))
  return true
}
export function listNotes(doc: PMNode): { pos: number; id: string; kind: NoteKind; number: number; text: string }[] {
  const counters = { footnote: 0, endnote: 0 }, notes: ReturnType<typeof listNotes> = []
  doc.descendants((n, pos) => {
    if (n.type.name === 'footnote') { const kind = n.attrs.kind as NoteKind; notes.push({ pos, id: n.attrs.id, kind, number: ++counters[kind], text: blocksFromJSON(n.attrs.content).map(b => b.textContent).join('\n') }) }
  })
  return notes
}
export const convertNotes = (from: NoteKind, to: NoteKind): Command => (state, dispatch) => {
  if (dispatch) { const tr = state.tr; state.doc.descendants((n, pos) => { if (n.type.name === 'footnote' && n.attrs.kind === from) tr.setNodeAttribute(pos, 'kind', to) }); dispatch(tr) }
  return true
}
