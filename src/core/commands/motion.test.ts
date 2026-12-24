import { describe, expect, it } from 'vitest'
import { EditorState, TextSelection, type Command } from 'prosemirror-state'
import { createDocument, paragraphText } from '../model/document'
import { schema } from '../model/schema'
import { createEditorState } from '../model/state'
import { insertTable } from '.'
import { deleteWord, growSelection, moveParagraphs, paragraphMove, resetParagraph, unlinkFields, wordBoundary } from './motion'

const p = (text: string, attrs = {}) => schema.nodes.paragraph.create(attrs, text ? schema.text(text) : undefined)
const make = (...t: string[]): EditorState => createEditorState(createDocument(t.map(x => p(x))))
const at = (s: EditorState, from: number, to = from) => s.apply(s.tr.setSelection(TextSelection.create(s.doc, from, to)))
const run = (s: EditorState, c: Command): EditorState => { let out = s; expect(c(s, tr => { out = s.apply(tr) })).toBe(true); out.doc.check(); return out }
const texts = (s: EditorState): string[] => { const out: string[] = []; s.doc.descendants(n => { if (n.type.name !== 'paragraph') return true; out.push(paragraphText(n)); return false }); return out }

describe('word and paragraph movement', () => {
  it('counts words as Word does: the space after a word belongs to it, punctuation stands alone', () => {
    const t = 'One two, three'
    expect([0, 4, 7, 9].map(i => wordBoundary(t, i, 1))).toEqual([4, 7, 9, 14])
    expect([14, 9, 7, 4].map(i => wordBoundary(t, i, -1))).toEqual([9, 7, 4, 0])
  })
  it('Ctrl+Backspace and Ctrl+Delete take one word and leave paragraph edges to the plain key', () => {
    let s = at(make('One two three'), 10)
    s = run(s, deleteWord(-1)); expect(texts(s)).toEqual(['One three'])
    s = run(s, deleteWord(1)); expect(texts(s)).toEqual(['One '])
    expect(deleteWord(1)(at(s, 6))).toBe(false)
    expect(deleteWord(-1)(at(s, 2))).toBe(false)
  })
  it('Ctrl+Up goes to the start of the paragraph, then to the one before', () => {
    const s = make('abc', 'def')
    expect(paragraphMove(s, -1, 9)).toBe(7)
    expect(paragraphMove(s, -1, 7)).toBe(2)
    expect(paragraphMove(s, 1, 3)).toBe(7)
    expect(paragraphMove(s, 1, 8)).toBe(10)
  })
  it('moves paragraphs and keeps the selection on them', () => {
    let s = at(make('a', 'b', 'c'), 2)
    s = run(s, moveParagraphs(1)); s = run(s, moveParagraphs(1))
    expect(texts(s)).toEqual(['b', 'c', 'a'])
    expect(s.selection.$from.parent.textContent).toBe('a')
    expect(moveParagraphs(1)(s)).toBe(false)
    expect(texts(run(s, moveParagraphs(-1)))).toEqual(['b', 'a', 'c'])
  })
  it('moves table rows inside a table', () => {
    let s = run(at(make(''), 2), insertTable(3, 2))
    let n = 0
    const tr = s.tr, cells: number[] = []
    s.doc.descendants((node, pos) => { if (node.type.name === 'table_cell' || node.type.name === 'table_header') cells.push(pos + 2) })
    for (const pos of [...cells].reverse()) tr.insertText(String(cells.length - n++), pos)
    s = s.apply(tr)
    const first = s.doc.textContent
    expect(first).toBe('123456')
    let pos = 0
    s.doc.descendants((node, x) => { if (node.isText && node.text === '1') pos = x })
    s = run(at(s, pos), moveParagraphs(1))
    expect(s.doc.textContent).toBe('341256')
  })
  it('Ctrl+Q drops direct paragraph formatting and keeps the style', () => {
    let s = at(createEditorState(createDocument([p('x', { styleId: 'Heading1', align: 'center', indentLeft: 36 })])), 2)
    s = run(s, resetParagraph)
    expect(s.doc.firstChild!.firstChild!.attrs).toMatchObject({ styleId: 'Heading1', align: null, indentLeft: null })
  })
  it('unlinks a field to plain text with its formatting', () => {
    const field = schema.nodes.field.create({ type: 'AUTHOR', instruction: 'AUTHOR', result: 'Ann' }, null, [schema.marks.bold.create()])
    let s = createEditorState(createDocument([schema.nodes.paragraph.create(null, [schema.text('by '), field])]))
    s = run(at(s, 2, 6), unlinkFields(() => ({})))
    expect(s.doc.textContent).toBe('by Ann')
    expect(s.doc.firstChild!.firstChild!.lastChild!.marks.some(m => m.type.name === 'bold')).toBe(true)
  })
  it('F8 grows from word to sentence to paragraph to everything', () => {
    let s = at(make('One two. Three four.', 'Next'), 4)
    const seen: string[] = []
    for (let i = 0; i < 4; i++) { const g = growSelection(s); if (!g) break; seen.push(s.doc.textBetween(g.from, g.to, '|')); s = at(s, g.from, g.to) }
    expect(seen[0].trim()).toBe('One')
    expect(seen[1].trim()).toBe('One two.')
    expect(seen[2]).toBe('One two. Three four.')
    expect(seen[3]).toBe('One two. Three four.|Next')
  })
})
