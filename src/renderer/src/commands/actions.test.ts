// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { TextSelection, NodeSelection } from 'prosemirror-state'
import * as core from '@core/commands'
import { createDocument, docAttrs } from '@core/model/document'
import { schema } from '@core/model/schema'
import { useDoc, newEditorState } from '@renderer/state/doc'
import { useUi } from '@renderer/state/ui'
import { useEditorView } from '@renderer/editor/viewState'
import { registerAllCommands } from './actions'
import { isChecked, isEnabled, run } from './registry'
import { borderPreset } from './actions/formatting'
import { stepZoom } from './actions/view'
import { contextualTabs } from '@renderer/toolbar/Ribbon'
import { editorMenuItems, spellingItems } from '@renderer/menus/editorMenu'

beforeAll(() => registerAllCommands())

const para = (text: string, attrs: Record<string, unknown> = {}) => schema.nodes.paragraph.create(attrs, text ? schema.text(text) : undefined)
function load(blocks = [para('Hello world'), para('Second paragraph')]): void {
  useDoc.getState().setDocument(createDocument(blocks))
}
function select(from: number, to = from): void {
  const { state, dispatch } = useDoc.getState()
  dispatch(state.tr.setSelection(TextSelection.create(state.doc, from, to)))
}
const state = () => useDoc.getState().state

beforeEach(() => { load(); useUi.setState({ dialog: null, rightPane: null, painter: null }); useEditorView.getState().set({ mode: 'print', zoom: 1 }) })

describe('formatting commands drive the document through @core/commands', () => {
  it('toggles bold on the selection and reflects the checked state', () => {
    select(3, 8)
    expect(isChecked('format.bold')).toBe(false)
    run('format.bold')
    expect(core.isMarkActive(state(), 'bold')).toBe(true)
    expect(isChecked('format.bold')).toBe(true)
    run('edit.undo')
    expect(core.isMarkActive(state(), 'bold')).toBe(false)
    expect(isEnabled('edit.redo')).toBe(true)
  })
  it('applies font size / family, alignment and line spacing', () => {
    select(3, 8)
    run('format.fontSize', 18)
    run('format.fontFamily', 'Georgia')
    run('format.alignCenter')
    run('format.lineSpacing', 2)
    const f = core.formattingAt(state())
    expect(f.fontSize).toBe(18)
    expect(f.fontFamily).toBe('Georgia')
    expect(f.align).toBe('center')
    expect(f.lineSpacing).toBe(2)
    expect(isChecked('format.alignCenter')).toBe(true)
    expect(isEnabled('format.fontSize', 0)).toBe(false)
  })
  it('applies Word heading shortcuts via styles', () => {
    select(3)
    run('format.heading2')
    expect(core.formattingAt(state()).styleId).toBe('Heading2')
    run('format.normal')
    expect(core.formattingAt(state()).styleId).toBe('Normal')
  })
  it('toggles bullets and reports the list kind', () => {
    select(3)
    run('format.bullets')
    expect(isChecked('format.bullets')).toBe(true)
    run('format.bullets')
    expect(isChecked('format.bullets')).toBe(false)
  })
  it('builds paragraph border presets', () => {
    expect(borderPreset('none', null)).toBeNull()
    expect(Object.keys(borderPreset('outside', null)!)).toEqual(['top', 'bottom', 'left', 'right'])
    const bottom = borderPreset('bottom', null)!
    expect(Object.keys(bottom)).toEqual(['bottom'])
    expect(borderPreset('bottom', bottom)).toBeNull()
  })
  it('is read-only in Read Mode', () => {
    select(3, 8)
    useEditorView.getState().set({ mode: 'read' })
    expect(isEnabled('format.bold')).toBe(false)
    expect(run('format.bold')).toBe(false)
    expect(core.isMarkActive(state(), 'bold')).toBe(false)
  })
})

describe('layout, review and insert commands', () => {
  it('sets margins presets, orientation and columns on the section', () => {
    select(3)
    run('layout.marginsPreset', 'narrow')
    run('layout.orientation', 'landscape')
    run('layout.columnsCount', 2)
    const sec = core.sectionAt(state())!.node.attrs
    expect(sec.margins.left).toBe(36)
    expect(sec.orientation).toBe('landscape')
    expect(sec.pageWidth).toBeGreaterThan(sec.pageHeight)
    expect(sec.columns.count).toBe(2)
    run('layout.paper', 'a4')
    expect(Math.round(core.sectionAt(state())!.node.attrs.pageHeight)).toBe(595)
  })
  it('toggles track changes and inserts a table / page break', () => {
    select(3)
    run('review.trackChanges')
    expect(docAttrs(state().doc).settings.trackChanges).toBe(true)
    run('review.trackChanges')
    run('insert.table', { rows: 2, cols: 3 })
    expect(core.isInTable(state())).toBe(true)
    expect(contextualTabs(state()).map(g => g.group)).toEqual(['Table Tools'])
    run('table.insertRowBelow')
    let rows = 0
    state().doc.descendants(n => { if (n.type.name === 'table_row') rows++; return true })
    expect(rows).toBe(3)
    const items = editorMenuItems(state()).map(i => i.label)
    expect(items).toContain('Table Properties…')
  })
  it('shows Picture Format for a selected image', () => {
    load([schema.nodes.paragraph.create(null, [schema.text('a'), schema.nodes.image.create({ src: 'data:image/png;base64,AAAA', width: 50, height: 20 })])])
    const { state: s, dispatch } = useDoc.getState()
    dispatch(s.tr.setSelection(NodeSelection.create(s.doc, 3)))
    expect(contextualTabs(state()).map(g => g.tabs[0][0])).toEqual(['pictureFormat'])
    run('picture.wrap', 'square')
    expect(state().doc.nodeAt(3)?.attrs.wrap).toBe('square')
  })
  it('opens dialogs and panes from commands', () => {
    run('format.font')
    expect(useUi.getState().dialog).toEqual({ type: 'font' })
    run('format.styles')
    expect(useUi.getState().rightPane).toBe('styles')
    run('format.styles')
    expect(useUi.getState().rightPane).toBeNull()
  })
  it('steps zoom like Word', () => {
    expect(stepZoom(1, 1)).toBe(1.1)
    expect(stepZoom(1, -1)).toBe(0.9)
    expect(stepZoom(5, 1)).toBe(5)
    expect(stepZoom(0.1, -1)).toBe(0.1)
  })
})

describe('context menu', () => {
  it('puts spelling suggestions first', () => {
    const items = editorMenuItems(newEditorState(), { misspelledWord: 'wrold', suggestions: ['world', 'would'] })
    expect(items[0].label).toBe('world')
    expect(items[1].label).toBe('would')
    expect(items.some(i => i.label === 'Add to Dictionary')).toBe(true)
    expect(spellingItems(null)).toEqual([])
    expect(spellingItems({ misspelledWord: 'zzq', suggestions: [] })[0].label).toBe('(No spelling suggestions)')
  })
})

describe('nested editor routing (header/footer/footnote sessions)', () => {
  it('sends text commands to the active nested editor and document commands to the body', async () => {
    const { setNestedApiForTests } = await import('@renderer/util/editorBridge')
    const { EditorState } = await import('prosemirror-state')
    let nestedState = EditorState.create({ doc: createDocument([para('Header text')]) })
    nestedState = nestedState.apply(nestedState.tr.setSelection(TextSelection.create(nestedState.doc, 2, 8)))
    const fake = { get state() { return nestedState }, dispatch(tr: import('prosemirror-state').Transaction) { nestedState = nestedState.apply(tr) }, isDestroyed: false, hasFocus: () => true, focus() {} }
    setNestedApiForTests({ getActiveNestedView: () => fake as never })
    try {
      select(3, 8)
      run('format.bold')
      expect(core.isMarkActive(nestedState, 'bold')).toBe(true)
      expect(core.isMarkActive(state(), 'bold')).toBe(false)
      expect(isChecked('format.bold')).toBe(true)
      run('layout.marginsPreset', 'wide')
      expect(core.sectionAt(state())!.node.attrs.margins.left).toBe(144)
    } finally { setNestedApiForTests(null) }
  })
})
