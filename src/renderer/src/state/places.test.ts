// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { documentFromText, documentOutline, createDocument } from '@core/model/document'
import { schema } from '@core/model/schema'
import { findPlace, placeOf } from './lastPlace'
import { DEFAULT_PREFS, loadPrefs } from './prefs'
import { arrangeFiles } from '@renderer/start/RecentFiles'
import { friendlyDate } from '@renderer/start/dates'
import { foldsForLevel, hiddenRanges } from '@renderer/editor/outlineView'
import { rowsInView } from '@renderer/panes/VirtualList'
import { dropTarget } from '@renderer/panes/NavHeadings'

describe('pick up where you left off', () => {
  const doc = documentFromText('one\ntwo\nthree')
  it('finds the place again', () => {
    const place = placeOf(doc, 9, 1.5)!
    expect(place).toMatchObject({ paragraph: 1, offset: 2, text: 'two', zoom: 1.5 })
    expect(findPlace(doc, place)).toBe(9)
  })
  it('follows the paragraph when text was added above elsewhere, and gives up when it is gone', () => {
    const place = placeOf(doc, 9, 1)!
    const later = documentFromText('zero\none\ntwo\nthree')
    expect(later.resolve(findPlace(later, place)!).parent.textContent).toBe('two')
    expect(findPlace(documentFromText('other'), place)).toBeNull()
  })
})
describe('start screen lists', () => {
  const files = ['C:\\a\\Letter.docx', 'C:\\b\\Budget.docx', '/u/Notes.md'].map(path => ({ path, modified: 1 }))
  it('puts pinned files first and filters by name', () => {
    const r = arrangeFiles(files, ['C:\\b\\Budget.docx', 'gone.docx'])
    expect(r.pinned.map(f => f.modified)).toEqual([1, null])
    expect(r.recent.map(f => f.path)).toEqual([files[0].path, files[2].path])
    expect(arrangeFiles(files, [], 'budg').recent).toHaveLength(1)
  })
  it('writes dates people read', () => {
    const now = new Date(2026, 5, 10, 12).getTime(), day = 86400000
    expect(friendlyDate(now - 3600000, now)).toMatch(/^Today/)
    expect(friendlyDate(now - day, now)).toMatch(/^Yesterday/)
    expect(friendlyDate(now - 400 * day, now)).toMatch(/2025/)
  })
  it('reads preferences defensively', () => {
    expect(loadPrefs({ getItem: () => 'nope' })).toEqual(DEFAULT_PREFS)
    expect(loadPrefs({ getItem: () => '{"readColor":"pink","darkPage":true,"pinned":[1,"a"]}' })).toMatchObject({ readColor: 'white', darkPage: true, pinned: ['a'] })
  })
})
describe('outline folding and dragging', () => {
  const p = (t: string, l = 0) => schema.nodes.paragraph.create(l ? { styleId: `Heading${l}` } : null, schema.text(t))
  const doc = createDocument([p('A', 1), p('a'), p('A1', 2), p('b'), p('B', 1), p('c')]), outline = documentOutline(doc)
  const size = (pos: number) => doc.nodeAt(pos)!.nodeSize, hidden = (folds: Map<number, 'all' | 'text'>) => hiddenRanges(outline, folds, size, doc.content.size).map(r => doc.textBetween(r.from, r.to, '|'))
  it('hides what a collapsed heading holds', () => {
    expect(hidden(new Map([[outline[0].pos, 'all']]))).toEqual(['a|A1|b'])
    expect(hidden(foldsForLevel(outline, 1))).toEqual(['a|A1|b', 'c'])
    expect(hidden(foldsForLevel(outline, 2))).toEqual(['a', 'b', 'c'])
    expect(hidden(foldsForLevel(outline, 0))).toEqual([])
  })
  it('knows where a dragged heading lands', () => {
    const rows = outline.map((entry, index) => ({ entry, index }))
    expect(dropTarget(rows, 2, 0, outline)).toBe(outline[0].pos)
    expect(dropTarget(rows, 0, 3, outline)).toBeNull()
    expect(dropTarget(rows, 0, 1, outline)).toBeUndefined()
  })
  it('only builds the rows in view', () => {
    expect(rowsInView(2700, 270, 27, 5000)).toEqual({ first: 92, last: 118 })
    expect(rowsInView(0, 270, 27, 3)).toEqual({ first: 0, last: 3 })
  })
})
