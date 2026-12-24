import { describe, expect, it } from 'vitest'
import { NodeSelection, type EditorState } from 'prosemirror-state'
import type { Node as PMNode } from 'prosemirror-model'
import { at, run, setup } from './testHelpers'
import * as c from './index'
import { docAttrs } from '../model/document'

const find = (doc: PMNode, type: string, field?: string) => { const out: { node: PMNode; pos: number }[] = []; doc.descendants((node, pos) => { if (node.type.name === type && (!field || node.attrs.fieldType === field)) out.push({ node, pos }) }); return out }
const cites = (s: EditorState) => c.collectCitations(s.doc).map(x => x.result)
const smith = { tag: 'Smi20', type: 'Book', authors: [{ first: 'John', last: 'Smith' }], title: 'Rivers', year: '2020', fields: { Publisher: 'Norton', City: 'New York' } }
const jones = { tag: 'Jon19', type: 'JournalArticle', authors: [{ first: 'Ann', last: 'Jones' }], title: 'Lakes', year: '2019', fields: { JournalName: 'Water', Volume: '3', Pages: '1-9' } }
const text = (s: EditorState) => { let t = ''; s.doc.descendants(n => { if (n.isText) t += n.text; else if (n.type.name === 'field') t += n.attrs.result; else if (n.type.name === 'footnote') t += '^'; else if (n.type.name === 'paragraph' && t) t += '\n' }); return t }

describe('citations', () => {
  const start = () => run(run(setup('Water flows.\nSecond.'), c.saveSource(smith)), c.saveSource(jones))
  it('inserts citations and keeps citations and the bibliography in step with sources and style', () => {
    let s = run(at(start(), 13), c.insertCitation({ items: [{ tag: 'Smi20', pages: '12' }] }))
    expect(text(s)).toBe('Water flows (Smith, 2020, p. 12).\nSecond.')
    s = run(at(s, s.doc.content.size - 2), c.insertBibliography())
    const list = () => find(s.doc, 'toc')[0].node
    expect(list().attrs.entries.map((e: { text: string }) => e.text)).toEqual(['Jones, A. (2019). Lakes. Water, 3, 1–9.', 'Smith, J. (2020). Rivers. Norton.'])
    expect(find(s.doc, 'paragraph').some(p => p.node.textContent === 'References' && p.node.attrs.styleId === 'Heading1')).toBe(true)
    expect(docAttrs(s.doc).styles.styles.some(x => x.id === 'Bibliography')).toBe(true)
    s = run(s, c.saveSource({ ...smith, tag: 'Smyth', authors: [{ first: 'Jo', last: 'Smyth' }] }, 'Smi20'))
    expect(cites(s)).toEqual(['(Smyth, 2020, p. 12)']); expect(list().attrs.entries[1].text).toContain('Smyth, J.')
    s = run(s, c.setCitationStyle('mla'))
    expect(cites(s)).toEqual(['(Smyth 12)']); expect(text(s)).toContain('Works Cited'); expect(list().attrs.entries[0].text).toBe('Jones, Ann. “Lakes.” Water, vol. 3, 2019, pp. 1–9.')
    s = run(s, c.setCitationStyle('ieee')); expect(cites(s)).toEqual(['[1, p. 12]']); expect(list().attrs.entries[0].text).toMatch(/^\[1\]\tJ\. Smyth/)
  })
  it('turns citations into footnotes for Chicago notes and back', () => {
    let s = run(at(start(), 13), c.insertCitation({ items: [{ tag: 'Smi20' }] }))
    s = run(s, c.setCitationStyle('chicago-notes'))
    expect(text(s)).toBe('Water flows.^\nSecond.')
    expect(cites(s)).toEqual(['John Smith, Rivers (New York: Norton, 2020)'])
    s = run(at(s, s.doc.content.size - 2), c.insertCitation({ items: [{ tag: 'Smi20', pages: '4' }] }))
    expect(cites(s)[1]).toBe('Smith, Rivers, 4'); expect(find(s.doc, 'footnote')).toHaveLength(2)
    s = run(s, c.setCitationStyle('chicago'))
    expect(text(s)).toBe('Water flows (Smith 2020).\nSecond (Smith 2020, 4).'); expect(find(s.doc, 'footnote')).toHaveLength(0)
  })
  it('formats citations inside footnotes in reading order', () => {
    let s = run(run(at(start(), 6), c.insertNote('footnote', 'See ')), c.setCitationStyle('ieee'))
    const note = find(s.doc, 'footnote')[0], content = structuredClone(note.node.attrs.content)
    content[0].content.push({ type: 'field', attrs: { fieldType: 'CITATION', instruction: 'CITATION Jon19', format: null, result: '' } })
    s = run(s, c.setNoteContent(note.pos, content)); s = run(at(s, 14), c.insertCitation({ items: [{ tag: 'Smi20' }] }))
    expect(cites(s)).toEqual(['[1]', '[2]'])
  })
  it('protects cited sources, supports placeholders, editing and static text', () => {
    let s = run(at(start(), 13), c.insertCitation({ items: [{ tag: 'Smi20' }] }))
    expect(() => c.deleteSources(['Smi20'])(s)).toThrow(/cited/)
    s = run(s, c.deleteSources(['Jon19']))
    s = run(at(s, s.doc.content.size - 2), c.insertCitationPlaceholder('Later'))
    expect(cites(s)[1]).toBe('(Later)')
    s = run(s, c.saveSource({ ...jones, tag: 'Later' }, 'Later')); expect(cites(s)[1]).toBe('(Jones, 2019)')
    const pos = find(s.doc, 'field', 'CITATION')[0].pos
    s = run(s, c.setCitation(pos, { items: [{ tag: 'Smi20', suppressAuthor: true, pages: '3-4' }] })); expect(cites(s)[0]).toBe('(2020, pp. 3–4)')
    s = run(s, c.citationToText(pos)); expect(text(s)).toContain('flows (2020, pp. 3–4).'); expect(find(s.doc, 'field', 'CITATION')).toHaveLength(1)
    expect(() => c.insertCitation({ items: [{ tag: 'Nope' }] })(s, () => {})).toThrow(/not found/)
  })
  it('renumbers clashing tags on import and leaves Word-only styles alone', () => {
    let s = run(start(), c.addSources([{ ...smith, title: 'Other' }, { type: 'Book', title: 'New Book', authors: [], year: '2001', fields: {} }]))
    expect(c.bibliographyOf(docAttrs(s.doc).settings).sources.map(x => x.tag)).toEqual(['Smi20', 'Jon19', 'Smi201', 'New01'])
    s = run(at(s, 13), c.insertCitation({ items: [{ tag: 'Jon19' }] }))
    s = run(s, c.setSettings({ bibliography: { style: 'word:\\GB.XSL|GB7714|2005', sources: [smith, jones] } })); s = run(s, c.updateFields())
    expect(cites(s)).toEqual(['(Jones, 2019)'])
  })
})
describe('generated lists', () => {
  it('builds custom contents with extra styles, numbering and looks', () => {
    let s = run(setup('One\nTwo\nThree\nBody'), c.applyStyle('Heading1')); s = run(at(s, 7), c.applyStyle('Heading2')); s = run(at(s, 12), c.applyStyle('Title'))
    expect(c.contentsEntries(s.doc, 3).map(e => [e.text, e.level])).toEqual([['One', 1], ['Two', 2]])
    expect(c.contentsEntries(s.doc, 3, { from: 2, styleLevels: { Title: 1 } }).map(e => [e.text, e.level])).toEqual([['Two', 2], ['Three', 1]])
    s = run(at(s, 2), c.setParagraphAttrs({ numId: docAttrs(s.doc).numbering.find(n => n.kind !== 'bullet')!.id })); expect(c.contentsEntries(s.doc)[0].text).toMatch(/^1[.)]\tOne$/)
    s = run(at(s, s.doc.content.size - 2), c.insertContents({ levels: 9, leader: 'none', options: { look: 'classic' } }))
    expect(docAttrs(s.doc).styles.styles.find(x => x.id === 'TOC1')?.run).toMatchObject({ bold: true, caps: true })
  })
  it('lists figures by label and updates them with the fields', () => {
    let s = run(setup('Intro\nMid'), c.insertCaption('Figure', 'A river', 'below')); s = run(at(s, s.doc.content.size - 2), c.insertCaption('Map Item', 'Delta', 'below'))
    expect(c.captionLabels(s.doc)).toEqual(['Figure', 'Table', 'Equation', 'Map Item'])
    s = run(at(s, 2), c.insertTableOfFigures({ label: 'Map Item' })); s = run(at(s, 3), c.insertTableOfFigures({ label: 'Figure', captionOnly: true }))
    const lists = () => c.generatedLists(s.doc).map(l => l.entries.map(e => e.text))
    expect(lists().flat().sort()).toEqual(['A river', 'Map Item 1: Delta'])
    s = run(s, c.updateFields({ pageOfPos: () => 4 })); expect(c.generatedLists(s.doc)[0].entries[0].page).toBe(4)
  })
  it('marks entries and inserts an index in its own columned section', () => {
    let s = setup('A cat sat. The cat ran.\nMy cat and concatenate\nEnd')
    s = run(s, c.markAllIndexEntries('cat', { path: ['Cats'] })); expect(find(s.doc, 'field', 'XE')).toHaveLength(2)
    expect(c.markAllIndexEntries('cat', { path: ['Cats'] })(s)).toBe(false)
    s = run(at(s, 3, 6), c.markIndexEntry({ path: ['Animals', 'cat'], bold: true }))
    const end = s.doc.content.size - 2
    s = run(at(s, end), c.insertIndex({ columns: 2 }, { pageOfPos: () => 7 }))
    expect(s.doc.childCount).toBe(3); expect(s.doc.child(1).attrs).toMatchObject({ breakType: 'continuous', columns: { count: 2 } }); expect(s.doc.child(1).childCount).toBe(1)
    expect(c.generatedLists(s.doc)[0].entries.map(e => e.text)).toEqual(['Animals', 'cat, 7', 'Cats, 7'])
    const id = c.generatedLists(s.doc)[0].id
    s = run(s, c.setListAttrs(id, { options: { columns: 3, runIn: true } })); expect(s.doc.child(1).attrs.columns.count).toBe(3)
    s = run(s, c.updateFields()); expect(find(s.doc, 'field', 'XE')[0].node.attrs.result).toBe('')
  })
})
describe('table formulas', () => {
  const table = (cells: string[][]) => {
    let s = run(setup(''), c.insertTable(cells.length, cells[0].length))
    const spots = find(s.doc, 'table_cell').map(x => x.pos)
    for (let i = spots.length - 1; i >= 0; i--) { const t = cells.flat()[i]; if (t) s = s.apply(s.tr.insertText(t, spots[i] + 2)) }
    return s
  }
  const cell = (s: EditorState, i: number) => at(s, find(s.doc, 'table_cell')[i].pos + 2)
  const results = (s: EditorState) => find(s.doc, 'field', 'FORMULA').map(f => f.node.attrs.result)
  it('computes from neighbouring cells and other formulas, and recalculates', () => {
    let s = table([['Item', 'Price', 'Qty', 'Total'], ['A', '$1,200.50', '2', ''], ['B', '10', '3', ''], ['Sum', '', '', '']])
    expect(c.suggestFormula(cell(s, 13))).toBe('=SUM(ABOVE)'); expect(c.suggestFormula(cell(s, 7))).toBe('=SUM(LEFT)'); expect(c.cellReference(cell(s, 7))).toBe('D2')
    s = run(cell(s, 15), c.insertFormula('=SUM(D2:D3)', '$#,##0.00')); s = run(cell(s, 7), c.insertFormula('B2*C2')); s = run(cell(s, 11), c.insertFormula('=PRODUCT(LEFT)', '#,##0'))
    s = run(s, c.updateFields())
    expect(results(s)).toEqual(['2401', '30', '$2,431.00'])
    const b = find(s.doc, 'table_cell')[9].pos + 2
    s = run(s.apply(s.tr.insertText('20', b, b + 2)), c.updateFields()); expect(results(s)[2]).toBe('$2,461.00')
  })
  it('shows errors in the field and replaces a selected formula', () => {
    let s = run(cell(table([['1', ''], ['2', '']]), 1), c.insertFormula('=A1/0')); expect(results(s)).toEqual(['!Zero Divide'])
    const f = find(s.doc, 'field', 'FORMULA')[0]; s = s.apply(s.tr.setSelection(NodeSelection.create(s.doc, f.pos)))
    s = run(s, c.insertFormula('=B1+1')); expect(results(s)).toEqual(['1'])
    s = run(cell(s, 3), c.insertFormula('=B1*2')); expect(results(s)).toEqual(['1', '2'])
    expect(() => c.insertFormula('=SUM(')(s)).toThrow('!Syntax Error')
    expect(results(run(at(setup('x'), 2), c.insertFormula('=SUM(ABOVE)')))).toEqual(['!The Formula Not In Table'])
  })
  it('reports circular references', () => {
    let s = run(cell(table([['', '']]), 0), c.insertFormula('=B1')); s = run(cell(s, 1), c.insertFormula('=A1'))
    expect(results(s)[0]).toBe('!Circular Reference')
  })
})
