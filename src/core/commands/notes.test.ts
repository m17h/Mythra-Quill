import { expect, it } from 'vitest'
import { at, run, setup } from './testHelpers'
import { insertNote, listNotes, setNoteContent, convertNotes } from './notes'
it('inserts, edits and converts notes with separate sequence numbers', () => {
  let s = run(at(setup(), 3), insertNote('footnote', 'Body'))
  let note = listNotes(s.doc)[0]; expect(note).toMatchObject({ kind: 'footnote', number: 1, text: 'Body' })
  s = run(s, setNoteContent(note.pos, [{ type: 'paragraph', content: [{ type: 'text', text: 'Changed' }] }]))
  s = run(s, convertNotes('footnote', 'endnote')); note = listNotes(s.doc)[0]
  expect(note).toMatchObject({ kind: 'endnote', number: 1, text: 'Changed' })
})
