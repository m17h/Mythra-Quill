import { describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import type { Node as PMNode } from 'prosemirror-model'
import type { EditorState } from 'prosemirror-state'
import { at, run, setup } from '../../commands/testHelpers'
import * as c from '../../commands'
import { createDocument, docAttrs } from '../../model/document'
import { schema } from '../../model/schema'
import { importDocx } from './import'
import { exportDocx } from './package.test-utils'
import { wrap } from './xml'

const smith = { tag: 'Smi20', type: 'Book', authors: [{ first: 'John', middle: 'A.', last: 'Smith' }], title: 'Rivers & Lakes', year: '2020', fields: { Publisher: 'Norton', City: 'New York', Editor: 'Roe, Jane; Poe, E.', Guid: '{X}' } }
const who = { tag: 'WHO', type: 'InternetSite', authors: [], corporateAuthor: 'World Health Organization', title: 'Causes', year: '2018', fields: { URL: 'https://who.int/?a=1&b=2' } }
const film = { tag: 'Fil', type: 'Film', authors: [{ first: 'Billy', last: 'Wilder' }], title: 'Hot', year: '1959', fields: {} }
const nodes = (doc: PMNode, type: string) => { const out: PMNode[] = []; doc.descendants(n => { if (n.type.name === type) out.push(n) }); return out }
const end = (s: EditorState) => at(s, s.doc.content.size - 2)
const part = async (doc: PMNode, path: string) => (await JSZip.loadAsync(await exportDocx(doc))).file(path)?.async('string').then(x => x.replace(/&quot;/g, '"'))
const FLD = (code: string) => `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${code} </w:instrText></w:r>`, SEP = '<w:r><w:fldChar w:fldCharType="separate"/></w:r>', END = '<w:r><w:fldChar w:fldCharType="end"/></w:r>'
async function fixture(body: string, extra: Record<string, string> = {}) {
  const zip = new JSZip(); zip.file('word/document.xml', wrap('document', `<w:body>${body}</w:body>`))
  for (const [p, s] of Object.entries(extra)) zip.file(p, s)
  return importDocx(await zip.generateAsync({ type: 'uint8array' }))
}

describe('references in DOCX', () => {
  it('round-trips sources, citations and the bibliography', async () => {
    let s = setup('Water flows.\nMore'); for (const x of [smith, who, film]) s = run(s, c.saveSource(x))
    s = run(at(s, 13), c.insertCitation({ items: [{ tag: 'Smi20', pages: '12' }, { tag: 'WHO' }] })); s = run(end(s), c.insertBibliography()); s = run(s, c.setCitationStyle('harvard'))
    const xml = (await part(s.doc, 'word/document.xml'))!, sources = (await part(s.doc, 'customXml/item1.xml'))!
    expect(xml).toContain('<w:citation/>'); expect(xml).toContain('CITATION Smi20 \\p "12" \\m WHO \\l 1033'); expect(xml).toContain('<w:bibliography/>')
    expect(sources).toContain('SelectedStyle="\\HarvardAnglia2008OfficeOnline.xsl"'); expect(sources).toContain('<b:Corporate>World Health Organization</b:Corporate>'); expect(sources).toMatch(/<b:Director><b:NameList><b:Person><b:Last>Wilder/)
    const back = await importDocx(await exportDocx(s.doc))
    expect(docAttrs(back).settings.bibliography).toEqual(docAttrs(s.doc).settings.bibliography)
    expect(nodes(back, 'field')[0].attrs).toMatchObject({ fieldType: 'CITATION', result: nodes(s.doc, 'field')[0].attrs.result })
    const list = nodes(back, 'toc')[0].attrs; expect(list.kind).toBe('bibliography'); expect(list.entries).toEqual(nodes(s.doc, 'toc')[0].attrs.entries)
  })
  it('keeps italic parts of citations and locks notes Word cannot format', async () => {
    let s = run(run(setup('Text.'), c.saveSource({ ...smith, authors: [], fields: {} })), c.setCitationStyle('chicago-notes'))
    s = run(end(s), c.insertCitation({ items: [{ tag: 'Smi20' }] }))
    expect(await part(s.doc, 'word/footnotes.xml')).toContain('w:fldLock="1"')
    const back = await importDocx(await exportDocx(s.doc)); expect(docAttrs(back).settings.bibliography?.style).toBe('chicago-notes')
    expect(c.collectCitations(back)).toMatchObject([{ inNote: true, result: 'Rivers & Lakes (2020)' }])
    expect(nodes(back, 'footnote')[0].attrs.content[0].content.find((x: { type: string }) => x.type === 'field').attrs.format).toBe('i0-14')
  })
  it('reads what Word writes: spaces in citations, IEEE tables, unknown styles', async () => {
    const doc = await fixture(`<w:p><w:r><w:t>Water</w:t></w:r><w:sdt><w:sdtPr><w:id w:val="-5"/><w:citation/></w:sdtPr><w:sdtContent>${FLD('CITATION Smi20 \\l 1033')}${SEP}<w:r><w:t xml:space="preserve"> [1]</w:t></w:r>${END}</w:sdtContent></w:sdt></w:p>
      <w:sdt><w:sdtPr><w:bibliography/></w:sdtPr><w:sdtContent><w:p>${FLD('BIBLIOGRAPHY')}${SEP}</w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>[1]</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t xml:space="preserve">J. Smith, </w:t></w:r><w:r><w:rPr><w:i/></w:rPr><w:t>Rivers</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:p>${END}</w:p></w:sdtContent></w:sdt><w:p><w:r><w:t>After</w:t></w:r></w:p>`, {
      'word/_rels/document.xml.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/customXml" Target="../customXml/item3.xml"/></Relationships>',
      'customXml/item3.xml': '<b:Sources SelectedStyle="\\GB.XSL" StyleName="GB7714" Version="2005" xmlns:b="http://schemas.openxmlformats.org/officeDocument/2006/bibliography"><b:Source><b:Tag>Smi20</b:Tag><b:SourceType>Book</b:SourceType><b:Title>Rivers</b:Title><b:RefOrder>1</b:RefOrder></b:Source></b:Sources>'
    })
    expect(doc.firstChild!.firstChild!.textContent).toBe('Water '); expect(nodes(doc, 'field')[0].attrs.result).toBe('[1]'); expect(nodes(doc, 'table')).toHaveLength(0)
    expect(nodes(doc, 'toc')[0].attrs.entries).toEqual([{ text: '[1]\tJ. Smith, Rivers', level: 1, target: null, page: null, runs: [{ text: '[1]' }, { text: '\t' }, { text: 'J. Smith, ' }, { text: 'Rivers', italic: true }] }])
    expect(docAttrs(doc).settings.bibliography?.style).toBe('word:\\GB.XSL|GB7714|2005'); expect(await part(doc, 'customXml/item1.xml')).toContain('StyleName="GB7714"')
    expect(doc.textContent).toContain('After')
  })
  it('round-trips contents options, numbered headings and a table of figures', async () => {
    let s = run(setup('One\nBody'), c.applyStyle('Heading1')); s = run(at(s, 2), c.setParagraphAttrs({ numId: docAttrs(s.doc).numbering.find(n => n.kind !== 'bullet')!.id })); s = run(end(s), c.insertCaption('Figure', 'A river', 'below'))
    s = run(at(s, 9), c.insertContents({ levels: 2, leader: 'hyphen', title: 'Contents', options: { styleLevels: { Caption: 3 }, outline: false } }, { pageOfPos: () => 3 })); s = run(at(s, 2), c.insertTableOfFigures({ label: 'Figure' }, { pageOfPos: () => 5 }))
    const xml = (await part(s.doc, 'word/document.xml'))!; expect(xml).toContain('TOC \\h \\z \\c "Figure"'); expect(xml).toContain('\\t "Caption,3"'); expect(xml).toMatch(/w:leader="hyphen" w:pos="9360"/)
    const lists = nodes(await importDocx(await exportDocx(s.doc)), 'toc'), before = nodes(s.doc, 'toc')
    lists.forEach((l, i) => { const strip = (x: PMNode) => ({ ...x.attrs, id: 0, entries: x.attrs.entries.map((e: object) => ({ ...e, target: 0 })) }); expect(strip(l)).toEqual(strip(before[i])); expect(l.attrs.entries[0].target).toBeTruthy() })
    expect(lists[1].attrs.entries[0]).toMatchObject({ level: 1, page: 3 }); expect(lists[1].attrs.entries[0].text).toMatch(/^1[.)]\tOne$/)
  })
  it('round-trips a columned index with its three sections', async () => {
    let s = run(setup('A cat here.\nEnd'), c.markAllIndexEntries('cat', { path: ['Cats', 'Tame'], bold: true })); s = run(at(s, 2), c.markIndexEntry({ path: ['Animals'], crossReference: 'See Cats' }))
    s = run(end(s), c.insertIndex({ columns: 2, headings: true, rightAlign: true }, { pageOfPos: () => 4 }))
    const back = await importDocx(await exportDocx(s.doc))
    expect(back.childCount).toBe(3); expect(back.child(1).childCount).toBe(1); expect(back.child(1).attrs.columns.count).toBe(2); expect(back.child(1).attrs.breakType).toBe('continuous')
    const a = nodes(back, 'toc')[0].attrs, b = nodes(s.doc, 'toc')[0].attrs; expect(a.options).toEqual(b.options); expect(a.entries).toEqual(b.entries)
    expect(nodes(back, 'field').map(n => n.attrs.instruction)).toEqual(nodes(s.doc, 'field').map(n => n.attrs.instruction)); expect(back.firstChild!.textContent).toBe('A cat here.End'); expect(back.child(2).childCount).toBe(s.doc.child(2).childCount)
    const again = await importDocx(await exportDocx(back)); expect(again.childCount).toBe(3); expect(again.child(2).childCount).toBe(back.child(2).childCount)
  })
  it('round-trips table formulas', async () => {
    let s = run(setup(''), c.insertTable(1, 2)); s = run(s, c.insertFormula('=2*3', '0.00'))
    const xml = (await part(s.doc, 'word/document.xml'))!; expect(xml).toContain('=2*3 \\# "0.00"')
    expect(nodes(await importDocx(await exportDocx(s.doc)), 'field')[0].attrs).toMatchObject({ fieldType: 'FORMULA', instruction: '=2*3 \\# "0.00"', format: '0.00', result: '6.00' })
  })
})
it('writes deleted citations and index entries as deleted, and one watermark however often it is saved', async () => {
  const del = schema.marks.deletion.create({ id: '9', author: 'Ann', date: '2026-01-02T03:04:00Z' }), f = (fieldType: string, instruction: string, result: string) => schema.nodes.field.create({ fieldType, instruction, result }, null, [del])
  let doc = createDocument([schema.nodes.paragraph.create({}, [schema.text('a'), f('CITATION', 'CITATION Ada1', '(Ada)'), f('XE', 'XE "a"', '')])])
  doc = doc.type.create({ ...doc.attrs, settings: { ...doc.attrs.settings, watermark: { text: 'DRAFT', color: '#bfbfbf', layout: 'diagonal', opacity: .5, font: 'Calibri' } } }, doc.content)
  const xml = await (await JSZip.loadAsync(await exportDocx(doc))).file('word/document.xml')!.async('string'), gone = (xml.match(/<w:del .*?<\/w:del>/gs) ?? []).join('')
  expect(gone).toContain('w:delInstrText'); expect(gone).toContain('w:delText'); expect(gone).not.toMatch(/<w:(t|instrText)[ >]/)
  const headers: string[] = []
  for (let i = 0; i < 3; i++) { doc = await importDocx(await exportDocx(doc)); headers.push(String(doc.firstChild!.attrs.headers.default?.length)); expect(doc.attrs.settings.watermark.text).toBe('DRAFT') }
  expect(headers).toEqual(['1', '1', '1']); let kinds = ''; doc.descendants(n => { if (n.type.name === 'field') kinds += n.attrs.fieldType + n.marks.length }); expect(kinds).toBe('CITATION1XE1')
})
