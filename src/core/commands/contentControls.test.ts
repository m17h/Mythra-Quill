import { describe, expect, it } from 'vitest'
import { undo } from 'prosemirror-history'
import { paragraphText, plainText } from '../model/document'
import { at, run, setup } from './testHelpers'
import { adjacentControl, createControl, fillControl, insertContentControl, listControls, normalizeControlValue, removeContentControl, resetControls, setControlProperties } from './contentControls'
import { listChanges } from './trackChanges'
import { setSettings } from './document'
import type { ControlAttrs } from '../model/controls'

const attrs = (...a: Parameters<typeof createControl>) => createControl(...a).attrs as ControlAttrs
describe('content controls', () => {
  it('inserts at the cursor, or around the selected text', () => {
    const s = run(at(setup('Hello world'), 8, 13), insertContentControl('text', { title: 'Who' }))
    expect(plainText(s.doc)).toBe('Hello world'); expect(listControls(s.doc)[0].attrs).toMatchObject({ value: 'world', title: 'Who' })
    expect(plainText(run(s, removeContentControl(listControls(s.doc)[0].pos)).doc)).toBe('Hello world')
    expect(removeContentControl(0)(s)).toBe(false)
  })
  it('checks values against the kind of control', () => {
    const colours = attrs('dropdown', { items: ['Red', 'Blue'] as never })
    expect(normalizeControlValue(colours, 'blue')).toEqual({ value: 'Blue' }); expect(() => normalizeControlValue(colours, 'Green')).toThrow(/Red, Blue/)
    expect(normalizeControlValue(attrs('combo'), 'Green')).toEqual({ value: 'Green' })
    expect(normalizeControlValue(attrs('checkbox'), 'yes')).toEqual({ checked: true }); expect(() => normalizeControlValue(attrs('checkbox'), 'maybe')).toThrow(/true or false/)
    expect(normalizeControlValue(attrs('date'), '24 December 2026')).toEqual({ value: '2026-12-24' }); expect(normalizeControlValue(attrs('date'), 'next week')).toEqual({ value: 'next week' })
    expect(normalizeControlValue(attrs('text'), 'a\r\nb')).toEqual({ value: 'a b' }); expect(normalizeControlValue(attrs('text', { multiLine: true }), 'a\r\nb')).toEqual({ value: 'a\nb' })
    expect(() => createControl('dropdown', { items: ['a', 'a'] as never })).toThrow(/already/); expect(() => createControl('date', { dateFormat: 'x' })).toThrow(/date format/)
  })
  it('fills as one undo step and shows the date in its format', () => {
    let s = run(at(setup('A'), 3), insertContentControl('date', { dateFormat: 'd MMM yyyy' }))
    const pos = listControls(s.doc)[0].pos
    s = run(s, fillControl(pos, '2026-12-24'))
    expect(paragraphText(s.doc.firstChild!.firstChild!)).toBe('A24 Dec 2026')
    expect(listControls(run(run(s, setControlProperties(pos, { title: 'Due' })), undo).doc)[0].text).toBe('24 Dec 2026')
    expect(listControls(run(s, resetControls).doc)[0].text).toBe('')
  })
  it('is recorded when changes are tracked', () => {
    let s = run(at(setup('A'), 3), insertContentControl('checkbox'))
    s = run(s, setSettings({ trackChanges: true })); s = run(s, fillControl(listControls(s.doc)[0].pos, true))
    expect(listChanges(s.doc).map(x => x.kind).sort()).toEqual(['deletion', 'insertion']); expect(listControls(s.doc)).toHaveLength(1)
  })
  it('moves between controls that can be filled', () => {
    let s = setup('A')
    for (const o of [{ title: '3' }, { title: '2', contentLocked: true }, { title: '1' }]) s = run(at(s, 2), insertContentControl('text', o))
    const names: string[] = []; let pos: number | null = null
    for (let i = 0; i < 3; i++) { const next: ReturnType<typeof adjacentControl> = adjacentControl(s.doc, pos); if (!next) break; names.push(next.attrs.title); pos = next.pos }
    expect(names).toEqual(['1', '3', '1']); expect(adjacentControl(s.doc, pos, true)!.attrs.title).toBe('3')
  })
})
