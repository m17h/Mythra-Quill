import { describe, expect, it } from 'vitest'
import { undo, redo, undoDepth, closeHistory } from 'prosemirror-history'
import { at, run, setup } from './testHelpers'
import { schema } from '../model/schema'
import { createEditorState } from '../model/state'
import { documentFromText, plainText } from '../model/document'
import { acceptAllChanges, rejectAllChanges, listChanges, toggleTrackChanges, acceptChange, rejectChange, acceptChangesByAuthor, acceptChangesInSelection, rejectChangesInSelection, changeNear } from './trackChanges'
import { setFormat, removeFormat, toggleFormat, clearFormatting, setParagraphAttrs, applyStyle, toggleList } from './format'
import { insertText, splitParagraph, insertTable, createTable, insertSectionBreak } from './insert'
import { formattingAt } from './query'
import { addRowAfter, deleteRow } from './tables'
import { deleteBlocks } from './text'
const first = (s: ReturnType<typeof setup>) => s.doc.firstChild!.firstChild!
describe('format revisions', () => {
  it('accepts/rejects only intersecting formatting runs in selection', () => {
    let s = run(at(setup('abcdef'), 2, 8), toggleTrackChanges); s = run(s, setFormat('bold'))
    s = run(at(s, 4, 6), acceptChangesInSelection)
    expect(listChanges(s.doc).map(c => c.text)).toEqual(['ab', 'ef'])
    s = run(s, rejectAllChanges)
    expect(s.doc.nodeAt(2)!.marks.some(m => m.type.name === 'bold')).toBe(false)
    expect(s.doc.nodeAt(4)!.marks.some(m => m.type.name === 'bold')).toBe(true)
  })
  it('keeps original before across repeated mark changes and restores annotations independently', () => {
    let s = run(at(setup('abcdef'), 2, 8), setFormat('italic'))
    s = s.apply(s.tr.addMark(2, 8, schema.marks.comment.create({ id: 'comment' })))
    s = run(s, toggleTrackChanges)
    s = run(s, setFormat('bold')); s = run(s, setFormat('font_family', { name: 'Arial' })); s = run(s, removeFormat('italic'))
    expect(listChanges(s.doc).filter(c => c.kind === 'format')).toHaveLength(1)
    expect(s.doc.nodeAt(2)!.marks.find(m => m.type.name === 'format_change')!.attrs.before).toEqual([{ type: 'italic' }])
    expect(listChanges(s.doc)[0].description).toContain('Font: Arial')
    s = run(s, rejectAllChanges)
    expect(s.doc.nodeAt(2)!.marks.map(m => m.type.name)).toEqual(['comment', 'italic'])
    expect(listChanges(s.doc)).toEqual([])
  })
  it.each(['bold', 'italic', 'underline', 'strike', 'font_family', 'font_size', 'text_color', 'highlight', 'caps', 'small_caps', 'hidden', 'char_style', 'run_off'])('round trips %s formatting', name => {
    const attrs = ({ font_family: { name: 'Arial' }, font_size: { size: 18 }, text_color: { color: '#ff0000' }, highlight: { color: '#ffff00' }, char_style: { styleId: 'Strong' }, run_off: { props: ['bold'] } } as Record<string, Record<string, unknown>>)[name]
    const base = at(setup('abc'), 2, 5)
    let s = run(base, toggleTrackChanges); s = run(s, setFormat(name, attrs))
    expect(listChanges(s.doc).some(c => c.kind === 'format')).toBe(true)
    const accepted = run(s, acceptAllChanges); expect(accepted.doc.nodeAt(2)!.marks.some(m => m.type.name === name)).toBe(true); expect(listChanges(accepted.doc)).toEqual([])
    s = run(s, rejectAllChanges); expect(first(s).content.eq(first(base).content)).toBe(true)
  })
  it('tracks paragraph properties/styles/lists with the original attrs, even after subsequent edits', () => {
    const base = setup('abc')
    let s = run(base, toggleTrackChanges)
    s = run(s, setParagraphAttrs({ align: 'right', shading: '#aabbcc', suppressLineNumbers: true })); s = run(s, applyStyle('Heading1')); s = run(s, toggleList('ordered'))
    expect(first(s).attrs.propRevision?.before.styleId).toBe('Normal')
    expect(listChanges(s.doc).filter(c => c.kind === 'paragraph_format')).toHaveLength(1)
    s = run(s, rejectAllChanges); expect(first(s).attrs).toEqual(first(base).attrs)
  })
  it('clears formatting as a rejectable revision and supports undo/redo', () => {
    let s = run(at(setup('abc'), 2, 5), setFormat('bold')); s = run(s, toggleTrackChanges)
    s = s.apply(closeHistory(s.tr)); s = run(s, clearFormatting(false))
    expect(listChanges(s.doc)[0].kind).toBe('format')
    const changed = s.doc; s = run(s, undo); expect(listChanges(s.doc)).toEqual([]); s = run(s, redo); expect(s.doc.eq(changed)).toBe(true)
    s = run(s, rejectAllChanges); expect(formattingAt(s).bold).toBe(true)
  })
  it('toggles inherited bold using run_off, and toggles back without the off entry', () => {
    let s = run(at(setup('abc'), 2, 5), applyStyle('Strong'))
    expect(formattingAt(s).bold).toBe(true)
    s = run(s, toggleFormat('bold')); expect(formattingAt(s).bold).toBe(false)
    expect(s.doc.nodeAt(2)!.marks.find(m => m.type.name === 'run_off')?.attrs.props).toEqual(['bold'])
    s = run(s, toggleFormat('bold')); expect(formattingAt(s).bold).toBe(true)
    expect(s.doc.nodeAt(2)!.marks.some(m => m.type.name === 'run_off')).toBe(false)
    s = run(s, clearFormatting(false)); expect(s.doc.nodeAt(2)!.marks).toEqual([])
  })
})
describe('structural revisions', () => {
  it('resolves a selected inserted paragraph without touching another revision', () => {
    let s = run(at(setup('a\nb'), 2), toggleTrackChanges); s = run(s, splitParagraph)
    const inserted = listChanges(s.doc).find(c => c.kind === 'paragraph_insert')!
    s = run(at(s, inserted.from + 1), rejectChangesInSelection)
    expect(plainText(s.doc)).toBe('a\nb'); expect(listChanges(s.doc)).toEqual([])
  })
  it('rejects a tracked continuous-section split without discarding surviving text', () => {
    let s = run(at(setup('abcdef'), 5), toggleTrackChanges); s = run(s, insertSectionBreak('continuous'))
    expect(s.doc.childCount).toBe(2)
    s = run(s, rejectAllChanges); expect(plainText(s.doc)).toBe('abcdef'); expect(s.doc.childCount).toBe(1)
  })
  it('rejects multiline pastes at paragraph start, middle and end without losing original text', () => {
    for (const pos of [2, 4, 8]) {
      let s = run(at(setup('abcdef'), pos), toggleTrackChanges); s = run(s, insertText('X\nY'))
      s = run(s, rejectAllChanges); expect(plainText(s.doc)).toBe('abcdef')
    }
  })
  it('accepts a three-paragraph deletion as one joined paragraph', () => {
    let s = run(at(setup('hello\nmiddle\nworld'), 4, 20), toggleTrackChanges); s = run(s, insertText('X'))
    expect(plainText(run(s, acceptAllChanges).doc)).toBe('heXld')
    expect(plainText(run(s, rejectAllChanges).doc)).toBe('hello\nmiddle\nworld')
  })
  it('tracks Enter and rejects by joining back, including start/end of paragraphs', () => {
    for (const pos of [2, 4, 8]) {
      let s = run(at(setup('abcdef'), pos), toggleTrackChanges); s = run(s, splitParagraph)
      expect(listChanges(s.doc).some(c => c.kind === 'paragraph_insert')).toBe(true)
      const accepted = run(s, acceptAllChanges); expect(accepted.doc.firstChild!.childCount).toBe(2)
      s = run(s, rejectAllChanges); expect(plainText(s.doc)).toBe('abcdef'); expect(s.doc.firstChild!.childCount).toBe(1)
    }
  })
  it('retains deleted paragraph boundaries, accepts by joining and rejects with original text', () => {
    let s = run(at(setup('hello\nworld'), 4, 12), toggleTrackChanges); s = run(s, insertText('X'))
    expect(listChanges(s.doc).some(c => c.kind === 'paragraph_delete')).toBe(true)
    expect(s.doc.firstChild!.childCount).toBe(2)
    expect(plainText(run(s, acceptAllChanges).doc)).toBe('heXld')
    expect(plainText(run(s, rejectAllChanges).doc)).toBe('hello\nworld')
  })
  it('tracks whole block insertion/deletion, including empty paragraphs', () => {
    let s = run(setup('hello\nworld'), toggleTrackChanges)
    s = run(s, deleteBlocks([first(s).attrs.id]))
    expect(listChanges(s.doc).some(c => c.kind === 'paragraph_delete')).toBe(true)
    expect(plainText(run(s, acceptAllChanges).doc)).toBe('world')
    expect(plainText(run(s, rejectAllChanges).doc)).toBe('hello\nworld')
    let t = run(setup(''), toggleTrackChanges)
    t = t.apply(t.tr.insert(1, schema.nodes.paragraph.create({ id: 'new' })))
    expect(listChanges(t.doc).some(c => c.kind === 'paragraph_insert')).toBe(true)
    expect(run(t, rejectAllChanges).doc.firstChild!.childCount).toBe(1)
  })
  it('tracks row insertion/deletion and whole-table insertion/deletion', () => {
    let s = run(at(setup(''), 2), insertTable(2, 2))
    const before = s.doc
    s = run(s, toggleTrackChanges); s = run(s, addRowAfter)
    expect(listChanges(s.doc).some(c => c.kind === 'row_insert')).toBe(true)
    expect(run(s, rejectAllChanges).doc.firstChild!.firstChild!.childCount).toBe(2)
    s = run(s, acceptAllChanges); s = run(s, deleteRow)
    expect(listChanges(s.doc).some(c => c.kind === 'row_delete')).toBe(true)
    expect(run(s, acceptAllChanges).doc.firstChild!.firstChild!.childCount).toBe(2)
    expect(run(s, rejectAllChanges).doc.firstChild!.firstChild!.childCount).toBe(3)
    let t = run(setup(''), toggleTrackChanges); t = run(t, insertTable(2, 2))
    expect(listChanges(t.doc).filter(c => c.kind === 'row_insert')).toHaveLength(2)
    t = run(t, rejectAllChanges); expect(t.doc.firstChild!.firstChild!.type.name).toBe('paragraph')
    let d = createEditorState(before); d = run(d, toggleTrackChanges); d = run(d, deleteBlocks([d.doc.firstChild!.firstChild!.attrs.id]))
    expect(listChanges(d.doc).filter(c => c.kind === 'row_delete')).toHaveLength(2)
    expect(run(d, acceptAllChanges).doc.firstChild!.firstChild!.type.name).toBe('paragraph')
  })
  it('navigates and resolves formatting/structure by id and author', () => {
    let s = run(at(setup('abc'), 3), toggleTrackChanges); s = run(s, splitParagraph)
    const change = listChanges(s.doc)[0]; expect(changeNear(s, 1)).not.toBeNull()
    expect(listChanges(run(s, acceptChange(change.id)).doc)).toEqual([])
    expect(plainText(run(s, rejectChange(change.id)).doc)).toBe('abc')
    expect(listChanges(run(s, acceptChangesByAuthor(change.author)).doc)).toEqual([])
  })
})
