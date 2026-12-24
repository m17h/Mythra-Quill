import { describe, expect, it } from 'vitest'
import { NodeSelection, TextSelection, type Command, type EditorState } from 'prosemirror-state'
import * as core from './index'
import { createEditorState } from '../model/state'
import { docAttrs, documentFromText, sections } from '../model/document'
import { suggestedTitle } from '../accessibility'
const run = (s: EditorState, cmd: Command): EditorState => { let next = s; expect(cmd(s, tr => { next = s.apply(tr) })).toBe(true); return next }
const pick = (s: EditorState, from: number, to = from) => s.apply(s.tr.setSelection(TextSelection.create(s.doc, from, to)))
const typeIn = (s: EditorState, text: string) => { for (const c of text) s = s.apply(s.tr.insertText(c)); return s }
const erase = (s: EditorState, n: number) => { for (let i = 0; i < n; i++) { const at = s.selection.from; s = s.apply(s.tr.delete(at - 1, at)); if (s.selection.from === at) s = pick(s, at - 1) } return s }

describe('notes', () => {
  it('go after the selected words or object instead of replacing them', () => {
    const s = run(pick(createEditorState(documentFromText('one two three')), 6, 9), core.insertNote('footnote'))
    expect(s.doc.textContent).toBe('one two three'); expect(core.listNotes(s.doc)[0].pos).toBe(9)
    let o = run(pick(createEditorState(documentFromText('ab')), 3), core.insertShape('rect', {})), at = -1
    o.doc.descendants((n, p) => { if (n.type.name === 'shape') at = p })
    o = run(o.apply(o.tr.setSelection(NodeSelection.create(o.doc, at))), core.insertNote('endnote'))
    expect(o.doc.nodeAt(at)!.type.name).toBe('shape'); expect(core.listNotes(o.doc)[0].pos).toBe(at + 1)
  })
})

describe('typing with Track Changes on', () => {
  const on = (text: string) => run(createEditorState(documentFromText(text)), core.toggleTrackChanges)
  it('is one change per place, not one per letter', () => {
    let s = typeIn(pick(on('Hello world'), 7), ' volunteer')
    expect(core.listChanges(s.doc).map(c => [c.kind, c.text])).toEqual([['insertion', ' volunteer']])
    s = run(s, core.rejectChange(core.listChanges(s.doc)[0].id)); expect(s.doc.textContent).toBe('Hello world')
  })
  it('keeps edits in different places apart', () => {
    const s = typeIn(pick(typeIn(pick(on('Hello world'), 7), 'abc'), 3), 'xy')
    expect(core.listChanges(s.doc).map(c => c.text)).toEqual(['xy', 'abc']); expect(new Set(core.listChanges(s.doc).map(c => c.id)).size).toBe(2)
  })
  it('joins letters deleted one after another', () => {
    const s = erase(pick(on('Hello world'), 13), 5)
    expect(core.listChanges(s.doc).map(c => [c.kind, c.text])).toEqual([['deletion', 'world']]); expect(s.doc.textContent).toBe('Hello world')
  })
  it('never joins the change of another author', () => {
    core.setTrackChangesAuthor('Ann'); let s = typeIn(pick(on('Hello'), 7), 'ab'); core.setTrackChangesAuthor('Ben'); s = typeIn(s, 'cd'); core.setTrackChangesAuthor('User')
    expect(core.listChanges(s.doc).map(c => [c.author, c.text])).toEqual([['Ann', 'ab'], ['Ben', 'cd']])
  })
})

describe('page numbers in the header or footer', () => {
  it('adds a centered number once, after what is there', () => {
    const s = run(createEditorState(documentFromText('Text')), core.insertPageNumberIn('footers')), blocks = sections(s.doc)[0].attrs.footers.default!
    expect(blocks).toHaveLength(1); expect(blocks[0].attrs).toMatchObject({ styleId: 'Footer', align: 'center' }); expect(JSON.stringify(blocks)).toContain('PAGE')
    expect(core.insertPageNumberIn('footers')(s)).toBe(false)
    const h = run(run(s, core.setHeaderFooter(sections(s.doc)[0].attrs.id, 'headers', 'default', [{ type: 'paragraph', content: [{ type: 'text', text: 'Report' }] } as never])), core.insertPageNumberIn('headers'))
    expect(sections(h.doc)[0].attrs.headers.default).toHaveLength(2)
  })
})

describe('covers', () => {
  it('are not offered as a title and their bookmark is not counted or removed', () => {
    const s = run(createEditorState(documentFromText('')), core.insertCover('sidebar'))
    expect(suggestedTitle(s.doc)).not.toContain('['); expect(core.inspectDocument(s.doc).find(r => r.item === 'bookmarks')!.count).toBe(0); expect(docAttrs(s.doc)).toBeTruthy()
  })
})
