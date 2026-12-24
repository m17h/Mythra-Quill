/** A document with one of everything, for the format tests. */
import { schema } from '../model/schema'
import { createDocument, defaultDocAttrs, defaultSectionAttrs } from '../model/document'
import type { Node } from 'prosemirror-model'
const n = schema.nodes, m = schema.marks
type Loose = any
const t = (s: string, ...marks: Loose[]) => schema.text(s, marks)
const p = (a: Loose, ...c: Loose[]) => n.paragraph.create(a, c.map(x => typeof x === 'string' ? t(x) : x))
export function rich(): Node {
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
  const attrs = defaultDocAttrs()
  attrs.metadata.title = 'Rich “title” & more'; attrs.metadata.author = 'Ada Tester'; attrs.metadata.keywords = 'one, two'
  attrs.comments = [{ id: 'c1', author: 'Ada Tester', initials: 'AT', date: '2026-01-02T03:04:00Z', text: 'First comment\nsecond line', resolved: false }, { id: 'c2', author: 'Bob', initials: 'B', date: '2026-01-02T04:04:00Z', text: 'A reply', resolved: false, parentId: 'c1' }]
  const cell = (a: Loose, ...b: Loose[]) => n.table_cell.create(a, b), row = (a: Loose, ...c: Loose[]) => n.table_row.create(a, c)
  const edge = { style: 'single', width: 1, color: '#c00000' }
  const inner = n.table.create({ styleId: 'TableGrid' }, [row({}, cell({ colwidth: [80] }, p({}, 'in 1')), cell({ colwidth: [80] }, p({}, 'in 2')))])
  const blocks: Node[] = [
    p({ styleId: 'Title' }, 'Rich document'),
    n.toc.create({ levels: 3, title: 'Contents', entries: [{ text: 'First heading', level: 1, target: 'h1', page: 1 }, { text: 'Second level', level: 2, target: 'h2', page: 2 }] }),
    p({ styleId: 'Heading1', id: 'h1' }, 'First heading'),
    p({ align: 'justify', spaceAfter: 12, lineSpacing: 1.5, lineRule: 'auto', indentFirstLine: 18 }, 'Plain ', t('bold', m.bold.create()), ' ', t('italic', m.italic.create()), ' ', t('double underline', m.underline.create({ style: 'double', color: '#ff0000' })), ' ', t('struck', m.strike.create()), ' H', t('2', m.vert_align.create({ value: 'subscript' })), 'O x', t('2', m.vert_align.create({ value: 'superscript' })), ' ', t('coloured', m.text_color.create({ color: '#0070c0' }), m.highlight.create({ color: '#ffff00' })), ' ', t('SMALL caps', m.small_caps.create()), ' ', t('spaced', m.char_spacing.create({ value: 3 })), ' “quotes” — é 中文 😀 { \\ } end.'),
    p({}, 'A link to ', t('example', m.link.create({ href: 'https://example.com/?a=1&b=2#frag', title: 'Tip' })), ' and to ', t('the bookmark', m.link.create({ href: '#mark1' })), '.', n.hard_break.create(), 'After a line break', n.tab.create(), 'after a tab'),
    p({ tabs: [{ pos: 200, align: 'right', leader: 'dot' }] }, 'Right tab', n.tab.create(), '42'),
    p({ numId: 'bullet', numLevel: 0 }, 'Bullet one'), p({ numId: 'bullet', numLevel: 1 }, 'Bullet nested'), p({ numId: 'bullet', numLevel: 0 }, 'Bullet two'),
    p({ numId: 'decimal', numLevel: 0 }, 'Number one'), p({ numId: 'decimal', numLevel: 1 }, 'Letter a'), p({ numId: 'decimal', numLevel: 0 }, 'Number two'),
    p({ styleId: 'Heading2', id: 'h2' }, 'Second level'),
    n.table.create({ styleId: 'GridTable4Accent1', layout: 'fixed' }, [
      row({ header: true }, cell({ colwidth: [150] }, p({}, 'Head A')), cell({ colspan: 2, colwidth: [100, 100] }, p({}, 'Head B spans two'))),
      row({}, cell({ rowspan: 2, colwidth: [150], vAlign: 'center' }, p({}, 'Tall')), cell({ colwidth: [100], background: '#ffe699' }, p({}, 'B2')), cell({ colwidth: [100], borders: { top: edge, bottom: edge, left: edge, right: edge } }, p({ align: 'right' }, 'C2'))),
      row({ height: 40, heightRule: 'atLeast' }, cell({ colwidth: [100] }, p({}, 'B3')), cell({ colwidth: [100] }, p({}, 'nested:'), inner))]),
    p({}, 'Inline picture ', n.image.create({ src: png, width: 48, height: 48, alt: 'The icon' }), ' and cropped ', n.image.create({ src: png, width: 24, height: 48, crop: { left: 25, right: 25, top: 0, bottom: 0 } })),
    p({}, n.image.create({ src: png, width: 60, height: 60, alt: 'Floating', wrap: 'square', position: { h: { relative: 'column', offset: 300 }, v: { relative: 'paragraph', offset: 10 } } }), 'Text beside a floating picture. '.repeat(8)),
    p({}, 'Shape: ', n.shape.create({ kind: 'roundRect', width: 120, height: 40, text: 'In shape', fill: '#c6e0b4', stroke: '#385723' }), ' and box ', n.shape.create({ kind: 'textBox', width: 140, height: 50, text: 'Line one\nLine two', fill: '#ffffff', stroke: '#000000', wrap: 'square', position: { h: { relative: 'column', offset: 320 }, v: { relative: 'paragraph', offset: 0 } } })),
    p({}, 'Equation ', n.equation.create({ latex: '\\frac{a}{b}+\\sqrt{x^2+y_1}=\\sum_{i=1}^{n} i' }), ' inline.'),
    p({}, n.equation.create({ latex: 'E=mc^2', display: true })),
    p({}, 'Note', n.footnote.create({ content: [p({ styleId: 'FootnoteText' }, 'The footnote ', t('body', m.bold.create())).toJSON()] }), ' and end', n.footnote.create({ kind: 'endnote', content: [p({}, 'An endnote').toJSON()] }), '.'),
    p({}, 'Some ', t('commented words', m.comment.create({ id: 'c1' })), ' here. ', t('Inserted', m.insertion.create({ id: '1', author: 'Ada Tester', date: '2026-01-02T03:04:00Z' })), ' ', t('deleted', m.deletion.create({ id: '2', author: 'Bob', date: '2026-01-02T03:04:00Z' }))),
    p({}, n.bookmark.create({ name: 'mark1', kind: 'start' }), 'Bookmarked text', n.bookmark.create({ name: 'mark1', kind: 'end' }), ', date ', n.field.create({ fieldType: 'DATE', instruction: 'DATE \\@ "yyyy"', result: '2026' }), ', ref ', n.field.create({ fieldType: 'REF', instruction: 'REF mark1 \\h', result: 'Bookmarked text' })),
    n.horizontal_rule.create(),
    p({ shading: '#eeeeee', borders: { left: { style: 'single', width: 3, color: '#0070c0', space: 4 } }, indentLeft: 20 }, 'Shaded and bordered'),
    n.page_break.create(),
    p({}, 'After the page break')
  ]
  const s = defaultSectionAttrs()
  const first = n.section.create({ ...s, headers: { default: [p({ styleId: 'Header' }, 'The header', n.tab.create(), 'mid').toJSON()] }, footers: { default: [p({ styleId: 'Footer', align: 'center' }, 'Page ', n.field.create({ fieldType: 'PAGE', instruction: 'PAGE', result: '1' }), ' of ', n.field.create({ fieldType: 'NUMPAGES', instruction: 'NUMPAGES', result: '3' })).toJSON()] } }, blocks)
  const second = n.section.create({ ...s, orientation: 'landscape', pageWidth: 792, pageHeight: 612, columns: { count: 2, space: 24, separator: true } }, [p({}, 'Landscape in two columns. '.repeat(30)), p({}, 'Last paragraph.')])
  return n.doc.create({ ...createDocument().attrs, ...attrs }, [first, second])
}
