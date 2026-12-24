import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import type { Node } from 'prosemirror-model'
import { importDocx } from './import'
import { exportDocx } from './export'

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"'
const style = (id: string, name: string, pPr = '', basedOn = 'Normal') => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="${basedOn}"/><w:pPr>${pPr}</w:pPr></w:style>`
const num = (id: string, ilvl?: number) => `<w:numPr>${ilvl === undefined ? '' : `<w:ilvl w:val="${ilvl}"/>`}<w:numId w:val="${id}"/></w:numPr>`
const lvl = (i: number, text: string, extra = '', format = 'decimal') => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${format}"/>${extra}<w:lvlText w:val="${text}"/><w:pPr><w:ind w:left="${360 * (i + 1)}" w:hanging="360"/></w:pPr></w:lvl>`
const p = (text: string, pPr = '') => `<w:p><w:pPr>${pPr}</w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`
const styled = (id: string) => `<w:pStyle w:val="${id}"/>`

async function word(body: string): Promise<Node> {
  const zip = new JSZip()
  const rel = (id: string, type: string) => `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${type}.xml"/>`
  zip.file('_rels/.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
  zip.file('word/_rels/document.xml.rels', `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rel('r1', 'styles')}${rel('r2', 'numbering')}</Relationships>`)
  zip.file('word/styles.xml', `<w:styles ${NS}><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>${style('Heading1', 'heading 1', num('1'))}${style('Heading2', 'heading 2', num('1', 1))}${style('Sub', 'Sub', '<w:ind w:left="1440"/>', 'Heading2')}${style('ListBullet', 'List Bullet', num('2'))}</w:styles>`)
  zip.file('word/numbering.xml', `<w:numbering ${NS}><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="multilevel"/>${lvl(0, '%1', styled('Heading1'))}${lvl(1, '%1.%2', styled('Heading2'))}</w:abstractNum><w:abstractNum w:abstractNumId="1">${lvl(0, '\uf0b7', '', 'bullet').replace('</w:lvl>', '<w:rPr><w:rFonts w:ascii="Symbol" w:hAnsi="Symbol"/></w:rPr></w:lvl>')}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num><w:num w:numId="3"><w:abstractNumId w:val="0"/></w:num></w:numbering>`)
  zip.file('word/theme/theme1.xml', `<a:theme ${NS}><a:themeElements><a:clrScheme name="t"><a:accent1><a:srgbClr val="AABBCC"/></a:accent1></a:clrScheme></a:themeElements></a:theme>`)
  zip.file('word/document.xml', `<w:document ${NS}><w:body>${body}<w:sectPr/></w:body></w:document>`)
  return importDocx(await zip.generateAsync({ type: 'uint8array' }))
}
const paragraphs = (doc: Node) => { const out: Record<string, unknown>[] = []; doc.descendants(n => { if (n.type.name === 'paragraph') out.push({ text: n.textContent, numId: n.attrs.numId, level: n.attrs.numLevel, left: n.attrs.indentLeft }) }); return out }

describe('lists that come from styles', () => {
  const body = p('One', styled('Heading1')) + p('Deep', styled('Heading2')) + p('Sub', styled('Sub')) + p('Bare', styled('Heading1') + num('0')) + p('Dot', styled('ListBullet')) + p('Same list', num('3', 1)) + p('Plain')
  const expected = [
    { text: 'One', numId: '1', level: 0, left: null }, { text: 'Deep', numId: '1', level: 1, left: null }, { text: 'Sub', numId: '1', level: 1, left: 72 },
    { text: 'Bare', numId: null, level: 0, left: null }, { text: 'Dot', numId: '2', level: 0, left: null }, { text: 'Same list', numId: '1', level: 1, left: null }, { text: 'Plain', numId: null, level: 0, left: null }
  ]
  it('numbers the paragraphs and keeps that through a save', async () => {
    const doc = await word(body)
    expect(paragraphs(doc)).toEqual(expected)
    expect(doc.attrs.numbering.find((n: { id: string }) => n.id === '2').levels[0]).toMatchObject({ format: 'bullet', text: '•' })
    const saved = await exportDocx(doc), xml = await (await JSZip.loadAsync(saved)).file('word/document.xml')!.async('string')
    expect(xml.match(/<w:numId w:val="0"\/>/g)).toHaveLength(1) // the heading without a number
    expect(paragraphs(await importDocx(saved))).toEqual(expected)
  })
})

describe('tables of contents', () => {
  it('reads the number, text, page and target of each entry', async () => {
    const field = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`, t = (s: string) => `<w:r><w:t>${s}</w:t></w:r>`, tab = '<w:r><w:tab/></w:r>', instr = (s: string) => `<w:r><w:instrText xml:space="preserve"> ${s} </w:instrText></w:r>`
    const doc = await word(`<w:p><w:pPr>${styled('TOC1')}</w:pPr>${field('begin')}${instr('TOC \\o "1-3"')}${field('separate')}${t('1')}${tab}${t('Costs in 2026')}${tab}${field('begin')}${instr('PAGEREF _Toc1 \\h')}${field('separate')}${t('7')}${field('end')}${field('end')}</w:p><w:p><w:pPr>${styled('Heading1')}</w:pPr><w:bookmarkStart w:id="1" w:name="_Toc1"/>${t('Costs in 2026')}<w:bookmarkEnd w:id="1"/></w:p>`)
    let toc: Node | null = null, heading = ''
    doc.descendants(n => { if (n.type.name === 'toc') toc = n; if (n.attrs.styleId === 'Heading1') heading = n.attrs.id })
    expect(toc!.attrs.entries).toEqual([{ text: '1\tCosts in 2026', level: 1, page: 7, target: heading }])
  })
})

describe('shapes', () => {
  it('takes fill and outline from the shape style', async () => {
    const doc = await word('<w:p><w:r><w:drawing><wp:inline><wp:extent cx="1270000" cy="635000"/><a:graphic><a:graphicData uri="x"><wps:wsp><wps:cNvSpPr/><wps:spPr><a:prstGeom prst="rect"/></wps:spPr><wps:style><a:lnRef idx="1"><a:srgbClr val="112233"/></a:lnRef><a:fillRef idx="1"><a:schemeClr val="accent1"/></a:fillRef></wps:style></wps:wsp></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>')
    let shape: Node | null = null
    doc.descendants(n => { if (n.type.name === 'shape') shape = n })
    expect(String(shape!.attrs.fill).toLowerCase()).toBe('#aabbcc'); expect(shape!.attrs.stroke).toBe('#112233')
  })
})
