// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { importHtml } from './html'
import { exportHtml } from '@core/io'
import { plainText } from '@core/model/document'
import { createDocument, docAttrs } from '@core/model/document'
import { schema } from '@core/model/schema'
describe('renderer HTML adapter', () => {
  it('uses the schema for headings, formatting, lists and tables', () => {
    const doc = importHtml('<h2>Heading</h2><p><strong>Bold</strong> <em>Italic</em><br>Next</p><ul><li>Item</li></ul><table><tr><td>Cell</td></tr></table><script>alert(1)</script>'); doc.check()
    expect(doc.firstChild!.firstChild!.attrs.styleId).toBe('Heading2'); expect(plainText(doc)).toContain('Heading'); expect(plainText(doc)).not.toContain('alert'); expect(doc.firstChild!.child(1).firstChild!.marks[0].type.name).toBe('bold'); expect(exportHtml(doc)).toContain('<table')
  })
  it('round trips inline formatting and section wrappers in exported HTML', () => { const a = importHtml('<p style="text-align:center"><span style="font-size:18pt;color:rgb(255, 0, 0)">Text</span></p>'); const b = importHtml(exportHtml(a)); expect(b.firstChild!.firstChild!.attrs.align).toBe('center'); expect(plainText(b)).toBe('Text') })
  it('retains off/revision marks, range bookmarks, and column breaks in HTML', () => {
    const off = schema.marks.run_off.create({ props: ['bold', 'hidden', 'vert_align'] }), change = schema.marks.format_change.create({ id: '1', author: 'A', date: '', before: [{ type: 'italic' }] })
    const a = createDocument([schema.nodes.paragraph.create({}, [schema.nodes.bookmark.create({ name: 'range', kind: 'start' }), schema.text('normal', [off, change]), schema.nodes.hard_break.create({ type: 'column' }), schema.nodes.bookmark.create({ name: 'range', kind: 'end' })])])
    const b = importHtml(exportHtml(a)), p = b.firstChild!.firstChild!
    expect(p.child(0).attrs).toMatchObject({ name: 'range', kind: 'start' }); expect(p.lastChild!.attrs.kind).toBe('end'); expect(p.child(2).attrs.type).toBe('column')
    expect(p.child(1).marks.find(m => m.type.name === 'run_off')?.attrs).toEqual(off.attrs); expect(p.child(1).marks.find(m => m.type.name === 'format_change')?.attrs).toEqual(change.attrs)
  })
  it('exports effective leaf styles so off values actually negate inherited hidden/underline/character styles', () => {
    const attrs = docAttrs(createDocument()); attrs.styles.styles.push({ id: 'Hidden', name: 'Hidden', type: 'paragraph', run: { hidden: true, bold: true, underline: 'single' } })
    const doc = createDocument([schema.nodes.paragraph.create({ styleId: 'Hidden' }, [schema.text('normal', [schema.marks.char_style.create({ styleId: 'Strong' }), schema.marks.run_off.create({ props: ['bold', 'hidden', 'underline'] })])])], attrs)
    const html = new DOMParser().parseFromString(exportHtml(doc), 'text/html'), p = html.querySelector('p')!
    expect(p.style.display).not.toBe('none'); expect(p.style.textDecoration).not.toContain('underline')
    const spans = [...p.querySelectorAll('span')]; expect(spans.some(s => s.style.fontWeight === 'normal')).toBe(true); expect(spans.some(s => s.style.display === 'none' || s.style.textDecoration.includes('underline'))).toBe(false)
  })
})
