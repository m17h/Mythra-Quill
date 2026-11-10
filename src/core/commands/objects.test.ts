import { expect, it } from 'vitest'
import { run, setup } from './testHelpers'
import { insertBookmark, insertCaption, insertChart, insertEquation, insertShape } from './objects'
it('creates native objects and enforces unique bookmark names', () => {
  let s = run(setup(), insertBookmark('target')); expect(() => insertBookmark('TARGET')(s)).toThrow('already exists')
  s = run(s, insertShape('ellipse', { fill: '#abcdef' })); s = run(s, insertChart({ title: 'Revenue', series: [{ name: 'A', values: [1, 2] }] })); s = run(s, insertEquation('x^2', false)); s = run(s, insertCaption('Figure', 'Demo', 'below'))
  expect(s.doc.textContent).toContain('Figure : Demo')
  let seq = ''; s.doc.descendants(n => { if (n.type.name === 'field') seq = n.attrs.instruction }); expect(seq).toBe('SEQ Figure')
})
