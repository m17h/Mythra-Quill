import { describe, it, expect } from 'vitest'
import JSZip from 'jszip'
import { XMLValidator } from 'fast-xml-parser'
import { schema } from '../../model/schema'
import { createDocument, docAttrs, defaultSectionAttrs, plainText } from '../../model/document'
import { exportDocx } from './package.test-utils'
import { importDocx } from './import'
import { NS, parse, all, pathTo } from './xml'
const n = (type: string, attrs: Record<string, unknown> = {}, content: ReturnType<typeof schema.node>[] = []) => schema.nodes[type].create(attrs, content)
const p = (text = '', attrs = {}) => n('paragraph', attrs, text ? [schema.text(text)] : [])
const m = (type: string, attrs = {}) => schema.marks[type].create(attrs)
const roundtrip = async (doc: ReturnType<typeof createDocument>) => {
  const bytes = await exportDocx(doc), zip = await JSZip.loadAsync(bytes)
  for (const [path, file] of Object.entries(zip.files)) if (/\.(xml|rels)$/.test(path)) expect(XMLValidator.validate(await file.async('string')), path).toBe(true)
  return importDocx(bytes)
}
async function fixture(document: string, parts: Record<string, string> = {}) {
  const zip = new JSZip(); zip.file('word/document.xml', `<w:document ${NS}><w:body>${document}</w:body></w:document>`)
  for (const [path, xml] of Object.entries(parts)) zip.file(path, xml)
  return importDocx(await zip.generateAsync({ type: 'uint8array' }))
}
const firstP = (doc: ReturnType<typeof createDocument>) => doc.firstChild!.firstChild!
describe('DOCX package and round trips', () => {
  it('writes well-formed XML for every part and valid OPC relationships/content types', async () => {
    const doc = createDocument([p('Hello & <world>'), n('paragraph', {}, [n('image', { src: 'data:image/png;base64,iVBORw0KGgo=', width: 30, height: 20 }), n('footnote', { content: [p('note').toJSON()] }), schema.text('link', [m('link', { href: 'https://example.com/?a=1&b=2' }), m('comment', { id: 'c' })])])], { comments: [{ id: 'c', text: '<review>', author: 'A', date: '', resolved: true }] })
    const bytes = await exportDocx(doc), zip = await JSZip.loadAsync(bytes)
    for (const [path, file] of Object.entries(zip.files)) if (/\.(xml|rels)$/.test(path)) expect(XMLValidator.validate(await file.async('string')), path).toBe(true)
    for (const [path, file] of Object.entries(zip.files)) if (path.endsWith('.rels')) { const part = path === '_rels/.rels' ? '' : path.replace('/_rels/', '/').replace(/\.rels$/, ''); for (const r of all(parse(await file.async('string')), 'Relationship')) if (r.attrs.TargetMode !== 'External') expect(zip.file(pathTo(part, r.attrs.Target)), r.attrs.Target).not.toBeNull() }
    expect(zip.file('_rels/.rels')).not.toBeNull(); expect(zip.file('[Content_Types].xml')).not.toBeNull()
    const imported = await importDocx(bytes); imported.check(); expect(plainText(imported)).toContain('Hello & <world>')
    expect(imported.attrs.comments[0].resolved).toBe(true)
  })
  it('preserves direct paragraph formatting and every supported run mark', async () => {
    const attrs = { styleId: 'Heading2', align: 'justify', indentLeft: 21, indentRight: 9, indentFirstLine: -12, spaceBefore: 3, spaceAfter: 11, lineSpacing: 1.5, lineRule: 'auto', keepNext: true, keepLines: false, pageBreakBefore: true, widowControl: false, outlineLevel: 1, contextualSpacing: true, direction: 'rtl', shading: '#ff0000', tabs: [{ pos: 72, align: 'right', leader: 'dot' }], dropCap: { type: 'drop', lines: 3 }, borders: { bottom: { style: 'double', width: 1, color: '#112233', space: 2 } } }
    const marks = [m('bold'), m('italic'), m('underline', { style: 'double', color: '#ff0000' }), m('strike', { double: true }), m('vert_align', { value: 'superscript' }), m('font_family', { name: 'Cambria' }), m('font_size', { size: 13.5 }), m('text_color', { color: '#123456' }), m('highlight', { color: '#abc123' }), m('caps'), m('small_caps'), m('hidden'), m('char_spacing', { value: .5 }), m('char_style', { styleId: 'Strong' })]
    const imported = await roundtrip(createDocument([n('paragraph', attrs, [schema.text('Styled', marks), n('tab'), n('hard_break', { type: 'column' }), n('equation', { latex: 'x+1' }), n('bookmark', { name: 'target' })])]))
    expect(firstP(imported).attrs).toMatchObject(attrs)
    expect(firstP(imported).firstChild!.marks.map(m => m.toJSON())).toEqual(schema.text('Styled', marks).marks.map(m => m.toJSON()))
    expect(firstP(imported).child(1).type.name).toBe('tab'); expect(firstP(imported).child(2).attrs.type).toBe('column'); expect(firstP(imported).child(3).attrs.latex).toBe('x+1')
  })
  it('preserves exact/atLeast line spacing', async () => { for (const lineRule of ['exact', 'atLeast']) { const d = await roundtrip(createDocument([p('x', { lineSpacing: 17, lineRule })])); expect(firstP(d).attrs).toMatchObject({ lineSpacing: 17, lineRule }) } })
  it('preserves custom style inheritance, document defaults and table conditionals', async () => {
    const a = docAttrs(createDocument()); a.styles.defaults.run.fontSize = 10; a.styles.styles.push({ id: 'Custom', name: 'Custom style', type: 'paragraph', basedOn: 'Heading1', next: 'Normal', run: { italic: true }, para: { indentLeft: 10 } })
    const d = await roundtrip(createDocument([p('x', { styleId: 'Custom' })], a)); expect(d.attrs.styles.defaults.run.fontSize).toBe(10); expect(d.attrs.styles.styles.find((s: { id: string }) => s.id === 'Custom')).toMatchObject({ basedOn: 'Heading1', next: 'Normal', run: { italic: true }, para: { indentLeft: 10 } }); expect(d.attrs.styles.styles.find((s: { id: string }) => s.id === 'GridTable4Accent1').table).toMatchObject({ headerFill: '#156082', bandFill: '#c1e4f5', headerBold: true })
  })
  it('preserves sections, headers/footers, page numbers and settings/metadata', async () => {
    const a = docAttrs(createDocument()); a.settings = { ...a.settings, defaultTabStop: 24, evenAndOddHeaders: true, trackChanges: true }; a.metadata.title = 'Test title'; a.metadata.author = 'Author'
    const sa = { ...defaultSectionAttrs(), pageWidth: 792, pageHeight: 612, orientation: 'landscape', columns: { count: 2, space: 20, separator: true }, breakType: 'continuous', pageNumberStart: 3, pageNumberFormat: 'upperRoman', titlePage: true, headers: { default: [p('Header').toJSON()], first: [p('First').toJSON()], even: [p('Even').toJSON()] }, footers: { default: [p('Footer').toJSON()] } }
    const d = schema.nodes.doc.create(a, [n('section', sa, [p('First section')]), n('section', { ...defaultSectionAttrs() }, [p('Second')])]); const r = await roundtrip(d)
    expect(r.childCount).toBe(2); expect(r.firstChild!.attrs).toMatchObject({ pageWidth: 792, pageHeight: 612, pageNumberStart: 3, titlePage: true, columns: sa.columns }); expect(r.firstChild!.attrs.headers.default[0].content[0].text).toBe('Header'); expect(r.lastChild!.attrs.headers).toEqual({}); expect(r.attrs.settings).toMatchObject(a.settings); expect(r.attrs.metadata).toMatchObject(a.metadata)
  })
  it('round trips nested tables, horizontal/vertical merging and row/cell properties', async () => {
    const cell = (text: string, attrs = {}, extra: ReturnType<typeof n>[] = []) => n('table_cell', attrs, [p(text), ...extra])
    const t = n('table', { width: 100, widthType: 'pct', align: 'center', layout: 'fixed', cellMargins: { top: 2, right: 3, bottom: 2, left: 3 } }, [n('table_row', { header: true, height: 24, heightRule: 'atLeast', cantSplit: true }, [cell('merged', { rowspan: 2, colspan: 2, colwidth: [100, 80], background: '#ddeeff', vAlign: 'center' }), cell('right', { colwidth: [90] })]), n('table_row', {}, [cell('nested', { colwidth: [90] }, [n('table', {}, [n('table_row', {}, [cell('inner')])])])])])
    const d = await roundtrip(createDocument([t])); const imported = d.firstChild!.firstChild!; expect(imported.attrs).toMatchObject({ width: 100, widthType: 'pct', align: 'center', layout: 'fixed' }); expect(imported.childCount).toBe(2); expect(imported.firstChild!.firstChild!.attrs).toMatchObject({ rowspan: 2, colspan: 2, colwidth: [100, 80], background: '#ddeeff', vAlign: 'center' }); expect(imported.firstChild!.attrs).toMatchObject({ header: true, height: 24, cantSplit: true }); expect(imported.lastChild!.firstChild!.child(1).type.name).toBe('table')
  })
  it('exports complex fields, hyperlinks, notes, comments and tracked changes', async () => {
    const doc = createDocument([n('paragraph', {}, [n('field', { fieldType: 'PAGE', instruction: 'PAGE', result: '7' }), n('footnote', { kind: 'footnote', content: [p('Footnote').toJSON()] }), n('footnote', { kind: 'endnote', content: [p('Endnote').toJSON()] }), schema.text('changed', [m('insertion', { id: '12', author: 'A', date: '2026-01-01T00:00:00Z' }), m('comment', { id: 'c' })]), schema.text('removed', [m('deletion', { id: '13', author: 'B', date: '' })]), schema.text('site', [m('link', { href: 'https://example.com' })])])], { comments: [{ id: 'c', text: 'Review', author: 'A', date: '', resolved: false }] })
    const r = await roundtrip(doc), inline = firstP(r); expect(inline.child(0).attrs).toMatchObject({ fieldType: 'PAGE', result: '7' }); expect(inline.child(1).attrs.content[0].content[0].text).toBe('Footnote'); expect(inline.child(2).attrs.kind).toBe('endnote'); expect(inline.child(3).marks.some(m => m.type.name === 'insertion')).toBe(true); expect(inline.child(4).marks.some(m => m.type.name === 'deletion')).toBe(true); expect(inline.child(5).marks[0].attrs.href).toBe('https://example.com')
  })
  it('handles real Word complex fields, SDTs, page breaks, OMML and unknown elements', async () => {
    const d = await fixture('<w:sdt><w:sdtContent><w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> DATE \\@ "yyyy" </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>2026</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r><w:unknown/><w:r><w:br w:type="page"/><w:t>After</w:t></w:r><m:oMath><m:r><m:t>x=1</m:t></m:r></m:oMath></w:p></w:sdtContent></w:sdt>')
    expect(firstP(d).firstChild!.attrs).toMatchObject({ fieldType: 'DATE', instruction: 'DATE \\@ "yyyy"', result: '2026' }); expect(d.firstChild!.child(1).type.name).toBe('page_break'); expect(d.firstChild!.child(2).lastChild!.attrs.latex).toBe('x=1')
  })
  it('imports numbering overrides and canonical built-in styles', async () => {
    const d = await fixture('<w:p><w:pPr><w:pStyle w:val="heading 1"/><w:numPr><w:ilvl w:val="1"/><w:numId w:val="4"/></w:numPr></w:pPr><w:r><w:t>List</w:t></w:r></w:p>', { 'word/numbering.xml': `<w:numbering ${NS}><w:abstractNum w:abstractNumId="2"><w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="lowerRoman"/><w:lvlText w:val="%2)"/><w:pPr><w:ind w:left="1440" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="4"><w:abstractNumId w:val="2"/><w:lvlOverride w:ilvl="1"><w:startOverride w:val="9"/></w:lvlOverride></w:num></w:numbering>` })
    expect(firstP(d).attrs).toMatchObject({ styleId: 'Heading1', numId: '4', numLevel: 1 }); expect(d.attrs.numbering[0].levels[1]).toMatchObject({ start: 9, format: 'lowerRoman', indent: 72, hanging: 18 }); const r = await roundtrip(d); expect(r.attrs.numbering[0].levels[1].start).toBe(9)
  })
  it('imports Word vMerge continuation cells', async () => {
    const d = await fixture('<w:tbl><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="3000"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:vMerge w:val="restart"/></w:tcPr><w:p><w:r><w:t>A</w:t></w:r></w:p></w:tc><w:tc><w:p/></w:tc></w:tr><w:tr><w:tc><w:tcPr><w:vMerge/></w:tcPr><w:p/></w:tc><w:tc><w:p><w:r><w:t>B</w:t></w:r></w:p></w:tc></w:tr></w:tbl>')
    expect(firstP(d).firstChild!.firstChild!.attrs.rowspan).toBe(2); expect(firstP(d).lastChild!.childCount).toBe(1)
  })
  it('imports footnotes/comments/ins/del and images from hand-written parts', async () => {
    const d = await fixture('<w:p><w:commentRangeStart w:id="3"/><w:ins w:id="8" w:author="Ann"><w:r><w:t>New</w:t></w:r></w:ins><w:commentRangeEnd w:id="3"/><w:del w:id="9"><w:r><w:delText>Old</w:delText></w:r></w:del><w:r><w:footnoteReference w:id="2"/></w:r></w:p>', { 'word/footnotes.xml': `<w:footnotes ${NS}><w:footnote w:id="2"><w:p><w:r><w:t>note</w:t></w:r></w:p></w:footnote></w:footnotes>`, 'word/comments.xml': `<w:comments ${NS}><w:comment w:id="3" w:author="Ann"><w:p w14:paraId="12345678"><w:r><w:t>Comment</w:t></w:r></w:p></w:comment></w:comments>`, 'word/commentsExtended.xml': '<w15:commentsEx xmlns:w15="http://schemas.microsoft.com/office/word/2012/wordml"><w15:commentEx w15:paraId="12345678" w15:done="1"/></w15:commentsEx>' })
    expect(d.attrs.comments[0]).toMatchObject({ id: '3', text: 'Comment', resolved: true }); expect(firstP(d).child(0).marks.some(m => m.type.name === 'comment')).toBe(true); expect(firstP(d).child(1).marks.some(m => m.type.name === 'deletion')).toBe(true); expect(firstP(d).child(2).attrs.content[0].content[0].text).toBe('note')
  })
  it('round trips embedded images and exports shapes/charts without malformed XML', async () => {
    const d = createDocument([n('paragraph', {}, [n('image', { src: 'data:image/png;base64,iVBORw0KGgo=', alt: 'alt', width: 72, height: 36, wrap: 'square' }), n('shape', { kind: 'ellipse', text: 'Shape', width: 30, height: 40 }), n('chart', { title: 'Sales', series: [{ name: 'S', values: [1, 2] }], categories: ['A', 'B'] })])]); const r = await roundtrip(d); expect(firstP(r).child(0).attrs).toMatchObject({ src: 'data:image/png;base64,iVBORw0KGgo=', alt: 'alt', width: 72, height: 36, wrap: 'square' }); expect(firstP(r).child(1).type.name).toBe('shape'); expect(firstP(r).child(2).type.name).toBe('chart'); expect(firstP(r).child(2).attrs.series).toEqual([{ name: 'S', values: [1, 2] }])
  })
  it('rejects malformed packages and DTDs without trying external entities', async () => { await expect(importDocx(new Uint8Array([1, 2]))).rejects.toThrow(); await expect(fixture('<!DOCTYPE a SYSTEM "file:///secret"><w:p/>')).rejects.toThrow(/DTD/); await expect(fixture('')).resolves.toBeTruthy() })
  it('round trips multi-paragraph TOC fields with cached targets, levels and page numbers', async () => {
    const doc = createDocument([p('Chapter one', { id: 'chapter1', styleId: 'Heading1' }), p('Subsection', { id: 'chapter2', styleId: 'Heading2' }), n('toc', { title: 'Contents', levels: 4, entries: [{ text: 'Chapter one', level: 1, target: 'chapter1', page: 2 }, { text: 'Subsection', level: 2, target: 'chapter2', page: 3 }] })])
    const r = await roundtrip(doc), toc = r.firstChild!.lastChild!
    expect(toc.type.name).toBe('toc'); expect(toc.attrs.title).toBe('Contents'); expect(toc.attrs.levels).toBe(4)
    expect(toc.attrs.entries).toEqual([{ text: 'Chapter one', level: 1, target: '_quill_chapter1', page: 2 }, { text: 'Subsection', level: 2, target: '_quill_chapter2', page: 3 }])
    expect(r.firstChild!.firstChild!.attrs.id).toBe('_quill_chapter1')
    const second = await roundtrip(r); expect(second.firstChild!.firstChild!.attrs.id).toBe('_quill_chapter1'); expect(second.firstChild!.lastChild!.attrs.entries).toEqual(toc.attrs.entries)
  })
  it('round trips page colour and WordArt watermark settings', async () => {
    const doc = createDocument([p('Body')]); const a = docAttrs(doc); a.settings.pageColor = '#ffeecc'; a.settings.watermark = { text: 'DRAFT', color: '#bbbbbb', font: 'Calibri', layout: 'diagonal', opacity: .4 }
    const r = await roundtrip(createDocument([p('Body')], a)); expect(r.attrs.settings.pageColor).toBe('#ffeecc'); expect(r.attrs.settings.watermark).toEqual(a.settings.watermark)
  })
  it('writes only one comment range even when its text has several formatting runs', async () => {
    const a = docAttrs(createDocument()); a.comments = [{ id: 'review', text: 'Comment', author: 'A', date: '', resolved: false }]
    const doc = createDocument([n('paragraph', {}, [schema.text('one', [m('comment', { id: 'review' })]), schema.text('two', [m('comment', { id: 'review' }), m('bold')])])], a)
    const zip = await JSZip.loadAsync(await exportDocx(doc)), source = await zip.file('word/document.xml')!.async('string'); expect(source.match(/<w:commentRangeStart\b/g)).toHaveLength(1); expect(source.match(/<w:commentRangeEnd\b/g)).toHaveLength(1)
  })
  it('imports header relationships and an inline drawing from Word-shaped XML', async () => {
    const zip = new JSZip()
    zip.file('word/document.xml', `<w:document ${NS}><w:body><w:p><w:r><w:drawing><wp:inline><wp:extent cx="914400" cy="457200"/><wp:docPr id="1" name="Picture 1" descr="Photo"/><a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip r:embed="rId1"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p><w:sectPr><w:headerReference w:type="default" r:id="rId2"/><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:body></w:document>`)
    zip.file('word/_rels/document.xml.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/photo.png"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/></Relationships>')
    zip.file('word/header1.xml', `<w:hdr ${NS}><w:p><w:r><w:t>Header from Word</w:t></w:r></w:p></w:hdr>`); zip.file('word/media/photo.png', 'iVBORw0KGgo=', { base64: true })
    const doc = await importDocx(await zip.generateAsync({ type: 'uint8array' })); expect(firstP(doc).firstChild!.attrs).toMatchObject({ width: 72, height: 36, alt: 'Photo', src: 'data:image/png;base64,iVBORw0KGgo=' }); expect(doc.firstChild!.attrs.headers.default[0].content[0].text).toBe('Header from Word')
  })
  it('preserves rows entirely covered by vertical merges', async () => {
    const d = await fixture('<w:tbl><w:tr><w:tc><w:tcPr><w:vMerge w:val="restart"/></w:tcPr><w:p><w:r><w:t>Merged</w:t></w:r></w:p></w:tc></w:tr><w:tr><w:tc><w:tcPr><w:vMerge/></w:tcPr><w:p/></w:tc></w:tr></w:tbl>')
    expect(firstP(d).childCount).toBe(2); expect(firstP(d).lastChild!.childCount).toBe(0); expect(firstP(d).firstChild!.firstChild!.attrs.rowspan).toBe(2)
    const r = await roundtrip(d); expect(firstP(r).childCount).toBe(2); expect(firstP(r).lastChild!.childCount).toBe(0)
  })
  it('resolves theme-bound fonts and colours and preserves the document language', async () => {
    const d = await fixture('<w:p><w:r><w:rPr><w:rFonts w:asciiTheme="majorHAnsi"/><w:color w:val="123456" w:themeColor="accent1"/></w:rPr><w:t>Themed</w:t></w:r></w:p>', { 'word/theme/theme1.xml': '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:themeElements><a:clrScheme name="Custom"><a:accent1><a:srgbClr val="cc4422"/></a:accent1></a:clrScheme><a:fontScheme name="Custom"><a:majorFont><a:latin typeface="Georgia"/></a:majorFont><a:minorFont><a:latin typeface="Arial"/></a:minorFont></a:fontScheme></a:themeElements></a:theme>', 'word/styles.xml': `<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:lang w:val="fr-FR"/></w:rPr></w:rPrDefault></w:docDefaults></w:styles>` })
    expect(firstP(d).firstChild!.marks.find(m => m.type.name === 'font_family')?.attrs.name).toBe('Georgia'); expect(firstP(d).firstChild!.marks.find(m => m.type.name === 'text_color')?.attrs.color).toBe('#cc4422'); expect(d.attrs.settings.language).toBe('fr-FR'); expect((await roundtrip(d)).attrs.settings.language).toBe('fr-FR')
  })
  it('round trips standalone page breaks and horizontal rules without phantom paragraphs', async () => { const d = await roundtrip(createDocument([p('before'), n('page_break'), n('horizontal_rule'), p('after')])); const names: string[] = []; d.firstChild!.forEach(n => names.push(n.type.name)); expect(names).toEqual(['paragraph', 'page_break', 'horizontal_rule', 'paragraph']) })
  it('preserves image rotation, cropping, border and floating wrap modes', async () => {
    for (const wrap of ['tight', 'through', 'topBottom', 'behind', 'inFront']) {
      const a = { src: 'data:image/png;base64,iVBORw0KGgo=', width: 80, height: 50, rotation: 15, crop: { top: 10, right: 5, bottom: 0, left: 2 }, border: { width: 1.5, color: '#112233', style: 'dashed' }, wrap, align: 'right' }
      const d = await roundtrip(createDocument([n('paragraph', {}, [n('image', a)])])); expect(firstP(d).firstChild!.attrs).toMatchObject(a)
    }
  })
})

