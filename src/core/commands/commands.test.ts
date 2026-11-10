import { describe, expect, it } from 'vitest'
import { EditorState, TextSelection, type Command } from 'prosemirror-state'
import { undo } from 'prosemirror-history'
import { computeListLabels, createDocument, createEditorState, documentOutline, documentStats, plainText, resolveParagraphStyle, schema, defaultStyleSheet, type PMNode as _N } from '../model'
import { applyStyle, formattingAt, insertPageBreak, insertSectionBreak, insertTable, insertText, setFormat, splitParagraph, toggleFormat, toggleList, changeListLevel, indent, clearFormatting, restartNumbering, insertLink } from '.'

function run(state: EditorState, cmd: Command): EditorState {
  let next = state
  expect(cmd(state, tr => { next = state.apply(tr) })).toBe(true)
  return next
}
function docWith(...texts: string[]): EditorState {
  const doc = createDocument(texts.map(t => schema.nodes.paragraph.create(null, t ? schema.text(t) : undefined)))
  return createEditorState(doc)
}
const at = (s: EditorState, from: number, to = from) => s.apply(s.tr.setSelection(TextSelection.create(s.doc, from, to)))
const paras = (s: EditorState) => { const out: _N[] = []; s.doc.descendants(n => { if (n.type.name === 'paragraph') { out.push(n); return false } return true }); return out }

describe('model', () => {
  it('creates a valid default document with block ids', () => {
    const s = createEditorState()
    s.doc.check()
    expect(s.doc.firstChild!.type.name).toBe('section')
    expect(paras(s)[0].attrs.id).toMatch(/^p-/)
  })
  it('resolves heading styles through basedOn', () => {
    const r = resolveParagraphStyle(defaultStyleSheet(), 'Heading1')
    expect(r.run.fontSize).toBe(20)
    expect(r.para.outlineLevel).toBe(0)
    expect(r.para.spaceAfter).toBe(4)
    expect(resolveParagraphStyle(defaultStyleSheet(), 'Normal').run.fontSize).toBe(12)
  })
  it('round-trips JSON', () => {
    const s = docWith('Hello', 'World')
    expect(schema.nodeFromJSON(s.doc.toJSON()).eq(s.doc)).toBe(true)
  })
  it('computes stats and outline', () => {
    let s = docWith('Title here', 'Some body text with words')
    s = run(at(s, 3), applyStyle('Heading1'))
    expect(documentOutline(s.doc)).toMatchObject([{ level: 1, text: 'Title here' }])
    expect(documentStats(s.doc).words).toBe(7)
    expect(plainText(s.doc)).toBe('Title here\nSome body text with words')
  })
})

describe('formatting commands', () => {
  it('toggles bold over a range and reports it', () => {
    let s = at(docWith('Hello world'), 2, 7)
    s = run(s, toggleFormat('bold'))
    expect(formattingAt(s).bold).toBe(true)
    s = run(s, toggleFormat('bold'))
    expect(formattingAt(s).bold).toBeFalsy()
  })
  it('sets font size replacing previous size', () => {
    let s = at(docWith('Hello'), 2, 7)
    s = run(s, setFormat('font_size', { size: 18 }))
    s = run(s, setFormat('font_size', { size: 9 }))
    const marks = s.doc.nodeAt(2)!.marks
    expect(marks.filter(m => m.type.name === 'font_size').map(m => m.attrs.size)).toEqual([9])
  })
  it('clears formatting', () => {
    let s = at(docWith('Hello'), 2, 7)
    s = run(s, toggleFormat('italic'))
    s = run(s, clearFormatting())
    expect(s.doc.nodeAt(2)!.marks).toHaveLength(0)
  })
  it('indents paragraphs in 36pt steps', () => {
    let s = at(docWith('a'), 2)
    s = run(s, indent(1)); s = run(s, indent(1))
    expect(paras(s)[0].attrs.indentLeft).toBe(72)
    s = run(s, indent(-1))
    expect(paras(s)[0].attrs.indentLeft).toBe(36)
  })
})

describe('lists', () => {
  it('toggles numbering and computes labels by level', () => {
    let s = at(docWith('one', 'two', 'three'), 2, 16)
    s = run(s, toggleList('ordered'))
    expect(paras(s).map(p => p.attrs.numId)).toEqual(['decimal', 'decimal', 'decimal'])
    // indent "two" to level 1
    s = run(at(s, 8), changeListLevel(1))
    expect([...computeListLabels(s.doc).values()].map(l => l.label)).toEqual(['1.', 'a.', '2.'])
    s = run(at(s, 2, 16), toggleList('ordered'))
    expect(paras(s).every(p => !p.attrs.numId)).toBe(true)
  })
  it('Enter on an empty list item leaves the list; restart numbering works', () => {
    let s = at(docWith('one', ''), 2)
    s = run(at(s, 2, 8), toggleList('bullet'))
    s = run(at(s, 7), splitParagraph)
    expect(paras(s)[1].attrs.numId).toBeNull()
    let n = at(docWith('a', 'b', 'c'), 2, 11)
    n = run(n, toggleList('ordered'))
    n = run(at(n, 5), restartNumbering(1))
    expect([...computeListLabels(n.doc).values()].map(l => l.label)).toEqual(['1.', '1.', '2.'])
  })
})

describe('structure', () => {
  it('Enter after a heading uses the next style', () => {
    let s = run(at(docWith('Heading'), 3), applyStyle('Heading1'))
    s = run(at(s, 9), splitParagraph)
    expect(paras(s).map(p => p.attrs.styleId)).toEqual(['Heading1', 'Normal'])
    expect(new Set(paras(s).map(p => p.attrs.id)).size).toBe(2)
  })
  it('inserts text with newlines and tabs', () => {
    const s = run(at(docWith(''), 2), insertText('a\tb\nc'))
    expect(plainText(s.doc)).toBe('a\tb\nc')
  })
  it('inserts a table and page break', () => {
    let s = run(at(docWith('before'), 4), insertTable(2, 3))
    s.doc.check()
    let table: _N | null = null
    s.doc.descendants(n => { if (n.type.name === 'table') table = n; return !table })
    expect(table!.childCount).toBe(2)
    expect(table!.firstChild!.childCount).toBe(3)
    s = run(at(s, 2), insertPageBreak())
    s.doc.check()
  })
  it('inserts a section break and undoes it', () => {
    let s = at(docWith('first second'), 7)
    s = run(s, insertSectionBreak('nextPage'))
    expect(s.doc.childCount).toBe(2)
    expect(s.doc.child(1).attrs.breakType).toBe('nextPage')
    expect(s.doc.child(0).attrs.id).not.toBe(s.doc.child(1).attrs.id)
    s = run(s, undo)
    expect(s.doc.childCount).toBe(1)
  })
  it('inserts links', () => {
    const s = run(at(docWith(''), 2), insertLink('https://example.com', 'site'))
    expect(s.doc.nodeAt(2)!.marks[0].attrs.href).toBe('https://example.com')
    expect(() => insertLink('javascript:alert(1)')(s)).toThrow()
  })
})
