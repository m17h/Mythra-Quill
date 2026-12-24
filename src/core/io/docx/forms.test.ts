import { describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import type { Node as PMNode } from 'prosemirror-model'
import { schema } from '../../model/schema'
import { createDocument, docAttrs, plainText } from '../../model/document'
import { createControl, listControls } from '../../commands/contentControls'
import { controlText } from '../../model/controls'
import { exportDocx, assertPackage } from './package.test-utils'
import { importDocx } from './import'
import { wrap } from './xml'

async function fixture(body: string, parts: Record<string, string> = {}) {
  const zip = new JSZip(); zip.file('word/document.xml', wrap('document', '<w:body>' + body + '</w:body>'))
  for (const [path, source] of Object.entries(parts)) zip.file(path, source)
  return importDocx(await zip.generateAsync({ type: 'uint8array' }))
}
const part = async (bytes: Uint8Array, name: string) => (await (await JSZip.loadAsync(bytes)).file(name)?.async('string')) ?? ''
const fields = (doc: PMNode) => { const out: string[] = []; doc.descendants(n => { if (n.type.name === 'field') out.push(n.attrs.instruction) }); return out }
const withSettings = (doc: PMNode, patch: object) => doc.type.create({ ...doc.attrs, settings: { ...docAttrs(doc).settings, ...patch } }, doc.content)

describe('content controls in .docx', () => {
  it('writes what Word writes and reads it back unchanged', async () => {
    const controls = [
      createControl('text', { title: 'Name', tag: 'name', placeholder: 'Your name' }), createControl('text', { value: 'A <b>\nB', multiLine: true, locked: true }),
      createControl('checkbox', { title: 'Agree', value: true }), createControl('dropdown', { items: [{ text: 'Red', value: 'r' }, { text: 'Blue', value: 'b' }], value: 'Blue', contentLocked: true }),
      createControl('combo', { items: [{ text: 'One', value: '1' }], value: 'Own', locked: true, contentLocked: true }), createControl('date', { dateFormat: 'd MMMM yyyy', value: '2026-12-24' })
    ].map((c, i) => c.type.create({ ...c.attrs, id: String(100 + i) }, null, i === 1 ? [schema.marks.bold.create()] : []))
    const doc = createDocument([schema.nodes.paragraph.create({}, controls)])
    const bytes = await exportDocx(doc)
    await assertPackage(bytes)
    const xml = await part(bytes, 'word/document.xml')
    expect(xml).toContain('<w:showingPlcHdr/><w:text/>'); expect(xml).toContain('<w14:checked w14:val="1"/>'); expect(xml).toContain('w:fullDate="2026-12-24T00:00:00Z"'); expect(xml).toContain('24 December 2026')
    expect(await part(bytes, 'word/glossary/document.xml')).toContain('Your name')
    const back = listControls(await importDocx(bytes))
    expect(back.map(c => c.attrs)).toEqual(controls.map(c => c.attrs))
    expect(back[1].node.marks.map(m => m.type.name)).toEqual(['bold']); expect(back[0].node.marks).toHaveLength(0)
  })
  it('imports block and cell controls into their paragraph, as Word saves them', async () => {
    const doc = await fixture(`<w:sdt><w:sdtPr><w:alias w:val="Agree"/><w:id w:val="964544160"/><w14:checkbox><w14:checked w14:val="1"/></w14:checkbox></w:sdtPr><w:sdtContent><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="MS Gothic"/></w:rPr><w:t>☒</w:t></w:r></w:p></w:sdtContent></w:sdt>
      <w:tbl><w:tblGrid><w:gridCol w:w="4788"/><w:gridCol w:w="4788"/></w:tblGrid><w:tr><w:sdt><w:sdtPr><w:id w:val="5"/><w:text/></w:sdtPr><w:sdtContent><w:tc><w:p><w:r><w:t>In cell</w:t></w:r></w:p></w:tc></w:sdtContent></w:sdt><w:tc><w:p><w:r><w:t>plain</w:t></w:r></w:p></w:tc></w:tr>
      <w:sdt><w:sdtPr><w:id w:val="6"/></w:sdtPr><w:sdtContent><w:tr><w:tc><w:p><w:r><w:t>wrapped row</w:t></w:r></w:p></w:tc><w:sdt><w:sdtPr/><w:sdtContent><w:tc><w:p><w:r><w:t>rich cell</w:t></w:r></w:p></w:tc></w:sdtContent></w:sdt></w:tr></w:sdtContent></w:sdt></w:tbl><w:p/>`)
    expect(listControls(doc).map(c => [c.attrs.controlType, controlText(c.attrs)])).toEqual([['checkbox', '☒'], ['text', 'In cell']])
    expect(doc.firstChild!.firstChild!.attrs.align).toBe('center'); expect(listControls(doc)[0].node.marks).toHaveLength(0)
    expect(plainText(doc)).toBe('☒\nIn cell\nplain\nwrapped row\nrich cell\n')
  })
  it('keeps the content of rich text, group and multi-paragraph controls, and section breaks inside them', async () => {
    const doc = await fixture(`<w:sdt><w:sdtPr><w:docPartObj/></w:sdtPr><w:sdtContent><w:p><w:r><w:t>Cover</w:t></w:r></w:p><w:p><w:pPr><w:sectPr><w:pgSz w:w="10000" w:h="10000"/></w:sectPr></w:pPr></w:p></w:sdtContent></w:sdt>
      <w:p><w:sdt><w:sdtPr/><w:sdtContent><w:r><w:rPr><w:b/></w:rPr><w:t>Rich </w:t></w:r><w:sdt><w:sdtPr><w:text/></w:sdtPr><w:sdtContent><w:r><w:t>inner</w:t></w:r></w:sdtContent></w:sdt></w:sdtContent></w:sdt></w:p>
      <w:sdt><w:sdtPr><w:text w:multiLine="1"/></w:sdtPr><w:sdtContent><w:p><w:r><w:t>a</w:t></w:r></w:p><w:p><w:r><w:t>b</w:t></w:r></w:p></w:sdtContent></w:sdt>`)
    expect(plainText(doc)).toBe('Cover\n\nRich inner\na\nb'); expect(doc.childCount).toBe(2); expect(listControls(doc)).toHaveLength(1)
  })
  it('imports legacy form fields', async () => {
    const field = (data: string, code: string, result = '') => `<w:p><w:r><w:fldChar w:fldCharType="begin"><w:ffData><w:name w:val="F"/><w:enabled/>${data}</w:ffData></w:fldChar></w:r><w:r><w:instrText xml:space="preserve"> </w:instrText></w:r><w:bookmarkStart w:id="0" w:name="F"/><w:r><w:instrText>${code} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${result ? `<w:r><w:rPr><w:i/></w:rPr><w:t>${result}</w:t></w:r>` : ''}<w:r><w:fldChar w:fldCharType="end"/></w:r><w:bookmarkEnd w:id="0"/></w:p>`
    const doc = await fixture(field('<w:textInput/>', 'FORMTEXT', 'legacy') + field('<w:textInput/>', 'FORMTEXT', '\u2002\u2002\u2002\u2002\u2002') + field('<w:checkBox><w:sizeAuto/><w:default w:val="0"/><w:checked/></w:checkBox>', 'FORMCHECKBOX') + field('<w:checkBox><w:default w:val="0"/></w:checkBox>', 'FORMCHECKBOX')
      + field('<w:ddList><w:result w:val="1"/><w:listEntry w:val="Aa"/><w:listEntry w:val="Bb"/></w:ddList>', 'FORMDROPDOWN') + field('<w:textInput><w:type w:val="calculated"/></w:textInput>', 'FORMTEXT', '42'))
    expect(listControls(doc).map(c => [c.attrs.controlType, controlText(c.attrs), c.attrs.title])).toEqual([['text', 'legacy', 'F'], ['text', '', 'F'], ['checkbox', '☒', 'F'], ['checkbox', '☐', 'F'], ['dropdown', 'Bb', 'F']])
    expect(listControls(doc)[0].node.marks[0].type.name).toBe('italic'); expect(plainText(doc)).toContain('42')
  })
})

describe('merge fields in .docx', () => {
  const word = `<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> IF </w:instrText></w:r><w:fldSimple w:instr=" MERGEFIELD City "><w:r><w:instrText>Paris</w:instrText></w:r></w:fldSimple><w:r><w:instrText xml:space="preserve"> = "Paris" "yes" "no" </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>yes</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>
    <w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> SKIPIF </w:instrText></w:r><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> MERGEFIELD City </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:instrText>Paris</w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r><w:r><w:instrText xml:space="preserve"> = "X"</w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>«Skip Record If...»</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>
    <w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ADDRESSBLOCK \\f "&lt;&lt;_FIRST0_&gt;&gt;&lt;&lt;</w:instrText></w:r><w:r><w:cr/><w:instrText>_CITY_&gt;&gt;" \\l 1033</w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>«AddressBlock»</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>`
  const codes = ['IF { MERGEFIELD City } = "Paris" "yes" "no"', 'SKIPIF { MERGEFIELD City } = "X"', 'ADDRESSBLOCK \\f "<<_FIRST0_>><<\n_CITY_>>" \\l 1033']
  it('keeps nested fields and line breaks in codes, both ways', async () => {
    const tidy = (doc: PMNode) => fields(doc).map(c => c.replace(/\{\s*/g, '{ ').replace(/\s*\}/g, ' }'))
    const doc = await fixture(word)
    expect(tidy(doc)).toEqual(codes)
    const bytes = await exportDocx(doc); await assertPackage(bytes)
    expect((await part(bytes, 'word/document.xml')).match(/fldCharType="begin"/g)).toHaveLength(5)
    expect(tidy(await importDocx(bytes))).toEqual(codes)
  })
})

describe('protection in .docx', () => {
  it('round trips every mode with its password', async () => {
    for (const mode of ['readOnly', 'comments', 'trackedChanges', 'forms'] as const) {
      const protection = { mode, algorithm: 'SHA-512', hash: 'aGFzaA==', salt: 'c2FsdA==', spinCount: 100000 }
      const bytes = await exportDocx(withSettings(createDocument(), { protection })); await assertPackage(bytes)
      expect(docAttrs(await importDocx(bytes)).settings.protection).toEqual(protection)
    }
  })
  it('round trips mark as final and always open read-only', async () => {
    const bytes = await exportDocx(withSettings(createDocument(), { markedFinal: true, readOnlyRecommended: true })); await assertPackage(bytes)
    expect(await part(bytes, 'docProps/core.xml')).toContain('<cp:contentStatus>Final</cp:contentStatus>')
    expect(docAttrs(await importDocx(bytes)).settings).toMatchObject({ markedFinal: true, readOnlyRecommended: true })
    expect(docAttrs(await importDocx(await exportDocx(createDocument()))).settings.markedFinal).toBeUndefined()
  })
  it('reads the newer attribute names and ignores protection that is not enforced', async () => {
    const settings = (attrs: string) => fixture('<w:p/>', { 'word/settings.xml': wrap('settings', `<w:documentProtection ${attrs}/>`) }).then(d => docAttrs(d).settings)
    expect((await settings('w:edit="trackedChanges" w:enforcement="1" w:algorithmName="SHA-256" w:hashValue="aA==" w:saltValue="bA==" w:spinCount="5"'))).toMatchObject({ trackChanges: true, protection: { mode: 'trackedChanges', algorithm: 'SHA-256', hash: 'aA==', salt: 'bA==', spinCount: 5 } })
    expect((await settings('w:edit="readOnly" w:enforcement="0"')).protection).toBeUndefined()
  })
})
