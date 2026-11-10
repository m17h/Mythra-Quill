import { expect, it } from 'vitest'
import { at, run, setup } from './testHelpers'
import { createStyle, updateStyle, deleteStyle, updateStyleFromSelection } from './styles'
import { applyStyle, setFormat } from './format'
it('creates, updates, detects cycles and reassigns deleted styles', () => {
  let s = run(setup(), createStyle({ id: 'Custom', name: 'Custom', type: 'paragraph', basedOn: 'Normal' }))
  s = run(s, updateStyle('Custom', { para: { align: 'right' } })); s = run(s, applyStyle('Custom'))
  expect(() => updateStyle('Normal', { basedOn: 'Custom' })(s)).toThrow('cycle')
  s = run(s, deleteStyle('Custom')); expect(s.doc.firstChild!.firstChild!.attrs.styleId).toBe('Normal')
})
it('captures selection direct formatting into a style and clears paragraph runs', () => {
  let s = run(at(setup(), 2, 7), setFormat('bold')); s = run(s, updateStyleFromSelection('Normal'))
  expect(s.doc.attrs.styles.styles.find((d: { id: string }) => d.id === 'Normal').run.bold).toBe(true)
  expect(s.doc.nodeAt(2)!.marks).toEqual([])
})
