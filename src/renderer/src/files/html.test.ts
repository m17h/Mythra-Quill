// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { importHtml } from './html'
import { exportDocx, exportHtml, exportOdt, exportRtf } from '@core/io'
import { cleanContent } from '@core/io/cleanContent'
import { rich } from '@core/io/everything.fixture'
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
describe('content from outside', () => {
  it('replaces malformed object data, so the document can be drawn and saved', async () => {
    const attr = (v: unknown) => JSON.stringify(v).replace(/&/g, '&amp;').replace(/'/g, '&#39;'), bad = [5, 'x', { text: 5 }, null]
    const doc = importHtml(`<section data-section='${attr({ pageWidth: 'wide', margins: 3, columns: { count: -4 }, headers: { default: [{ type: 'nope' }] }, pageBorders: 'x', lineNumbers: 7 })}'>
      <nav class="q-toc" data-toc='${attr({ kind: 9, levels: 'all', entries: [...bad, { text: 'ok', level: 'x', page: {}, runs: bad }], options: 3, title: 4 })}'></nav>
      <p>a<span class="q-shape" data-shape='${attr({ kind: 'nope', width: 'x', text: 'Kept', options: { adjust: 'x' }, position: 5 })}'></span>
      <span class="q-chart" data-chart='${attr({ chartType: 4, categories: 'x', series: bad, title: 'Sales' })}'></span>
      <span class="q-control" data-control='${attr({ controlType: 'evil', items: bad, value: {}, dateFormat: 4 })}'></span>
      <sup class="q-note" data-note='${attr({ kind: 3, content: [{ type: 'paragraph', content: [{ type: 'chart', attrs: { series: 4 } }] }, { type: 'nope' }] })}'></sup>
      <span data-format-change='${attr({ before: [...bad, { type: 'bold' }, { type: 'nope' }] })}'>f</span><span data-text-effect='${attr({ shadow: 4, glow: {} })}'>g</span></p></section>`)
    doc.check(); const text = JSON.stringify(doc.toJSON()); expect(text).toContain('Kept'); expect(text).toContain('Sales'); expect(text).not.toContain('nope'); expect(text).toContain('"before":[{"type":"bold"}]')
    expect(doc.firstChild!.attrs).toMatchObject({ pageWidth: 612, columns: { count: 1 }, headers: {}, pageBorders: null, lineNumbers: null })
    await exportDocx(doc); await exportOdt(doc); exportRtf(doc); exportHtml(doc)
  })
  it('leaves valid content as it is', () => {
    const doc = rich(), cleaned = cleanContent(doc.content)
    doc.forEach((section, _offset, i) => { expect(cleaned.child(i).content.toJSON()).toEqual(section.content.toJSON()); expect({ ...cleaned.child(i).attrs, headers: 0, footers: 0 }).toEqual({ ...section.attrs, headers: 0, footers: 0 }) })
  })
})
