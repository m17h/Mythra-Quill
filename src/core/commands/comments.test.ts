import { expect, it } from 'vitest'
import { at, run, setup } from './testHelpers'
import { addComment, replyToComment, resolveComment, editComment, deleteComment, listComments } from './comments'
import { undo } from 'prosemirror-history'
it('anchors comments, threads replies, resolves and removes a complete thread undoably', () => {
  let s = run(at(setup(), 2, 7), addComment('Review', 'Ada'))
  const id = listComments(s.doc)[0].def.id
  s = run(s, replyToComment(id, 'Done', 'Lin')); s = run(s, resolveComment(id, true)); s = run(s, editComment(id, 'Updated'))
  expect(listComments(s.doc)[0]).toMatchObject({ from: 2, to: 7, quote: 'Hello', def: { text: 'Updated', resolved: true }, replies: [{ text: 'Done' }] })
  s = run(s, deleteComment(id)); expect(s.doc.attrs.comments).toEqual([]); expect(s.doc.nodeAt(2)!.marks).toEqual([])
  s = run(s, undo); expect(s.doc.textContent).toBe('Hello world')
})
