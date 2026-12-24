import { describe, expect, it } from 'vitest'
import { EditorState, TextSelection, type Command } from 'prosemirror-state'
import { undo } from 'prosemirror-history'
import { createDocument, docAttrs, paragraphText } from '../model/document'
import { schema } from '../model/schema'
import { createEditorState } from '../model/state'
import { deleteOutlineSection, headingPos, moveOutlineSection, moveOutlineSectionBy, outlineOf, outlineSection, outlineSelection, promoteSelection, setOutlineLevel, shiftOutlineLevel } from './outline'

const p = (text: string, level = 0, attrs = {}) => schema.nodes.paragraph.create({ ...(level ? { styleId: `Heading${level}` } : {}), ...attrs }, text ? schema.text(text) : undefined)
const start = (): EditorState => createEditorState(createDocument([p('intro'), p('A', 1), p('a text'), p('A1', 2), p('a1 text'), p('B', 1), p('b text'), p('C', 1)]))
const run = (s: EditorState, c: Command): EditorState => { let out = s; expect(c(s, tr => { out = s.apply(tr) })).toBe(true); out.doc.check(); return out }
const texts = (s: EditorState): string[] => { const out: string[] = []; s.doc.descendants(n => { if (n.type.name !== 'paragraph') return true; out.push(paragraphText(n)); return false }); return out }
const find = (s: EditorState, text: string): number => outlineOf(s.doc).find(e => e.text === text)!.pos

describe('outline sections', () => {
  it('a section is the heading with everything under it, subheadings included', () => {
    const s = start(), sec = outlineSection(s.doc, find(s, 'A'))!
    expect(s.doc.textBetween(sec.from, sec.to, '|')).toBe('A|a text|A1|a1 text')
    expect(outlineSection(s.doc, 1)).toBeNull()
  })
  it('moves a section before another heading or to the end, in one undo step, keeping ids', () => {
    let s = start()
    const ids = outlineOf(s.doc).map(e => e.id).sort()
    s = run(s, moveOutlineSection(find(s, 'B'), find(s, 'A')))
    expect(texts(s)).toEqual(['intro', 'B', 'b text', 'A', 'a text', 'A1', 'a1 text', 'C'])
    expect(outlineOf(s.doc).map(e => e.id).sort()).toEqual(ids)
    s = run(s, undo)
    expect(texts(s)).toEqual(texts(start()))
    s = run(s, moveOutlineSection(find(s, 'A'), null))
    expect(texts(s)).toEqual(['intro', 'B', 'b text', 'C', 'A', 'a text', 'A1', 'a1 text'])
  })
  it('refuses to move a section into itself or where it already is', () => {
    const s = start()
    expect(moveOutlineSection(find(s, 'A'), find(s, 'A1'))(s)).toBe(false)
    expect(moveOutlineSection(find(s, 'A'), find(s, 'B'))(s)).toBe(false)
  })
  it('moves up and down past its siblings', () => {
    let s = start()
    s = run(s, moveOutlineSectionBy(find(s, 'A'), 1))
    expect(texts(s)).toEqual(['intro', 'B', 'b text', 'A', 'a text', 'A1', 'a1 text', 'C'])
    s = run(s, moveOutlineSectionBy(find(s, 'A'), -1))
    expect(texts(s)).toEqual(texts(start()))
    expect(moveOutlineSectionBy(find(s, 'C'), 1)(s)).toBe(false)
  })
  it('moves between page layout sections without changing their page setup', () => {
    const base = start(), section = schema.nodes.section
    const first = base.doc.firstChild!, wide = section.create({ ...first.attrs, id: 'wide', pageWidth: 900 }, [p('D', 1), p('d text')])
    let s = createEditorState(base.doc.type.create(base.doc.attrs, [first, wide]))
    s = run(s, moveOutlineSection(find(s, 'B'), find(s, 'D')))
    expect(s.doc.childCount).toBe(2)
    expect(s.doc.child(1).attrs.pageWidth).toBe(900)
    expect(s.doc.child(1).textBetween(0, s.doc.child(1).content.size, '|')).toBe('B|b text|D|d text')
    // C runs up to the break only, so it can move too; A..end-of-document sections spanning a break cannot.
    s = run(s, moveOutlineSection(find(s, 'D'), find(s, 'A')))
    expect(s.doc.childCount).toBe(2)
  })
  it('promotes and demotes with its subheadings and stops at the ends', () => {
    let s = start()
    s = run(s, shiftOutlineLevel(find(s, 'A'), 1))
    expect(outlineOf(s.doc).map(e => e.level)).toEqual([2, 3, 1, 1])
    s = run(s, shiftOutlineLevel(find(s, 'A'), -1, false))
    expect(outlineOf(s.doc).map(e => e.level)).toEqual([1, 3, 1, 1])
    expect(shiftOutlineLevel(find(s, 'A'), -1)(s)).toBe(false)
  })
  it('turns body text into a heading and back', () => {
    let s = start()
    s = s.apply(s.tr.setSelection(TextSelection.create(s.doc, 3)))
    s = run(s, promoteSelection(-1))
    expect(outlineOf(s.doc)[0]).toMatchObject({ text: 'intro', level: 1 })
    s = run(s, setOutlineLevel(0))
    expect(outlineOf(s.doc)[0].text).toBe('A')
  })
  it('deletes a heading with its content and leaves a valid document', () => {
    let s = start()
    s = run(s, deleteOutlineSection(find(s, 'A')))
    expect(texts(s)).toEqual(['intro', 'B', 'b text', 'C'])
    let only = createEditorState(createDocument([p('X', 1)]))
    only = run(only, deleteOutlineSection(1))
    expect(texts(only)).toEqual([''])
    expect(docAttrs(only.doc).styles.styles.length).toBeGreaterThan(5)
  })
  it('selects a section and finds headings by id', () => {
    const s = start(), sel = outlineSelection(s.doc, find(s, 'B'))!
    expect(s.doc.textBetween(sel.from, sel.to, '|')).toBe('B|b text')
    expect(headingPos(s.doc, outlineOf(s.doc)[1].id!)).toBe(find(s, 'A1'))
    expect(() => headingPos(s.doc, s.doc.firstChild!.firstChild!.attrs.id)).toThrow('not a heading')
  })
  it('stays quick on a long document', () => {
    const blocks = Array.from({ length: 6000 }, (_, i) => p(`Text ${i}`, i % 10 ? 0 : 1 + (i / 10) % 3))
    const s = createEditorState(createDocument(blocks)), t = performance.now()
    run(s, moveOutlineSection(outlineOf(s.doc)[0].pos, null))
    expect(performance.now() - t).toBeLessThan(1500)
  })
})
