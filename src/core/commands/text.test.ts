import { expect, it } from 'vitest'
import { at, run, setup } from './testHelpers'
import { changeCase, deleteBlocks, moveBlock } from './text'
import { setFormat } from './format'
it('changes case across marks preserving formatting and handles length expansion', () => {
  let s = run(at(setup('aß hello'), 2, 4), setFormat('bold'))
  s = run(at(s, 2, 10), changeCase('upper')); expect(s.doc.textContent).toBe('ASS HELLO'); expect(s.doc.nodeAt(2)!.marks[0].type.name).toBe('bold')
})
it('moves and deletes blocks by stable id', () => {
  let s = setup('one\ntwo'), id = s.doc.firstChild!.firstChild!.attrs.id
  s = run(s, moveBlock(id, 'down')); expect(s.doc.textContent).toBe('twoone')
  s = run(s, deleteBlocks([id])); expect(s.doc.textContent).toBe('two')
})
