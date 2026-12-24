import JSZip from 'jszip'
import { XMLValidator } from 'fast-xml-parser'
import { describe, expect, it } from 'vitest'
import type { Node } from 'prosemirror-model'
import { schema } from '../model/schema'
import { createDocument } from '../model/document'
import { computeListLabels } from '../model/numbering'
import { rich } from './everything.fixture'
import { importRtf } from './rtf/import'
import { exportRtf } from './rtf/export'
import { importOdt } from './odt/import'
import { exportOdt } from './odt/export'
import { exportEpub } from './epub'
import { decodeText } from './text'

/** What a reader would miss if a format dropped it. */
function facts(doc: Node) {
  const count: Record<string, number> = {}, marks = new Set<string>(), spans: string[] = [], text: string[] = []
  doc.descendants(n => {
    count[n.type.name] = (count[n.type.name] ?? 0) + 1
    for (const m of n.marks) marks.add(m.type.name)
    if (n.type.name === 'table_cell' && (n.attrs.colspan > 1 || n.attrs.rowspan > 1)) spans.push(`${n.attrs.rowspan}x${n.attrs.colspan}`)
    if (n.isTextblock) text.push(n.textContent)
  })
  const labels = [...computeListLabels(doc).values()].map(l => l.label)
  return { count, marks, spans, text: text.filter(Boolean), labels, sections: doc.childCount, header: JSON.stringify(doc.firstChild!.attrs.headers), landscape: doc.lastChild!.attrs.pageWidth > doc.lastChild!.attrs.pageHeight, columns: doc.lastChild!.attrs.columns.count }
}
const FORMATS = [
  { name: 'RTF', trip: async (d: Node) => importRtf(exportRtf(d)) },
  { name: 'ODT', trip: async (d: Node) => importOdt(await exportOdt(d)) }
]
describe.each(FORMATS)('$name', ({ trip }) => {
  it('keeps text, structure and formatting', async () => {
    const source = rich(), result = await trip(source), a = facts(source), b = facts(result)
    result.check()
    expect(b.text).toEqual(a.text)
    expect(b.labels).toEqual(a.labels)
    expect(b.spans).toEqual(a.spans)
    for (const kind of ['table', 'image', 'footnote', 'equation', 'toc', 'page_break']) expect([kind, b.count[kind]]).toEqual([kind, a.count[kind]])
    for (const mark of ['bold', 'italic', 'underline', 'strike', 'vert_align', 'text_color', 'highlight', 'small_caps', 'char_spacing', 'link', 'comment', 'insertion', 'deletion']) expect([mark, b.marks.has(mark)]).toEqual([mark, true])
    expect(b.sections).toBe(2); expect(b.landscape).toBe(true); expect(b.columns).toBe(2); expect(b.header).toContain('The header')
    expect(result.attrs.comments.map((c: { text: string; author: string }) => [c.author, c.text])).toEqual([['Ada Tester', 'First comment\nsecond line'], ['Bob', 'A reply']])
    expect(result.attrs.metadata).toMatchObject({ title: 'Rich “title” & more', author: 'Ada Tester' })
  })
  it('keeps a different first page', async () => {
    const line = (s: string) => [schema.nodes.paragraph.create({ styleId: 'Header' }, schema.text(s)).toJSON()], base = createDocument(), section = base.firstChild!
    const doc = base.type.create(base.attrs, [section.type.create({ ...section.attrs, titlePage: true, headers: { default: line('Every page'), first: line('Title page') } }, section.content)])
    const { titlePage, headers } = (await trip(doc)).firstChild!.attrs
    expect(titlePage).toBe(true); expect(JSON.stringify(headers.first)).toContain('Title page'); expect(JSON.stringify(headers.default)).toContain('Every page')
  })
  it('keeps column breaks', async () => {
    const base = createDocument(), section = base.firstChild!, br = schema.nodes.hard_break.create({ type: 'column' })
    const doc = base.type.create(base.attrs, [section.type.create({ ...section.attrs, columns: { count: 2, space: 36, separator: false } }, [schema.nodes.paragraph.create(null, schema.text('Left')), schema.nodes.paragraph.create(null, [br, schema.text('Right')])])])
    const result = await trip(doc), second = result.firstChild!.child(1)
    expect(second.firstChild!.attrs.type).toBe('column'); expect(second.textContent).toBe('Right')
  })
  it('opens an empty document', async () => { const d = await trip(createDocument()); d.check(); expect(d.textContent).toBe('') })
})

describe('Rich Text details', () => {
  const read = (s: string) => importRtf(new Uint8Array([...s].map(c => c.charCodeAt(0))))
  it('reads code pages, Unicode with fallbacks and nested groups', () => {
    const doc = read('{\\rtf1\\ansi\\ansicpg1252{\\fonttbl{\\f0 Arial;}{\\f1\\fcharset204 Arial CYR;}{\\f2\\fcharset128 MS Mincho;}}\\f0 caf\\\'e9 {\\f1\\\'cf\\\'f0\\\'e8} {\\f2\\\'93\\\'fa} \\uc1\\u8364 ?\\u-10179 ?\\u-8704 ?\\par}')
    expect(doc.textContent).toBe('café При 日 €😀')
  })
  it('keeps a field apart from the words before it', () => {
    const doc = read('{\\rtf1\\ansi Figure {\\field{\\*\\fldinst SEQ Figure}{\\fldrslt 7}}: Plan and {\\field{\\*\\fldinst HYPERLINK "https://example.com"}{\\fldrslt a link}}\\par}')
    expect(doc.textContent).toBe('Figure : Plan and a link')
    let field: Node | null = null, linked = ''
    doc.descendants(n => { if (n.type.name === 'field') field = n; if (n.isText && n.marks.some(m => m.type.name === 'link')) linked += n.text })
    expect(field!.attrs).toMatchObject({ fieldType: 'SEQ', result: '7' }); expect(linked).toBe('a link')
  })
  it('refuses other files, and survives a cut-off one', () => {
    expect(() => importRtf(new TextEncoder().encode('hello'))).toThrow(/Rich Text/)
    const whole = exportRtf(rich())
    for (const part of [0.2, 0.5, 0.9]) importRtf(whole.slice(0, Math.floor(whole.length * part))).check()
  })
})

const names = async (bytes: Uint8Array) => { const zip = await JSZip.loadAsync(bytes); return { zip, order: Object.keys(zip.files) } }
/** The first entry must be `mimetype`, stored without compression, so the type can be read at a fixed offset. */
const fixedType = (bytes: Uint8Array) => { const text = new TextDecoder('latin1').decode(bytes.slice(0, 120)), method = bytes[8] | bytes[9] << 8, length = bytes[26] | bytes[27] << 8, extra = bytes[28] | bytes[29] << 8; return { method, extra, name: text.slice(30, 30 + length), type: text.slice(30 + length) } }

describe('packages', () => {
  it('writes the type of an ODT first and lists every file', async () => {
    const bytes = await exportOdt(rich()), { zip } = await names(bytes), head = fixedType(bytes)
    expect(head).toMatchObject({ method: 0, extra: 0, name: 'mimetype' }); expect(head.type.startsWith('application/vnd.oasis.opendocument.text')).toBe(true)
    const manifest = await zip.file('META-INF/manifest.xml')!.async('string')
    for (const path of Object.keys(zip.files)) if (!zip.files[path].dir && !/^mimetype$|^META-INF/.test(path)) expect(manifest).toContain(`"${path}"`)
  })
  it('writes an EPUB split at Heading 1 with navigation and valid XML', async () => {
    const p = (styleId: string, text: string, id: string) => schema.nodes.paragraph.create({ styleId, id }, schema.text(text))
    const base = createDocument(), section = base.firstChild!
    const book = base.type.create(base.attrs, [section.type.create(section.attrs, [p('Heading1', 'One & only', 'a'), p('Normal', 'First text', 'b'), p('Heading2', 'Inside', 'c'), p('Heading1', 'Two', 'd'), p('Normal', 'Second text', 'e')])])
    for (const doc of [book, rich()]) {
      const bytes = await exportEpub(doc, { cover: true }), { zip } = await names(bytes), head = fixedType(bytes)
      expect(head).toMatchObject({ method: 0, extra: 0, name: 'mimetype' }); expect(head.type.startsWith('application/epub+zip')).toBe(true)
      for (const path of Object.keys(zip.files)) if (/\.(xhtml|opf|xml|ncx)$/.test(path)) expect([path, XMLValidator.validate(await zip.files[path].async('string'))]).toEqual([path, true])
      const opfPath = /full-path="([^"]+)"/.exec(await zip.file('META-INF/container.xml')!.async('string'))![1], opf = await zip.file(opfPath)!.async('string'), dir = opfPath.replace(/[^/]*$/, '')
      for (const [, href] of opf.matchAll(/<item [^>]*href="([^"]+)"/g)) expect([href, !!zip.file(dir + href)]).toEqual([href, true])
      for (const tag of ['dc:title', 'dc:language', 'dc:identifier', 'dcterms:modified']) expect(opf).toContain(tag)
      if (doc !== book) continue
      const pages = await Promise.all(Object.keys(zip.files).filter(f => /\.xhtml$/.test(f)).map(async f => zip.files[f].async('string')))
      expect(pages.filter(x => x.includes('First text') || x.includes('Second text'))).toHaveLength(2)
      expect(pages.some(x => /epub:type="toc"/.test(x) && x.includes('One &amp; only') && x.includes('Inside') && x.includes('Two'))).toBe(true)
    }
  })
})

describe('plain text encodings', () => {
  it('reads UTF-8, UTF-16 and Windows text', () => {
    expect(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, 0x63, 0xc3, 0xa9]))).toBe('cé')
    expect(decodeText(new Uint8Array([0xff, 0xfe, 0x63, 0, 0xe9, 0]))).toBe('cé')
    expect(decodeText(new Uint8Array([0x63, 0xe9]))).toBe('cé')
  })
})
describe('details that must survive', () => {
  const p = (...c: Node[]) => schema.nodes.paragraph.create({}, c), t = (s: string, ...marks: any[]) => schema.text(s, marks), del = schema.marks.deletion.create({ id: '9', author: 'Ann', date: '2026-01-02T03:04:00Z' })
  const field = (fieldType: string, instruction: string, result: string, marks: any[] = []) => schema.nodes.field.create({ fieldType, instruction, result }, null, marks)
  const texts = (d: Node) => { const out: string[] = []; d.descendants(n => { if (n.type.name === 'paragraph') { let s = ''; n.descendants(x => { s += x.text ?? '' }); out.push(s) } return n.type.name !== 'paragraph' }); return out }
  it('ODT keeps spaces around deleted text and index entries', async () => {
    const doc = createDocument([p(t('one '), t('gone', del), t(' two')), p(field('XE', 'XE "a"', ''), t(' lead'))]), back = await importOdt(await exportOdt(doc))
    expect(texts(back)).toEqual(texts(doc))
  })
  it('RTF keeps a deleted index entry deleted, a formula a formula, and a note as it is', () => {
    const note = (d: Node): string => { let s = ''; d.descendants(n => { if (n.type.name === 'footnote') s = JSON.stringify(n.attrs.content) }); return s }
    let doc = createDocument([p(t('a'), field('XE', 'XE "a"', '', [del]), field('FORMULA', '=SUM(ABOVE)', '3')), p(t('n'), schema.nodes.footnote.create({ content: [p(t('Note')).toJSON()] }))])
    for (let i = 0; i < 3; i++) doc = importRtf(exportRtf(doc) as Uint8Array)
    const fields: any[] = []; doc.descendants(n => { if (n.type.name === 'field') fields.push([n.attrs.fieldType, n.marks.map(m => m.type.name).join()]) })
    expect(fields).toEqual([['XE', 'deletion'], ['FORMULA', '']]); expect(note(doc)).toContain('"text":"Note"')
  })
  it('ODT opens a small file that asks for millions of cells', async () => {
    const zip = await JSZip.loadAsync(await exportOdt(createDocument([p(t('x'))]))), xml = await zip.file('content.xml')!.async('string')
    zip.file('content.xml', xml.replace('</office:text>', '<table:table><table:table-row table:number-rows-repeated="1000"><table:table-cell table:number-columns-repeated="64"><text:p>a</text:p></table:table-cell></table:table-row>'.repeat(1) + '<table:table-row table:number-rows-repeated="1000"><table:table-cell table:number-columns-repeated="64"/><table:table-cell table:number-columns-repeated="64"/><table:table-cell table:number-columns-repeated="64"/><table:table-cell table:number-columns-repeated="64"/><table:table-cell table:number-columns-repeated="64"/></table:table-row>'.repeat(12) + '</table:table></office:text>'))
    let cells = 0; (await importOdt(await zip.generateAsync({ type: 'uint8array' }))).descendants(n => { if (n.type.name === 'table_cell') cells++ }); expect(cells).toBeLessThan(300_000)
  }, 30000)
})
