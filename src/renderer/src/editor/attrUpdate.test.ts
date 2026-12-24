// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { EditorView } from 'prosemirror-view'
import type { EditorState, Transaction } from 'prosemirror-state'
import { schema } from '@core/model/schema'
import { createDocument } from '@core/model/document'
import { createEditorState } from '@core/model/state'
import { editorPlugins } from './plugins'
import { createNodeViews, markViews } from './nodeviews'
import { updateView } from './attrUpdate'

const para = (text: string, attrs?: object) => schema.nodes.paragraph.create(attrs, text ? schema.text(text) : null)
const field = (fieldType: string) => schema.nodes.paragraph.create(null, schema.nodes.field.create({ fieldType, result: 'old' }))

function open(blocks: ReturnType<typeof para>[]) {
  const host = document.body.appendChild(document.createElement('div'))
  const view = new EditorView(host, { state: createEditorState(createDocument(blocks), editorPlugins()), nodeViews: createNodeViews(), markViews })
  const run = (f: (s: EditorState) => Transaction) => { updateView(view, view.state.apply(f(view.state))) }
  return { view, run, meta: (m: object) => run(s => s.tr.setDocAttribute('metadata', { ...s.doc.attrs.metadata, ...m })) }
}
/** The view must look exactly like one made from scratch for the same state. */
function sameAsFresh(view: EditorView) {
  const fresh = new EditorView(document.createElement('div'), { state: view.state, nodeViews: createNodeViews(), markViews })
  expect(view.dom.innerHTML).toBe(fresh.dom.innerHTML)
  fresh.destroy()
}

describe('document attribute changes', () => {
  it('keeps the drawn document on save, comment and list changes', () => {
    const { view, run, meta } = open([para('one'), para('two'), field('TITLE')])
    const first = view.dom.querySelector('p')
    meta({ modified: '2030-01-01T00:00:00Z', lastModifiedBy: 'X', revision: 9 })
    expect(view.dom.querySelector('p')).toBe(first)
    run(s => s.tr.setDocAttribute('comments', [{ id: 'c1', author: 'A', text: 'hi' }]))
    expect(view.dom.querySelector('p')).toBe(first)
    sameAsFresh(view)
    // Editing afterwards still works on the kept view.
    run(s => s.tr.insertText('X', 2))
    expect(view.dom.querySelector('p')!.textContent).toBe('Xone')
    sameAsFresh(view)
    view.destroy()
  })

  it('shows changed list labels without a redraw', () => {
    const { view, run } = open([para('plain'), para('item', { numId: 'decimal', numLevel: 0 })])
    const first = view.dom.querySelector('p'), before = view.dom.innerHTML
    run(s => s.tr.setDocAttribute('numbering', s.doc.attrs.numbering.map((d: { levels: object[] }) => ({ ...d, levels: d.levels.map(l => ({ ...l, text: '§%1' })) }))))
    expect(view.dom.innerHTML).not.toBe(before)
    expect(view.dom.querySelector('p')).toBe(first)
    sameAsFresh(view)
    view.destroy()
  })

  it('redraws when something drawn changes', () => {
    const { view, meta } = open([para('one'), field('TITLE')])
    meta({ title: 'New title' })
    expect(view.dom.textContent).toContain('New title')
    sameAsFresh(view)
    view.destroy()
    const other = open([para('one'), field('SAVEDATE')])
    const first = other.view.dom.querySelector('p')
    other.meta({ modified: '2030-01-01T00:00:00Z' })
    expect(other.view.dom.querySelector('p')).not.toBe(first)
    other.view.destroy()
  })
})
