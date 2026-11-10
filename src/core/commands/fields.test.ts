import { expect, it } from 'vitest'
import { at, run, setup } from './testHelpers'
import { formatDate, insertField, updateFields } from './fields'
it('formats Word date tokens and quoted literals in stable English', () => {
  const d = new Date(2026, 10, 10, 14, 5)
  expect(formatDate(d, 'MMMM d, yyyy')).toBe('November 10, 2026')
  expect(formatDate(d, 'M/d/yyyy')).toBe('11/10/2026'); expect(formatDate(d, 'dddd')).toBe('Tuesday')
  expect(formatDate(d, 'h:mm am/pm')).toBe('2:05 pm'); expect(formatDate(d, 'HH:mm "hours"')).toBe('14:05 hours')
})
it('updates fields without adding a history step', () => {
  let s = run(at(setup(), 2), insertField('PAGE')); s = run(s, updateFields({ page: 7 }))
  expect(s.doc.nodeAt(2)!.attrs.result).toBe('7')
})
