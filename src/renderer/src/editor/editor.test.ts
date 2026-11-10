// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { EditorState, TextSelection } from 'prosemirror-state'
import { EditorView } from 'prosemirror-view'
import { schema } from '@core/model/schema'
import { createDocument } from '@core/model/document'
import { createEditorState } from '@core/model/state'
import { editorPlugins } from './plugins'
import { backspaceListLabel, tabCommand } from './keymap'
import { formattingKey } from './formatting'
import { searchKey } from './search'
import { createNodeViews, markViews } from './nodeviews'
import { viewOptionsKey } from './options'

const para = (text: string, attrs: Record<string, unknown> = {}) => schema.nodes.paragraph.create(attrs, text ? schema.text(text) : null)
function stateWith(blocks: ReturnType<typeof para>[], cursor = 1): EditorState {
  const state = createEditorState(createDocument(blocks), editorPlugins())
  return state.apply(state.tr.setSelection(TextSelection.create(state.doc, cursor)))
}
const run = (state: EditorState, cmd: (s: EditorState, d?: (tr: import('prosemirror-state').Transaction) => void) => boolean): EditorState => {
  let next = state
  cmd(state, tr => { next = state.apply(tr) })
  return next
}

describe('editor plugins', () => {
  it('create states without a DOM view and decorate paragraphs and list labels', () => {
    const state = stateWith([para('Hello', { styleId: 'Heading1' }), para('Item', { numId: 'decimal', styleId: 'ListParagraph' })])
    const f = formattingKey.getState(state)!
    expect(f.labels.size).toBe(1)
    const decos = f.decorations.find()
    expect(decos.some(d => (d.spec as { label?: boolean }).label)).toBe(true)
    const node = decos.find(d => (d as unknown as { type: { attrs?: Record<string, string> } }).type.attrs?.style?.includes('font-size:20pt'))
    expect(node).toBeTruthy()
    expect(viewOptionsKey.getState(state)?.mode).toBe('print')
  })

  it('Tab at the start of a list paragraph changes the level; elsewhere inserts a tab', () => {
    let state = stateWith([para('Item', { numId: 'bullet', styleId: 'ListParagraph' })], 2)
    state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 2)))
    // cursor at start of paragraph content (pos 2: section 0 -> paragraph 1 -> content 2)
    state = run(state, tabCommand(1))
    expect(state.doc.firstChild!.firstChild!.attrs.numLevel).toBe(1)
    let plain = stateWith([para('Text')])
    plain = plain.apply(plain.tr.setSelection(TextSelection.create(plain.doc, 4)))
    plain = run(plain, tabCommand(1))
    let tabs = 0
    plain.doc.descendants(n => { if (n.type.name === 'tab') tabs++ })
    expect(tabs).toBe(1)
  })

  it('Backspace at the start of a list paragraph removes the label but keeps the indent', () => {
    let state = stateWith([para('Item', { numId: 'decimal', styleId: 'ListParagraph' })])
    state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 2)))
    state = run(state, backspaceListLabel)
    const p = state.doc.firstChild!.firstChild!
    expect(p.attrs.numId).toBeNull()
    expect(p.attrs.indentLeft).toBe(36)
  })

  it('Tab moves between table cells and adds a row in the last cell', () => {
    const cell = (t: string) => schema.nodes.table_cell.create({ colwidth: [100] }, para(t))
    const table = schema.nodes.table.create(null, [schema.nodes.table_row.create(null, [cell('a'), cell('b')])])
    let state = createEditorState(createDocument([table, para('after')]), editorPlugins())
    // inside the first cell's paragraph: section(0) table(1) row(2) cell(3) para(4) text(5)
    state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 5)))
    state = run(state, tabCommand(1))
    expect(state.selection.$from.parent.textContent).toBe('b')
    state = run(state, tabCommand(1))
    expect(state.doc.firstChild!.firstChild!.childCount).toBe(2)
    expect(state.selection.$from.parent.textContent).toBe('')
    state = run(state, tabCommand(-1))
    expect(state.selection.$from.parent.textContent).toBe('b')
  })

  it('search highlights map through edits', () => {
    let state = stateWith([para('find me find me')])
    state = state.apply(state.tr.setMeta(searchKey, { ranges: [{ from: 2, to: 6 }, { from: 10, to: 14 }], active: 1 }))
    expect(searchKey.getState(state)!.decorations.find()).toHaveLength(2)
    state = state.apply(state.tr.insertText('XX', 2))
    expect(searchKey.getState(state)!.decorations.find()[1].from).toBe(12)
    state = state.apply(state.tr.setMeta(searchKey, { ranges: [], active: -1 }))
    expect(searchKey.getState(state)!.decorations.find()).toHaveLength(0)
  })

  it('input rules turn "* " into a bulleted list', () => {
    const state = stateWith([para('')])
    const view = new EditorView(document.createElement('div'), { state, dispatchTransaction(tr) { view.updateState(view.state.apply(tr)) } })
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 2)))
    const handled = view.someProp('handleTextInput', f => { view.dispatch(view.state.tr.insertText('*', 2)); return f(view, 3, 3, ' ', () => view.state.tr.insertText(' ', 3)) })
    expect(handled).toBe(true)
    expect(view.state.doc.firstChild!.firstChild!.attrs.numId).toBe('bullet')
    expect(view.state.doc.firstChild!.firstChild!.textContent).toBe('')
    view.destroy()
  })

  it('mounts a view with all node views (no layout engine needed)', () => {
    const s = schema
    const doc = createDocument([
      s.nodes.paragraph.create(null, [s.text('a'), s.nodes.tab.create(), s.nodes.field.create({ fieldType: 'PAGE' }), s.nodes.footnote.create({ id: 'n1' }), s.nodes.equation.create({ latex: 'x^2' }),
        s.nodes.shape.create({ kind: 'ellipse', text: 'Hi' }), s.nodes.chart.create({ series: [{ name: 'a', values: [1, 2] }], categories: ['x', 'y'] }), s.nodes.bookmark.create({ name: 'bm' }),
        s.text('link', [s.marks.link.create({ href: 'https://example.com' })]), s.text('ins', [s.marks.insertion.create({ id: 'r1', author: 'Ann' })])]),
      s.nodes.toc.create({ entries: [{ text: 'Intro', level: 1, target: null, page: 1 }] }),
      s.nodes.page_break.create(),
      s.nodes.table.create(null, [s.nodes.table_row.create(null, [s.nodes.table_cell.create(null, para('c'))]), s.nodes.table_row.create(null, [])])
    ])
    const state = createEditorState(doc, editorPlugins())
    const host = document.createElement('div')
    document.body.appendChild(host)
    const view = new EditorView(host, { state, nodeViews: createNodeViews(), markViews })
    expect(host.querySelector('.q-tab')).toBeTruthy()
    expect(host.querySelector('sup.q-note-ref')?.textContent).toBe('1')
    expect(host.querySelector('.q-chart svg')).toBeTruthy()
    expect(host.querySelector('.q-shape svg')).toBeTruthy()
    expect(host.querySelector('.q-toc-entry')?.textContent).toContain('Intro')
    expect(host.querySelector('ins.q-ins')?.getAttribute('style')).toContain('--rev-color')
    expect(host.querySelector('section.q-section')?.getAttribute('style')).toMatch(/width: ?816px/)
    view.destroy()
  })
})
