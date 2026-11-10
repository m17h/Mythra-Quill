import { describe, expect, it } from 'vitest'
import { undoDepth } from 'prosemirror-history'
import { at, run, setup } from './testHelpers'
import { schema } from '../model/schema'
import { createEditorState } from '../model/state'
import { createDocument, documentStats } from '../model/document'
import { fieldResult, insertField, parseFieldCode, updateFields } from './fields'
import { insertBookmark, insertCaption } from './objects'
import { insertCrossReference } from './crossReferences'
import { insertNote, listNotes } from './notes'
import { insertToc, updateToc } from './toc'
import { applyStyle } from './format'
import type { Node as PMNode } from 'prosemirror-model'
const field = (instruction: string) => schema.nodes.field.create({ fieldType: instruction.split(' ')[0], instruction })
const results = (doc: PMNode) => { const out: string[] = []; doc.descendants(n => { if (n.type.name === 'field') out.push(n.attrs.result) }); return out }
describe('field recalculation', () => {
  it('recalculates nested forward REF fields and guards reference cycles', () => {
    const book = (name: string, kind: string) => schema.nodes.bookmark.create({ name, kind })
    const content = [field('REF outer'), book('outer', 'start'), field('REF inner'), book('outer', 'end'), book('inner', 'start'), schema.text('Fresh'), book('inner', 'end')]
    let s = createEditorState(createDocument([schema.nodes.paragraph.create(null, content)])); s = run(s, updateFields())
    expect(results(s.doc)).toEqual(['Fresh', 'Fresh'])
    s = createEditorState(createDocument([schema.nodes.paragraph.create(null, [book('cycle', 'start'), field('REF cycle'), book('cycle', 'end')])]))
    s = run(s, updateFields()); expect(results(s.doc)).toEqual(['Error! Reference source not found.'])
  })
  it('refreshes header/footer and note-body schema JSON field caches', () => {
    const block = schema.nodes.paragraph.create(null, [field('NUMPAGES'), field('FILENAME')]).toJSON()
    const note = schema.nodes.footnote.create({ id: 'note', content: [block] })
    const base = createDocument([schema.nodes.paragraph.create(null, note)])
    const section = base.firstChild!
    const doc = base.type.create(base.attrs, section.type.create({ ...section.attrs, headers: { default: [block] }, footers: { first: [block] } }, section.content))
    let s = createEditorState(doc); s = run(s, updateFields({ numPages: 12, fileName: '/Docs/Report.docx' }))
    const a = s.doc.firstChild!.attrs
    expect(a.headers.default[0].content.map((n: { attrs: { result: string } }) => n.attrs.result)).toEqual(['12', 'Report.docx'])
    expect(a.footers.first[0].content[0].attrs.result).toBe('12')
    expect(s.doc.nodeAt(2)!.attrs.content[0].content[0].attrs.result).toBe('12')
  })
  it('refreshes metadata fields before references to their containing range', () => {
    const content = [schema.nodes.bookmark.create({ name: 'title', kind: 'start' }), field('TITLE'), schema.nodes.bookmark.create({ name: 'title', kind: 'end' }), field('REF title')]
    const base = createDocument([schema.nodes.paragraph.create(null, content)])
    let s = createEditorState(base.type.create({ ...base.attrs, metadata: { ...base.attrs.metadata, title: 'Fresh' } }, base.content))
    s = run(s, updateFields()); expect(results(s.doc)).toEqual(['Fresh', 'Fresh'])
  })
  it('caption insertion honors earlier SEQ resets and identifiers', () => {
    let s = createEditorState(createDocument([schema.nodes.paragraph.create(null, [field('SEQ Figure \\r 7'), field('SEQ Table')])]))
    s = run(s, insertCaption('Figure', 'Reset', 'below'))
    expect(results(s.doc).at(-1)).toBe('8')
  })
  it('parses switches and picture arguments, and keeps format case', () => {
    expect(parseFieldCode('SEQ "My Figures" \\r 5 \\* roman')).toEqual({ type: 'SEQ', argument: 'My Figures', switches: { r: '5', '*': 'roman' } })
    expect(fieldResult(field('DATE \\@ "MMMM d, yyyy"'), { now: new Date(2026, 10, 10) })).toBe('November 10, 2026')
    expect(fieldResult(field('TIME \\@ "HH:mm:ss"'), { now: new Date(2026, 10, 10, 14, 5, 6) })).toBe('14:05:06')
  })
  it('uses range bookmarks for REF, point/missing error text, PAGEREF labels/above/below and hyperlink marks', () => {
    let s = run(at(setup('Hello world'), 2, 7), insertBookmark('greeting'))
    s = at(s, s.doc.content.size - 2)
    s = run(s, insertField('REF', { instruction: 'REF greeting \\h' }))
    s = run(s, insertField('PAGEREF', { instruction: 'PAGEREF greeting' }))
    s = run(s, insertField('PAGEREF', { instruction: 'PAGEREF greeting \\p' }))
    s = run(s, insertBookmark('point')); s = run(s, insertField('REF', { instruction: 'REF point' }))
    s = run(s, insertField('REF', { instruction: 'REF missing' }))
    const depth = undoDepth(s)
    s = run(s, updateFields({ pageOfPos: () => 3, displayPageOfPos: () => 'iii' }))
    expect(results(s.doc)).toEqual(['Hello', 'iii', 'above', 'Error! Reference source not found.', 'Error! Reference source not found.'])
    expect(undoDepth(s)).toBe(depth)
    let linked = false; s.doc.descendants(n => { if (n.type.name === 'field' && n.attrs.fieldType === 'REF' && n.attrs.result === 'Hello') linked = n.marks.some(m => m.type.name === 'link' && m.attrs.href === '#greeting') }); expect(linked).toBe(true)
    expect(fieldResult(field('PAGEREF greeting \\p'), { doc: s.doc, pos: 0 })).toBe('below')
  })
  it('computes per-identifier SEQ with resets, current value and numeric switches before forward references', () => {
    const codes = ['SEQ Figure', 'SEQ Table', 'SEQ Figure \\r 4 \\* ROMAN', 'SEQ Figure \\c', 'SEQ Figure \\* alphabetic', 'SEQ Table \\* ARABIC']
    let s = createEditorState(createDocument([schema.nodes.paragraph.create(null, codes.map(field))]))
    s = run(s, updateFields()); expect(results(s.doc)).toEqual(['1', '1', 'IV', '4', 'e', '2'])
    expect(results(run(s, updateFields()).doc)).toEqual(results(s.doc))
  })
  it('recalculates pages, section pages, metadata, filename and word/character counts', () => {
    const doc = setup('one two').doc
    for (const [code, expected] of [['NUMPAGES', '9'], ['SECTIONPAGES', '3'], ['NUMWORDS', '2'], ['NUMCHARS', String(documentStats(doc).characters)], ['FILENAME', 'Report.docx'], ['FILENAME \\p', 'C:\\Docs\\Report.docx']] as const) expect(fieldResult(field(code), { doc, numPages: 9, sectionPages: 3, fileName: 'C:\\Docs\\Report.docx' })).toBe(expected)
    const metaDoc = doc.type.create({ ...doc.attrs, metadata: { ...doc.attrs.metadata, author: 'Ada', title: 'Report' } }, doc.content)
    expect(fieldResult(field('AUTHOR'), { doc: metaDoc })).toBe('Ada'); expect(fieldResult(field('TITLE'), { doc: metaDoc })).toBe('Report')
    let s = createEditorState(createDocument([schema.nodes.paragraph.create(null, [field('PAGE'), field('NUMPAGES'), field('SECTIONPAGES')])]))
    s = run(s, updateFields({ numPages: 8, pageOfPos: pos => pos < 4 ? 2 : 4, displayPageOfPos: () => 'iv' }))
    expect(results(s.doc)).toEqual(['iv', '8', '3'])
  })
  it('inserts heading/caption/note references and TOC uses display page labels', () => {
    let s = run(setup('Heading\nBody'), applyStyle('Heading1')), heading = s.doc.firstChild!.firstChild!.attrs.id as string
    s = at(s, s.doc.content.size - 2); s = run(s, insertCrossReference({ kind: 'heading', target: heading }))
    s = run(s, insertCaption('Figure', 'Example', 'above'))
    let caption = ''; s.doc.descendants(n => { if (n.attrs.styleId === 'Caption') caption = n.attrs.id })
    s = at(s, s.doc.content.size - 2); s = run(s, insertCrossReference({ kind: 'caption', target: caption, reference: 'number' }))
    s = run(s, insertNote('footnote', 'note')); const note = listNotes(s.doc)[0].id
    s = run(s, insertCrossReference({ kind: 'footnote', target: note, reference: 'number' }))
    s = run(s, updateFields()); expect(results(s.doc)).toContain('Heading'); expect(results(s.doc).filter(r => r === '1').length).toBeGreaterThanOrEqual(3)
    s = run(s, insertToc()); s = run(s, updateToc(() => 4, () => 'iv'))
    let entries: unknown; s.doc.descendants(n => { if (n.type.name === 'toc') entries = n.attrs.entries }); expect(entries).toMatchObject([{ target: heading, page: 'iv' }])
  })
})
