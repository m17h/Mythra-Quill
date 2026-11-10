import { describe, it, expect } from 'vitest'
import { schema } from '../model/schema'
import { documentFromText, plainText, createDocument } from '../model/document'
import { importDocument, exportText, exportHtml, exportMarkdown, formatForPath } from './index'
import { importMarkdown } from './markdown'
describe('text and Markdown formats', () => {
  it('handles Windows paths/extensions and UTF-8 BOM, CRLF and tabs', async () => {
    expect(formatForPath('C:\\notes\\FILE.DOCX')).toBe('docx'); expect(formatForPath('/a/b.MARKDOWN')).toBe('md'); expect(formatForPath('/a/no-extension')).toBeNull()
    const d = await importDocument(new TextEncoder().encode('\uFEFFone\r\ntwo\tthree'), 'txt'); expect(exportText(d)).toBe('one\ntwo\tthree')
  })
  it('imports headings, emphasis, links, images, nested/restarted lists, code, quote, hard breaks and GFM tables', () => {
    const d = importMarkdown('# Heading\n\n**Bold** and *italic* [link](https://example.com) ![alt](data:image/png;base64,AA==)\n\n3. Third\n   - Nested\n\n> Quote\n\n```js\ncode\n```\n\n---\n\nA  \nB\n\n| A | B |\n|---|---|\n| C | D |')
    d.check(); const s = d.firstChild!; expect(s.child(0).attrs.styleId).toBe('Heading1'); expect(s.child(1).firstChild!.marks[0].type.name).toBe('bold'); expect(s.child(2).attrs.numLevel).toBe(0); expect(s.child(3).attrs.numLevel).toBe(1); expect(d.attrs.numbering.find((n: { id: string }) => n.id === s.child(2).attrs.numId).levels[0].start).toBe(3); expect(s.child(4).attrs.styleId).toBe('Quote'); expect(s.child(5).attrs.styleId).toBe('NoSpacing'); expect(s.child(6).type.name).toBe('horizontal_rule'); expect(s.child(7).child(1).type.name).toBe('hard_break'); expect(s.lastChild!.type.name).toBe('table')
    const md = exportMarkdown(d); expect(md).toContain('# Heading'); expect(md).toContain('**Bold**'); expect(md).toContain('3. Third'); expect(md).toContain('  - Nested'); expect(md).toContain('| A | B |'); expect(plainText(importMarkdown(md))).toContain('Heading')
  })
  it('exports HTML with resolved inherited styles, explicit formatting and escaped unsafe content', () => {
    const d = createDocument([schema.nodes.paragraph.create({ styleId: 'Heading1' }, [schema.text('<hello>', [schema.marks.bold.create(), schema.marks.link.create({ href: 'javascript:alert(1)' })])])]); const html = exportHtml(d)
    expect(html).toContain('<h1'); expect(html).toContain('font-size:20pt'); expect(html).toContain('&lt;hello&gt;'); expect(html).not.toContain('javascript:'); expect(html).toContain('<strong>')
  })
  it('plain text excludes deleted text and includes cached field values', () => {
    const d = createDocument([schema.nodes.paragraph.create({}, [schema.text('old', [schema.marks.deletion.create()]), schema.text('new'), schema.nodes.field.create({ result: '7' })])]); expect(exportText(d)).toBe('new7'); expect(exportText(documentFromText('a\nb'))).toBe('a\nb')
  })
  it('exports resolved character/table styles and visible footnote bodies in HTML', () => {
    const p = schema.nodes.paragraph.create({}, [schema.text('Strong', [schema.marks.char_style.create({ styleId: 'Strong' })]), schema.nodes.footnote.create({ content: [schema.nodes.paragraph.create({}, [schema.text('Note text')]).toJSON()] })])
    const table = schema.nodes.table.create({ styleId: 'GridTable4Accent1' }, [schema.nodes.table_row.create({}, [schema.nodes.table_cell.create({}, [p])])])
    const html = exportHtml(createDocument([table])); expect(html).toContain('background-color:#156082'); expect(html).toContain('font-weight:bold'); expect(html).toContain('Note text'); expect(html).toContain('class="q-footnotes"')
  })
})
