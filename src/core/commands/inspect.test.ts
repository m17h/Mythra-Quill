import { describe, expect, it } from 'vitest'
import { EditorState } from 'prosemirror-state'
import { undo } from 'prosemirror-history'
import { schema } from '../model/schema'
import { createEditorState } from '../model/state'
import { createDocument, docAttrs, documentFromText, plainText } from '../model/document'
import { inspectDocument, removeInspected, type InspectItem } from './inspect'
import { replaceDocument } from './replaceDocument'

const mark = (name: string, attrs?: Record<string, unknown>) => schema.marks[name].create(attrs)
const p = (...content: ReturnType<typeof schema.text>[]) => schema.nodes.paragraph.create(null, content)
const rev = { id: 'r1', author: 'Ann', date: '2026-01-01T00:00:00Z' }
function sample() {
  const note = [{ type: 'paragraph', content: [{ type: 'text', text: 'note' }, { type: 'text', text: 'secret', marks: [{ type: 'hidden' }] }, { type: 'text', text: 'gone', marks: [{ type: 'deletion', attrs: rev }] }] }]
  const doc = createDocument([
    p(schema.text('Hello '), schema.text('old', [mark('deletion', rev)]), schema.text('new', [mark('insertion', rev)]), schema.nodes.footnote.create({ id: 'f1', content: note }) as never),
    p(schema.text('all hidden', [mark('hidden')])),
    p(schema.nodes.bookmark.create({ name: 'free' }) as never, schema.nodes.bookmark.create({ name: 'used' }) as never, schema.text('jump', [mark('link', { href: '#used' })]), schema.text('noted', [mark('comment', { id: 'c1' })]))
  ])
  const section = doc.firstChild!, headers = { default: [{ type: 'paragraph', content: [{ type: 'text', text: 'Head' }] }] }
  const a = docAttrs(doc)
  return doc.type.create({ ...doc.attrs, comments: [{ id: 'c1', author: 'Bo', date: '', text: 'hm', resolved: false }], metadata: { ...a.metadata, author: 'Ann', title: 'T' } }, section.type.create({ ...section.attrs, headers }, section.content))
}
const counts = (doc: ReturnType<typeof sample>) => Object.fromEntries(inspectDocument(doc).map(r => [r.item, r.count]))
function apply(state: EditorState, items: InspectItem[]): EditorState { removeInspected(items)(state, tr => { state = state.apply(tr) }); return state }

describe('Inspect Document', () => {
  it('finds content in the body, notes and headers', () => { expect(counts(sample())).toEqual({ comments: 1, changes: 3, properties: 3, headersFooters: 1, hidden: 16, bookmarks: 1 }) })
  it('removes everything chosen in one undo step and leaves the visible text alone', () => {
    const before = createEditorState(sample()), after = apply(before, ['comments', 'changes', 'properties', 'headersFooters', 'hidden', 'bookmarks'])
    after.doc.check()
    expect(Object.values(counts(after.doc)).every(n => n === 0)).toBe(true)
    expect(plainText(after.doc)).toContain('Hello new'); expect(plainText(after.doc)).toContain('jumpnoted'); expect(after.doc.firstChild!.childCount).toBe(2)
    const json = JSON.stringify([after.doc.toJSON().content, after.doc.attrs.comments, after.doc.attrs.metadata]); for (const gone of ['old', 'gone', 'secret', 'Ann', '"Bo"', 'Head"', 'free']) expect(json).not.toContain(gone); expect(json).toContain('"used"')
    let undone = after; undo(after, tr => { undone = after.apply(tr) }); expect(undone.doc.toJSON()).toEqual(before.doc.toJSON())
  })
  it('replaces names on what stays when only properties are removed', () => { const doc = apply(createEditorState(sample()), ['properties']).doc; expect(docAttrs(doc).comments[0].author).toBe('Author'); expect(JSON.stringify(doc.toJSON())).not.toContain('Ann'); expect(counts(doc).changes).toBe(3) })
  it('restores another document as one undoable edit, also with Track Changes on', () => {
    const start = documentFromText('current'), a = docAttrs(start)
    let state = createEditorState(start.type.create({ ...start.attrs, settings: { ...a.settings, trackChanges: true } }, start.content)); const before = state.doc.toJSON()
    replaceDocument(sample())(state, tr => { state = state.apply(tr) }); expect(plainText(state.doc)).toContain('Hello'); expect(plainText(state.doc)).not.toContain('current'); expect(docAttrs(state.doc).comments).toHaveLength(1)
    undo(state, tr => { state = state.apply(tr) }); expect(state.doc.toJSON()).toEqual(before)
  })
})
