import { describe, expect, it } from 'vitest'
import type { Mark, Node as PMNode } from 'prosemirror-model'
import { schema } from '../model/schema'
import { createDocument, defaultMetadata, docAttrs, documentFromText } from '../model/document'
import { createEditorState } from '../model/state'
import { applyAccessibilityFix, applyAccessibilityFixes, checkAccessibility, contrastRatio, type AccessibilityRule } from '.'
import { COVERS, insertCover } from '../commands/covers'

const { paragraph, table, table_row, table_cell, image } = schema.nodes
const t = (s: string, ...m: Mark[]) => schema.text(s, m), p = (s = '', attrs = {}) => paragraph.create(attrs, s ? [t(s)] : [])
const color = (c: string) => schema.marks.text_color.create({ color: c }), link = (href: string) => schema.marks.link.create({ href })
const doc = (...blocks: PMNode[]) => createDocument(blocks, { metadata: { ...defaultMetadata(), title: 'Set' } })
const rules = (d: PMNode): AccessibilityRule[] => checkAccessibility(d).map(i => i.rule)
const fix = (d: PMNode, rule: AccessibilityRule): PMNode => { const s = createEditorState(d), tr = s.tr; expect(applyAccessibilityFix(tr, checkAccessibility(s.doc).find(i => i.rule === rule)!)).toBe(true); const next = s.apply(tr).doc; next.check(); expect(rules(next)).not.toContain(rule); return next }
const cell = (s: string, attrs = {}) => table_cell.create(attrs, [p(s)])

describe('accessibility checker', () => {
  it('passes a clean document', () => { expect(checkAccessibility(doc(p('Title', { styleId: 'Heading1' }), p('Body text.'), p('Part', { styleId: 'Heading2' })))).toEqual([]) })
  it('finds pictures without alt text and floating objects', () => {
    const d = doc(paragraph.create(null, [image.create({ src: 'x' }), image.create({ src: 'x', alt: 'A dog', wrap: 'square' })]))
    expect(rules(d)).toEqual(['altText', 'floatingObject']); expect(fix(d, 'floatingObject').child(0).child(0).child(1).attrs.wrap).toBe('inline')
  })
  it('checks tables', () => {
    const d = doc(table.create({ id: 't' }, [table_row.create(null, [cell('A', { colspan: 2 })]), table_row.create(null, [cell('b'), cell('c')])]), p('x'))
    expect(rules(d)).toEqual(['tableHeader', 'mergedCells']); expect(fix(d, 'tableHeader').child(0).child(0).child(0).attrs.header).toBe(true); expect(fix(d, 'mergedCells').child(0).child(0).child(0).childCount).toBe(2)
  })
  it('measures contrast against highlights, cells, table styles and the page', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21); expect(contrastRatio('#777777', '#ffffff')).toBeCloseTo(4.48, 1)
    const grey = doc(paragraph.create(null, [t('fine '), t('too pale', color('#bbbbbb')), t(' yellow', color('#ffff00'), schema.marks.highlight.create({ color: '#000000' }))]))
    expect(checkAccessibility(grey).map(i => i.detail)).toEqual(['too pale']); fix(grey, 'contrast')
    const dark = createDocument([p('dark on dark')], { metadata: { ...defaultMetadata(), title: 'x' }, settings: { ...docAttrs(doc(p())).settings, pageColor: '#202020' } }); expect(rules(dark)).toEqual(['contrast']); fix(dark, 'contrast')
    const styled = doc(table.create({ styleId: 'GridTable4Accent1' }, [table_row.create({ header: true }, [cell('Head')]), table_row.create(null, [cell('body')])]), p('x')); expect(rules(styled)).toEqual([])
  })
  it('checks headings, title and language', () => {
    const d = createDocument([p('One', { styleId: 'Heading1' }), p('Three', { styleId: 'Heading3' }), p('', { styleId: 'Heading2' })], { settings: { ...docAttrs(doc(p())).settings, language: '' } })
    expect(rules(d)).toEqual(['headingOrder', 'emptyHeading', 'documentTitle', 'documentLanguage']); expect(fix(d, 'headingOrder').child(0).child(1).attrs.styleId).toBe('Heading2'); expect(docAttrs(fix(d, 'documentTitle')).metadata.title).toBe('One')
    const s = createEditorState(d), tr = s.tr; expect(applyAccessibilityFixes(tr, checkAccessibility(s.doc))).toBe(4); expect(rules(s.apply(tr).doc)).toEqual([])
    expect(rules(documentFromText(Array.from({ length: 200 }, () => 'A line of ordinary words here').join('\n')))).toContain('noHeadings')
  })
  it('replaces blank lines with spacing or a page break', () => {
    const d = doc(p('a'), p(), p(), p('b'), p(), p('c')); expect(rules(d)).toEqual(['blankParagraphs'])
    const next = fix(d, 'blankParagraphs'); expect(next.child(0).childCount).toBe(4); expect(next.child(0).child(1).attrs.spaceBefore).toBe(28)
    expect(fix(doc(p('a'), ...Array.from({ length: 9 }, () => p()), p('b')), 'blankParagraphs').child(0).child(1).attrs.pageBreakBefore).toBe(true)
    fix(doc(p('a'), p(), p(), table.create(null, [table_row.create({ header: true }, [cell('x')])])), 'blankParagraphs')
  })
  it('flags vague links but not clear ones', () => {
    const d = doc(paragraph.create(null, [t('Click '), t('here', link('https://a.example')), t(' or see '), t('the annual report', link('https://b.example')), t(' '), t('https://example.com/a/very/long/address/path', link('https://c.example'))]))
    expect(checkAccessibility(d).map(i => i.detail)).toEqual(['here', 'https://example.com/a/very/long/address/path'])
  })
  it.each(COVERS.map(c => [c.id]))('has nothing to say about the built-in cover %s', id => {
    let s = createEditorState(doc(p('Body text.'))); insertCover(id, { title: 'Report', subtitle: 'North', author: 'Sam' })(s, tr => { s = s.apply(tr) })
    expect(checkAccessibility(s.doc).map(i => `${i.rule}: ${i.detail}`)).toEqual([])
  })
  it('re-checks a large edited document quickly', () => {
    let s = createEditorState(documentFromText(Array.from({ length: 4000 }, (_, i) => `Paragraph ${i} has some ordinary words in it`).join('\n'))); checkAccessibility(s.doc)
    s = s.apply(s.tr.insertText('x', 5)); const start = performance.now(); checkAccessibility(s.doc); expect(performance.now() - start).toBeLessThan(150)
  })
})
