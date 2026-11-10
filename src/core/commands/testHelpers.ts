import { expect } from 'vitest'
import { TextSelection, type EditorState, type Command } from 'prosemirror-state'
import { createEditorState } from '../model/state'
import { documentFromText } from '../model/document'
export const setup = (text = 'Hello world'): EditorState => createEditorState(documentFromText(text))
export const at = (s: EditorState, from: number, to = from): EditorState => s.apply(s.tr.setSelection(TextSelection.create(s.doc, from, to)))
export function run(s: EditorState, cmd: Command): EditorState {
  let next = s; expect(cmd(s, tr => { next = s.apply(tr) })).toBe(true); next.doc.check(); return next
}
