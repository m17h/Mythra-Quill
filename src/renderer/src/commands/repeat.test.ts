// @vitest-environment jsdom
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { TextSelection } from 'prosemirror-state'
import { createDocument } from '@core/model/document'
import { schema } from '@core/model/schema'
import { useDoc } from '@renderer/state/doc'
import { registerAllCommands } from './actions'
import { run } from './registry'
import { canRepeatLast, endTyping, installRepeat, lastAction, repeatLast, resetRepeat, typed } from './repeat'

let off: () => void
beforeAll(() => { registerAllCommands(); off = installRepeat() })
afterAll(() => off())
const p = (t: string) => schema.nodes.paragraph.create(null, schema.text(t))
const state = () => useDoc.getState().state
const select = (from: number, to = from) => useDoc.getState().dispatch(state().tr.setSelection(TextSelection.create(state().doc, from, to)))
const bold = (pos: number) => state().doc.nodeAt(pos)!.marks.some(m => m.type.name === 'bold')
beforeEach(() => { useDoc.getState().setDocument(createDocument([p('one'), p('two'), p('three')])); resetRepeat() })

describe('repeat last action', () => {
  it('starts with nothing to repeat', () => { expect(canRepeatLast()).toBe(false); expect(repeatLast()).toBe(false) })
  it('repeats the result of a toggle instead of switching it back', () => {
    select(2, 5); run('format.bold')
    select(7, 10); repeatLast()
    expect(bold(2)).toBe(true); expect(bold(7)).toBe(true)
    repeatLast()
    expect(bold(7)).toBe(true)
  })
  it('repeats a style', () => {
    select(3); run('format.style', 'Heading2')
    select(8); run('edit.repeat')
    expect(state().doc.firstChild!.child(1).attrs.styleId).toBe('Heading2')
  })
  it('repeats typing as one piece and starts a new one after the caret moves', () => {
    for (const c of 'Hi') typed(c)
    select(5); repeatLast()
    expect(state().doc.firstChild!.firstChild!.textContent).toBe('oneHi')
    endTyping(); typed('x')
    expect(lastAction()).toEqual({ kind: 'typing', text: 'x' })
  })
  it('undo and looking around are not actions', () => {
    select(2, 5); run('format.italic'); run('edit.undo'); run('view.rulers')
    expect(lastAction()).toMatchObject({ kind: 'command', id: 'format.italic' })
  })
})
