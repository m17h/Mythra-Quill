import { describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import { schema } from '../../model/schema'
import { createDocument, defaultSectionAttrs, docAttrs } from '../../model/document'
import { importDocx } from './import'
import { exportDocx, assertPackage, assertXmlStructure } from './package.test-utils'
import { NS, all, child, parse, txt, wrap } from './xml'
import { latexToOmml, ommlToLatex } from './math'
import { readChart } from './charts'
import { exportHtml } from '../html'
import { exportMarkdown } from '../markdown'
import { exportText } from '../index'
const n = (type: string, attrs: Record<string, unknown> = {}, content: ReturnType<typeof schema.node>[] = []) => schema.nodes[type].create(attrs, content)
const p = (text = '', attrs = {}) => n('paragraph', attrs, text ? [schema.text(text)] : [])
const mark = (type: string, attrs = {}) => schema.marks[type].create(attrs)
const first = (doc: ReturnType<typeof createDocument>) => doc.firstChild!.firstChild!
const roundtrip = async (doc: ReturnType<typeof createDocument>) => importDocx(await exportDocx(doc))
async function fixture(body: string, parts: Record<string, string> = {}) {
  const zip = new JSZip(); zip.file('word/document.xml', wrap('document', '<w:body>' + body + '</w:body>'))
  for (const [path, source] of Object.entries(parts)) zip.file(path, source)
  return importDocx(await zip.generateAsync({ type: 'uint8array' }))
}
const revision = { id: '42', author: 'Ann & Ben', date: '2026-01-02T03:04:05Z' }
describe('round 2 model fidelity', () => {
  it('imports Word-shaped section columns, numbering, suppression, vAlign and column breaks', async () => {
    const doc = await fixture('<w:p><w:pPr><w:suppressLineNumbers/></w:pPr><w:r><w:br w:type="column"/></w:r></w:p><w:sectPr><w:lnNumType w:countBy="5" w:start="0" w:distance="240" w:restart="newSection"/><w:cols w:num="2" w:space="360" w:sep="true" w:equalWidth="0"><w:col w:w="2400" w:space="360"/><w:col w:w="4800" w:space="0"/></w:cols><w:vAlign w:val="both"/></w:sectPr>')
    const a = { columns: { count: 2, space: 18, separator: true, equalWidth: false, cols: [{ width: 120, space: 18 }, { width: 240, space: 0 }] }, lineNumbers: { countBy: 5, start: 0, distance: 12, restart: 'newSection' }, vAlign: 'both' }
    expect(doc.firstChild!.attrs).toMatchObject(a); expect(first(doc).attrs.suppressLineNumbers).toBe(true); expect(first(doc).firstChild!.attrs.type).toBe('column')
    const second = await roundtrip(doc); expect(second.firstChild!.attrs).toMatchObject(a); expect(first(second).attrs.suppressLineNumbers).toBe(true)
  })
  it.each(['continuous', 'newPage', 'newSection'])('round trips line-number restart %s and section alignment', async restart => {
    const attrs = { ...defaultSectionAttrs(), vAlign: 'center', lineNumbers: { countBy: 2, start: 10, distance: 7.5, restart } }
    const doc = schema.nodes.doc.create(docAttrs(createDocument()), [n('section', attrs, [p('text', { suppressLineNumbers: false })])])
    const result = await roundtrip(doc); expect(result.firstChild!.attrs).toMatchObject({ ...attrs, id: expect.any(String) }); expect(first(result).attrs.suppressLineNumbers).toBe(false)
  })
  it('imports and exports prior run/paragraph properties and paragraph mark/row revisions', async () => {
    const doc = await fixture('<w:p><w:pPr><w:jc w:val="center"/><w:rPr><w:del w:id="42" w:author="Ann &amp; Ben" w:date="2026-01-02T03:04:05Z"/></w:rPr><w:pPrChange w:id="42" w:author="Ann &amp; Ben" w:date="2026-01-02T03:04:05Z"><w:pPr><w:pStyle w:val="Heading1"/><w:jc w:val="left"/><w:spacing w:before="80"/></w:pPr></w:pPrChange></w:pPr><w:r><w:rPr><w:i/><w:rPrChange w:id="42" w:author="Ann &amp; Ben" w:date="2026-01-02T03:04:05Z"><w:rPr><w:b/><w:i w:val="0"/></w:rPr></w:rPrChange></w:rPr><w:t>changed</w:t></w:r></w:p><w:tbl><w:tr><w:trPr><w:ins w:id="42" w:author="Ann &amp; Ben" w:date="2026-01-02T03:04:05Z"/></w:trPr><w:tc><w:p/></w:tc></w:tr></w:tbl>')
    const a = { markRevision: { ...revision, type: 'delete' }, propRevision: { ...revision, before: { styleId: 'Heading1', align: 'left', spaceBefore: 4 } } }
    expect(first(doc).attrs).toMatchObject(a)
    const change = first(doc).firstChild!.marks.find(m => m.type.name === 'format_change')!
    expect(change.attrs).toMatchObject({ ...revision, before: [{ type: 'bold' }, { type: 'run_off', attrs: { props: ['italic'] } }] })
    expect(doc.firstChild!.lastChild!.firstChild!.attrs.revision).toEqual({ ...revision, type: 'insert' })
    const second = await roundtrip(doc); expect(first(second).attrs).toMatchObject(a); expect(first(second).firstChild!.marks.map(m => m.toJSON())).toEqual(first(doc).firstChild!.marks.map(m => m.toJSON())); expect(second.firstChild!.lastChild!.firstChild!.attrs.revision).toEqual({ ...revision, type: 'insert' })
  })
  it('exports tracked insert paragraph marks and deleted rows with numeric revision IDs', async () => {
    const doc = createDocument([p('split', { markRevision: { ...revision, type: 'insert' } }), n('table', {}, [n('table_row', { revision: { ...revision, type: 'delete' } }, [n('table_cell', {}, [p()])])])])
    const second = await roundtrip(doc); expect(first(second).attrs.markRevision).toEqual({ ...revision, type: 'insert' }); expect(second.firstChild!.lastChild!.firstChild!.attrs.revision.type).toBe('delete')
  })
  it('preserves explicit off overrides, style off values, and baseline without emitting a positive mark', async () => {
    const doc = await fixture('<w:p><w:r><w:rPr><w:b w:val="0"/><w:i w:val="false"/><w:caps w:val="off"/><w:smallCaps w:val="0"/><w:strike w:val="false"/><w:dstrike w:val="0"/><w:vanish w:val="0"/><w:u w:val="none"/><w:vertAlign w:val="baseline"/></w:rPr><w:t>normal</w:t></w:r></w:p>', { 'word/styles.xml': `<w:styles ${NS}><w:style w:type="character" w:styleId="Off"><w:name w:val="Off"/><w:rPr><w:b w:val="0"/><w:i w:val="0"/><w:u w:val="none"/><w:vertAlign w:val="baseline"/></w:rPr></w:style></w:styles>` })
    const off = first(doc).firstChild!.marks.find(m => m.type.name === 'run_off')!
    expect(new Set(off.attrs.props)).toEqual(new Set(['bold', 'italic', 'caps', 'small_caps', 'strike', 'hidden', 'underline', 'vert_align']))
    expect(first(doc).firstChild!.marks.some(m => m.type.name === 'vert_align')).toBe(false)
    const second = await roundtrip(doc); expect(first(second).firstChild!.marks.map(m => m.toJSON())).toEqual(first(doc).firstChild!.marks.map(m => m.toJSON()))
    expect(second.attrs.styles.styles.find((s: { id: string }) => s.id === 'Off').run).toMatchObject({ bold: false, italic: false, underline: 'none', vertAlign: 'baseline' })
  })
  it('positive formatting wins over an explicit off for the same property', async () => {
    const doc = createDocument([n('paragraph', {}, [schema.text('bold', [mark('run_off', { props: ['bold', 'underline', 'strike'] }), mark('bold'), mark('underline'), mark('strike', { double: true })])])])
    const result = first(await roundtrip(doc)).firstChild!.marks
    expect(result.map(m => m.type.name)).toContain('bold'); expect(result.some(m => m.type.name === 'run_off')).toBe(false)
  })
  it('keeps range bookmark boundaries across paragraphs, collapsed points, and REF/PAGEREF/SEQ instructions', async () => {
    const doc = await fixture('<w:p><w:bookmarkStart w:id="7" w:name="range"/><w:r><w:t>one</w:t></w:r></w:p><w:p><w:r><w:t>two</w:t></w:r><w:bookmarkEnd w:id="7"/><w:bookmarkStart w:id="8" w:name="point"/><w:bookmarkEnd w:id="8"/><w:fldSimple w:instr="REF range \\h"><w:r><w:t>one two</w:t></w:r></w:fldSimple><w:fldSimple w:instr="PAGEREF range \\h"><w:r><w:t>2</w:t></w:r></w:fldSimple><w:fldSimple w:instr="SEQ Figure \\* ARABIC"><w:r><w:t>3</w:t></w:r></w:fldSimple></w:p>')
    expect(first(doc).firstChild!.attrs).toMatchObject({ name: 'range', kind: 'start' }); expect(doc.firstChild!.lastChild!.child(1).attrs.kind).toBe('end'); expect(doc.firstChild!.lastChild!.child(2).attrs.kind).toBe('point')
    const second = await roundtrip(doc); expect(first(second).firstChild!.attrs.kind).toBe('start'); expect(second.firstChild!.lastChild!.child(1).attrs).toEqual(doc.firstChild!.lastChild!.child(1).attrs)
    for (const i of [3, 4, 5]) expect(second.firstChild!.lastChild!.child(i).attrs).toEqual(doc.firstChild!.lastChild!.child(i).attrs)
  })
  it('HTML renders off overrides/revision metadata while Markdown and TXT ignore those marks', () => {
    const doc = createDocument([n('paragraph', {}, [schema.text('visible', [mark('run_off', { props: ['bold', 'caps', 'hidden', 'vert_align'] }), mark('format_change', { ...revision, before: [{ type: 'italic' }] })])])])
    const html = exportHtml(doc); expect(html).toContain('font-weight:normal'); expect(html).toContain('text-transform:none'); expect(html).toContain('vertical-align:baseline'); expect(html).toContain('data-format-change='); expect(html).toContain('data-run-off='); expect(exportMarkdown(doc)).toBe('visible\n'); expect(exportText(doc)).toBe('visible')
  })
})

describe('editable chart parts and data workbooks', () => {
  it.each(['column', 'bar', 'line', 'pie', 'area', 'scatter'])('exports %s with all series, cached data, axes, title, legend and editable XLSX', async chartType => {
    const a = { chartType, title: 'Sales & costs', categories: chartType === 'scatter' ? ['1', '2', '3'] : ['A', 'B & C', 'D'], series: [{ name: 'Revenue', values: [1, 4, -2] }, { name: 'Costs', values: [3.5, 0, 2] }], legend: true, width: 300, height: 200 }
    const bytes = await exportDocx(createDocument([n('paragraph', {}, [n('chart', a)])])), zip = await assertPackage(bytes)
    const chart = parse(await zip.file('word/charts/chart1.xml')!.async('string'))
    expect(all(chart, 'ser')).toHaveLength(2); expect(all(chart, 'externalData')[0].attrs.id).toBe('rId1'); expect(all(chart, 'catAx').length + all(chart, 'valAx').length).toBe(chartType === 'pie' ? 0 : 2)
    const workbook = await JSZip.loadAsync(await zip.file('word/embeddings/Microsoft_Excel_Worksheet1.xlsx')!.async('uint8array')), sheet = parse(await workbook.file('xl/worksheets/sheet1.xml')!.async('string'))
    expect(all(sheet, 'row')).toHaveLength(4); expect(all(sheet, 'c').find(c => c.attrs.r === 'C2')?.children.map(txt).join('')).toBe('3.5')
    const result = first(await importDocx(bytes)).firstChild!; expect(result.type.name).toBe('chart'); expect(result.attrs).toMatchObject(a)
  })
  it('reads hand-written Word cached series sorted by index, including literal caches', async () => {
    const chart = '<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><c:chart><c:title><c:tx><c:rich><a:p><a:r><a:t>Totals</a:t></a:r></a:p></c:rich></c:tx></c:title><c:plotArea><c:barChart><c:barDir val="bar"/><c:ser><c:idx val="0"/><c:order val="0"/><c:tx><c:v>First</c:v></c:tx><c:cat><c:strLit><c:ptCount val="2"/><c:pt idx="1"><c:v>B</c:v></c:pt><c:pt idx="0"><c:v>A</c:v></c:pt></c:strLit></c:cat><c:val><c:numLit><c:ptCount val="2"/><c:pt idx="1"><c:v>5</c:v></c:pt><c:pt idx="0"><c:v>2</c:v></c:pt></c:numLit></c:val></c:ser><c:ser><c:tx><c:v>Second</c:v></c:tx><c:val><c:numLit><c:ptCount val="2"/><c:pt idx="0"><c:v>7</c:v></c:pt><c:pt idx="1"><c:v>8</c:v></c:pt></c:numLit></c:val></c:ser></c:barChart></c:plotArea></c:chart></c:chartSpace>'
    const doc = await fixture('<w:p><w:r><w:drawing><wp:inline><wp:extent cx="3810000" cy="2540000"/><a:graphic><a:graphicData><c:chart r:id="rId1"/></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>', { 'word/charts/chart1.xml': chart, 'word/_rels/document.xml.rels': '<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="charts/chart1.xml"/></Relationships>' })
    expect(first(doc).firstChild!.attrs).toMatchObject({ chartType: 'bar', title: 'Totals', categories: ['A', 'B'], series: [{ name: 'First', values: [2, 5] }, { name: 'Second', values: [7, 8] }], legend: false })
    expect(readChart(parse('<c:chartSpace><c:chart/></c:chartSpace>'))).toBeNull()
    expect(first(await roundtrip(doc)).firstChild!.attrs).toMatchObject(first(doc).firstChild!.attrs)
  })
  it('links charts from independent header/footer stories and gives each its own workbook', async () => {
    const chart = n('paragraph', {}, [n('chart', { categories: ['x'], series: [{ name: 'y', values: [2] }] })])
    const doc = schema.nodes.doc.create(docAttrs(createDocument()), [n('section', { ...defaultSectionAttrs(), headers: { default: [chart.toJSON()] }, footers: { default: [chart.toJSON()] } }, [chart])])
    const zip = await assertPackage(await exportDocx(doc)); expect(Object.keys(zip.files).filter(p => /^word\/embeddings\/.*xlsx$/.test(p))).toHaveLength(3)
    expect(Object.keys(zip.files).filter(p => /^word\/charts\/chart\d+.xml$/.test(p))).toHaveLength(3)
  })
  it('imports workbook-backed charts even when Word omits the series/category caches', async () => {
    const a = { title: 'Workbook source', categories: ['A & B', 'C'], series: [{ name: 'First', values: [1, 2] }, { name: 'Second', values: [-1, 4.5] }] }
    const zip = await JSZip.loadAsync(await exportDocx(createDocument([n('paragraph', {}, [n('chart', a)])])))
    const source = await zip.file('word/charts/chart1.xml')!.async('string')
    zip.file('word/charts/chart1.xml', source.replace(/<c:(numCache|strCache)>[\s\S]*?<\/c:\1>/g, ''))
    const workbook = await JSZip.loadAsync(await zip.file('word/embeddings/Microsoft_Excel_Worksheet1.xlsx')!.async('uint8array'))
    const sheet = await workbook.file('xl/worksheets/sheet1.xml')!.async('string')
    workbook.file('xl/worksheets/sheet1.xml', sheet.replace(/<c r="A2" t="inlineStr">[\s\S]*?<\/c>/, '<c r="A2" t="s"><v>0</v></c>'))
    workbook.file('xl/sharedStrings.xml', '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>A &amp; B</t></si></sst>')
    workbook.file('xl/_rels/workbook.xml.rels', (await workbook.file('xl/_rels/workbook.xml.rels')!.async('string')).replace('</Relationships>', '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>'))
    workbook.file('[Content_Types].xml', (await workbook.file('[Content_Types].xml')!.async('string')).replace('</Types>', '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>'))
    zip.file('word/embeddings/Microsoft_Excel_Worksheet1.xlsx', await workbook.generateAsync({ type: 'uint8array' }))
    const bytes = await zip.generateAsync({ type: 'uint8array' }); await assertPackage(bytes)
    expect(first(await importDocx(bytes)).firstChild!.attrs).toMatchObject(a)
  })
  it('reads sparse caches by declared point count without mistaking axis titles for the chart title', () => {
    const chart = readChart(parse('<c:chartSpace><c:chart><c:plotArea><c:lineChart><c:ser><c:tx><c:v>S</c:v></c:tx><c:val><c:numRef><c:numCache><c:ptCount val="4"/><c:pt idx="1"><c:v>2</c:v></c:pt><c:pt idx="bad"><c:v>99</c:v></c:pt></c:numCache></c:numRef></c:val></c:ser></c:lineChart><c:valAx><c:title><c:tx><c:rich><a:p><a:r><a:t>Axis only</a:t></a:r></a:p></c:rich></c:tx></c:title></c:valAx></c:plotArea></c:chart></c:chartSpace>'))
    expect(chart?.title).toBe(''); expect(chart?.series).toEqual([{ name: 'S', values: [0, 2, 0, 0] }])
  })
})

describe('DrawingML shapes and floating geometry', () => {
  it.each(['rect', 'roundRect', 'ellipse', 'line', 'arrow', 'triangle', 'textBox'])('round trips editable %s shapes, fill, stroke, text and rotation', async kind => {
    const a = { kind, width: 123, height: 45, rotation: 32.5, fill: '#abcdef', stroke: '#123456', strokeWidth: 2.5, text: 'Hello & shape\nSecond line' }
    const bytes = await exportDocx(createDocument([n('paragraph', {}, [n('shape', a)])])), zip = await JSZip.loadAsync(bytes), source = await zip.file('word/document.xml')!.async('string')
    expect(source).toContain('<wps:wsp>'); expect(source).not.toContain('<w:pict>'); expect(source).toContain('<a:prstGeom'); expect(first(await importDocx(bytes)).firstChild!.attrs).toMatchObject(a)
  })
  it.each(['square', 'tight', 'through', 'topBottom', 'behind', 'inFront'])('round trips %s anchors, align/offset, distances, and wrapping polygons for images and shapes', async wrap => {
    const position = { h: { relative: 'page', offset: 36 }, v: { relative: 'margin', offset: 0, align: 'bottom' }, behindText: true, ...(['tight', 'through'].includes(wrap) ? { wrapPolygon: { edited: '1', points: [{ kind: 'start', x: 0, y: 0 }, { kind: 'lineTo', x: 100, y: 0 }, { kind: 'lineTo', x: 100, y: 100 }, { kind: 'lineTo', x: 0, y: 0 }] } } : {}) }
    const geometry = { wrap, position, distance: { top: 2, right: 4, bottom: 6, left: 8 } }
    const doc = createDocument([n('paragraph', {}, [n('image', { ...geometry, src: 'data:image/png;base64,AA==', width: 30, height: 20 }), n('shape', geometry)])])
    const result = first(await roundtrip(doc)); for (const i of [0, 1]) expect(result.child(i).attrs).toMatchObject({ ...geometry, wrap: wrap === 'inFront' ? 'behind' : wrap })
  })
  it('imports hand-written wp anchor positioning, true behindDoc and inline distances', async () => {
    const d = await fixture('<w:p><w:r><w:drawing><wp:anchor behindDoc="true" distT="12700" distB="25400" distL="38100" distR="50800"><wp:positionH relativeFrom="character"><wp:align>right</wp:align></wp:positionH><wp:positionV relativeFrom="line"><wp:posOffset>-127000</wp:posOffset></wp:positionV><wp:extent cx="1270000" cy="635000"/><wp:wrapNone/><a:graphic><a:graphicData><wps:wsp><wps:cNvSpPr txBox="1"/><wps:spPr><a:xfrm rot="5400000"/><a:prstGeom prst="rect"/><a:noFill/><a:ln w="25400"><a:noFill/></a:ln></wps:spPr><wps:txbx><w:txbxContent><w:p><w:r><w:t>Box</w:t></w:r></w:p></w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p>')
    expect(first(d).firstChild!.attrs).toMatchObject({ kind: 'textBox', fill: 'none', stroke: 'none', strokeWidth: 2, rotation: 90, text: 'Box', position: { h: { relative: 'character', offset: 0, align: 'right' }, v: { relative: 'line', offset: -10 }, behindText: true }, distance: { top: 1, bottom: 2, left: 3, right: 4 } })
    expect(first(await roundtrip(d)).firstChild!.attrs).toMatchObject(first(d).firstChild!.attrs)
  })
  it.each([['rect', 'rect'], ['oval', 'ellipse'], ['roundrect', 'roundRect'], ['line', 'line'], ['shape', 'textBox']])('imports legacy v:%s', async (vml, kind) => {
    const d = await fixture(`<w:p><w:r><w:pict><v:${vml} style="width:81pt;height:42pt;rotation:15" fillcolor="#aabbcc" strokecolor="#334455" strokeweight="2pt"><v:textbox><w:txbxContent><w:p><w:r><w:t>Legacy</w:t></w:r></w:p></w:txbxContent></v:textbox></v:${vml}></w:pict></w:r></w:p>`)
    expect(first(d).firstChild!.attrs).toMatchObject({ kind, width: 81, height: 42, rotation: 15, fill: '#aabbcc', stroke: '#334455', strokeWidth: 2, text: 'Legacy' }); expect(first(await roundtrip(d)).firstChild!.attrs.kind).toBe(kind)
  })
  it('uses an AlternateContent picture fallback only when the chart choice cannot be parsed', async () => {
    const body = '<w:p><mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice Requires="c"><w:r><w:drawing><a:graphic><a:graphicData><c:chart r:id="rIdChart"/></a:graphicData></a:graphic></w:drawing></w:r></mc:Choice><mc:Fallback><w:r><w:pict><v:rect style="width:10pt;height:10pt"><v:imagedata r:id="rIdPicture"/></v:rect></w:pict></w:r></mc:Fallback></mc:AlternateContent></w:p>'
    const parts = { 'word/media/fallback.png': 'picture bytes', 'word/_rels/document.xml.rels': '<Relationships><Relationship Id="rIdChart" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="charts/chart1.xml"/><Relationship Id="rIdPicture" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/fallback.png"/></Relationships>' }
    const d = await fixture(body, parts)
    expect(first(d).firstChild!.type.name).toBe('image'); expect(first(d).firstChild!.attrs.src).toMatch(/^data:image\/png;base64,/)
    const good = await fixture(body, { ...parts, 'word/charts/chart1.xml': '<c:chartSpace><c:chart><c:plotArea><c:pieChart><c:ser><c:tx><c:v>S</c:v></c:tx></c:ser></c:pieChart></c:plotArea></c:chart></c:chartSpace>' })
    expect(first(good).childCount).toBe(1); expect(first(good).firstChild!.type.name).toBe('chart')
  })
})

describe('structured OMML equations', () => {
  const formulas = [
    ['fractions', String.raw`\frac{a+1}{b} + \sfrac{x}{y} + \lfrac{1}{2} + \binom{n}{k}`, ['f']],
    ['scripts', String.raw`x^2 + x_i + x_i^{j+1}`, ['sSup', 'sSub', 'sSubSup']],
    ['radicals', String.raw`\sqrt{x} + \sqrt[3]{a+b}`, ['rad']],
    ['n-ary', String.raw`\sum\limits_{i=1}^{n}{x_i} + \prod_{k=0}^{m}{a} + \int_{0}^{1}{x} + \iint{f} + \oint{g}`, ['nary']],
    ['delimiters', String.raw`\left\{ \frac{x}{y} \middle| z \right\} + \left\langle a \right\rangle`, ['d']],
    ['matrices', String.raw`\begin{pmatrix}a & b \\ c & d\end{pmatrix}`, ['m', 'mr', 'd']],
    ['equation arrays', String.raw`\begin{aligned}x=1 \\ y=2\end{aligned}`, ['eqArr']],
    ['accents', String.raw`\hat{x} + \bar{y} + \vec{v} + \dot{x} + \ddot{z} + \tilde{a} + \underline{q}`, ['acc', 'bar']],
    ['functions and limits', String.raw`\sin{x} + \log{y} + \lim_{x\to 0}{\frac{\sin{x}}{x}}`, ['func', 'limLow']],
    ['braces boxes text', String.raw`\overbrace{a+b}^{n} + \underbrace{c+d}_{k} + \boxed{\text{some text}} + \overset{a}{b} + \underset{c}{d}`, ['groupChr', 'borderBox', 'limUpp', 'limLow']],
    ['Greek and math symbols', String.raw`\alpha + \Gamma \times \beta \le \infty + \partial x \ne \Omega`, ['r']]
  ] as const
  it.each(formulas)('round trips %s as structured OMML (inline and display)', async (_label, latex, elements) => {
    for (const display of [false, true]) {
      const bytes = await exportDocx(createDocument([n('paragraph', {}, [n('equation', { latex, display })])])), zip = await JSZip.loadAsync(bytes), source = await zip.file('word/document.xml')!.async('string'), tree = parse(source)
      for (const element of elements) expect(all(tree, element).length, element).toBeGreaterThan(0)
      expect(all(tree, 'oMathPara').length).toBe(display ? 1 : 0)
      const imported = first(await importDocx(bytes)).firstChild!
      expect(imported.attrs.display).toBe(display); expect(imported.attrs.latex).not.toBe('')
      // Canonical LaTeX may add explicit braces/limits, but a second cycle is stable.
      const twice = first(await roundtrip(createDocument([n('paragraph', {}, [imported])]))).firstChild!
      expect(twice.attrs.latex).toBe(imported.attrs.latex)
    }
  })
  it('imports hand-written Word fractions, scripts, radicals, sum limits, text and display wrapper', async () => {
    const source = '<m:oMathPara><m:oMath><m:f><m:fPr><m:type m:val="skw"/></m:fPr><m:num><m:r><m:t>1</m:t></m:r></m:num><m:den><m:r><m:t>2</m:t></m:r></m:den></m:f><m:sSubSup><m:e><m:r><m:t>x</m:t></m:r></m:e><m:sub><m:r><m:t>i</m:t></m:r></m:sub><m:sup><m:r><m:t>2</m:t></m:r></m:sup></m:sSubSup><m:rad><m:radPr><m:degHide m:val="0"/></m:radPr><m:deg><m:r><m:t>3</m:t></m:r></m:deg><m:e><m:r><m:t>α</m:t></m:r></m:e></m:rad><m:nary><m:naryPr><m:chr m:val="∑"/><m:limLoc m:val="undOvr"/></m:naryPr><m:sub><m:r><m:t>i=1</m:t></m:r></m:sub><m:sup><m:r><m:t>n</m:t></m:r></m:sup><m:e><m:r><m:rPr><m:nor/></m:rPr><m:t>term</m:t></m:r></m:e></m:nary></m:oMath></m:oMathPara>'
    const d = await fixture('<w:p>' + source + '</w:p>'), equation = first(d).firstChild!
    expect(equation.attrs.display).toBe(true); expect(equation.attrs.latex).toContain(String.raw`\sfrac{1}{2}`); expect(equation.attrs.latex).toContain(String.raw`{x}_{i}^{2}`); expect(equation.attrs.latex).toContain(String.raw`\sqrt[3]{\alpha `); expect(equation.attrs.latex).toContain(String.raw`\sum\limits_{i=1}^{n}{\text{term}}`)
    expect(first(await roundtrip(d)).firstChild!.attrs).toEqual(equation.attrs)
  })
  it('escapes text/unknown commands without evaluating them or producing malformed XML', () => {
    const source = latexToOmml(String.raw`\text{a & b < c} + \unknown{x}`)
    assertXmlStructure(wrap('p', source)); expect(source).toContain('&amp;'); expect(source).toContain('&lt;'); expect(ommlToLatex(child(parse(source), 'oMath'))).toContain('unknown')
  })
  it('attaches unbraced scripts to n-ary/function arguments, not the entire operator', () => {
    const tree = parse(latexToOmml(String.raw`\sum_{i=1}^n x_i + \sin x^2`))
    expect(all(child(all(tree, 'nary')[0], 'e'), 'sSub')).toHaveLength(1)
    expect(all(child(all(tree, 'func')[0], 'e'), 'sSup')).toHaveLength(1)
  })
})

describe('package validator regression guards', () => {
  it.each(['pPr', 'rPr', 'sectPr', 'tblPr', 'tcPr', 'trPr'])('rejects out-of-order %s children', container => {
    const bad: Record<string, string> = { pPr: '<w:jc/><w:pStyle/>', rPr: '<w:u/><w:b/>', sectPr: '<w:cols/><w:pgMar/>', tblPr: '<w:tblLayout/><w:tblStyle/>', tcPr: '<w:vAlign/><w:gridSpan/>', trPr: '<w:tblHeader/><w:cantSplit/>' }
    expect(() => assertXmlStructure(`<w:${container} ${NS}>${bad[container]}</w:${container}>`)).toThrow(/out of order/)
  })
  it('rejects missing required attributes, dangling references, and absent relationship targets', async () => {
    expect(() => assertXmlStructure(`<w:ins ${NS} w:id="1"/>`)).toThrow(/author/)
    const zip = new JSZip(); zip.file('word/document.xml', wrap('document', '<w:hyperlink r:id="absent"/>')); zip.file('[Content_Types].xml', '<Types/>')
    await expect(assertPackage(await zip.generateAsync({ type: 'uint8array' }))).rejects.toThrow(/dangling/)
    zip.file('word/_rels/document.xml.rels', '<Relationships><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="missing.xml"/></Relationships>')
    await expect(assertPackage(await zip.generateAsync({ type: 'uint8array' }))).rejects.toThrow(/missing target/)
  })
})
