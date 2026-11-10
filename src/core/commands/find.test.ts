import { expect, it } from 'vitest'
import { at, run, setup } from './testHelpers'
import { setFormat } from './format'
import { findAll, replaceAll } from './find'
it('matches across formatting boundaries and implements case/word matching', () => {
  let s = run(at(setup('Hello hello hellos'), 3, 6), setFormat('bold'))
  expect(findAll(s.doc, 'hello')).toHaveLength(3); expect(findAll(s.doc, 'hello', { caseSensitive: true, wholeWord: true })).toHaveLength(1)
  s = run(s, replaceAll('hello', 'bye', { wholeWord: true })); expect(s.doc.textContent).toBe('bye bye hellos')
})
it('rejects unsafe regex and ignores deletion-marked text', () => {
  let s = setup('hello hello'); s = s.apply(s.tr.addMark(2, 7, s.schema.marks.deletion.create({ id: 'x' })))
  expect(findAll(s.doc, 'hello')).toHaveLength(1)
  expect(() => findAll(s.doc, '(a+)+$', { regex: true })).toThrow('Unsafe')
  expect(findAll(s.doc, 'h.llo', { regex: true })).toHaveLength(1)
  expect(findAll(setup('a+b').doc, 'a\\+b', { regex: true })).toHaveLength(1)
})
