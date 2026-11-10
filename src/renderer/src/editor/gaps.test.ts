// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { EditorView } from 'prosemirror-view'
import { schema } from '@core/model/schema'
import { createDocument } from '@core/model/document'
import { createEditorState } from '@core/model/state'
import { defaultStyleSheet } from '@core/model/styles'
import { editorPlugins } from './plugins'
import { formattingKey, buildFormatting } from './formatting'
import { viewOptionsKey } from './options'
import { buildWidget, type WidgetPage, type WidgetSpec } from './widgets'
import { applyWrap, wrapShape } from './render'
import { createNodeViews, markViews } from './nodeviews'
import { setSplitView, toggleSplitView, isSplitView } from './split'
import { useEditorView } from './viewState'
import type { PlannedBreak, PlannedPage } from './layout/plan'

const P = (text: string, attrs: Record<string, unknown> = {}, marks: ReturnType<typeof schema.mark>[] = []) => schema.nodes.paragraph.create(attrs, text ? schema.text(text, marks) : null)
const rev = { id: 'r1', author: 'Alice', date: '2026-01-01' }

function decoAttrs(state: ReturnType<typeof createEditorState>) {
  return formattingKey.getState(state)!.decorations.find().map(d => ({ from: d.from, to: d.to, attrs: (d as unknown as { type: { attrs?: Record<string, string> } }).type.attrs ?? {} }))
}
const withMarkup = (state: ReturnType<typeof createEditorState>, markup: 'all' | 'simple' | 'none' | 'original') => state.apply(state.tr.setMeta(viewOptionsKey, { markup }))

describe('formatting decorations', () => {
  it('renders tracked paragraph marks, property changes and table rows', () => {
    const cell = (t: string) => schema.nodes.table_cell.create(null, [P(t)])
    const table = schema.nodes.table.create(null, [schema.nodes.table_row.create({ revision: { type: 'insert', ...rev } }, [cell('a')]), schema.nodes.table_row.create({ revision: { type: 'delete', ...rev } }, [cell('b')])])
    const doc = createDocument([P('one', { markRevision: { type: 'delete', ...rev } }), P('two'), P('three', { propRevision: { ...rev, before: { align: 'center' } } }), table])
    let state = createEditorState(doc, editorPlugins())
    const attrs = decoAttrs(state)
    const cls = attrs.map(a => a.attrs.class ?? '').join(' ')
    expect(cls).toContain('q-mark-del')
    expect(cls).toContain('q-merge-after-del')
    expect(cls).toContain('q-rev-bar')
    expect(cls).toContain('q-row-ins')
    expect(cls).toContain('q-row-del')
    // Original markup shows the paragraph formatting before the tracked change.
    state = withMarkup(state, 'original')
    const third = decoAttrs(state).find(a => (a.attrs.class ?? '').includes('q-prop-change'))!
    expect(third.attrs.style).toContain('text-align:center')
    state = withMarkup(state, 'all')
    expect(decoAttrs(state).find(a => (a.attrs.class ?? '').includes('q-prop-change'))!.attrs.style).toContain('text-align:left')
  })

  it('describes run formatting changes and reverts them in Original', () => {
    const fc = schema.marks.format_change.create({ ...rev, before: [] })
    let state = createEditorState(createDocument([P('bold now', {}, [schema.marks.bold.create(), fc])]), editorPlugins())
    const inline = decoAttrs(state).find(a => a.attrs.class === 'q-fmt-change')!
    expect(inline.attrs.title).toContain('Formatted: Bold')
    state = withMarkup(state, 'original')
    expect(decoAttrs(state).find(a => a.attrs.class === 'q-fmt-change')!.attrs.style).toContain('font-weight:400')
  })

  it('honours run_off against style formatting', () => {
    const off = schema.marks.run_off.create({ props: ['bold'] })
    const state = createEditorState(createDocument([P('Heading text', { styleId: 'Heading1' }, [off])]), editorPlugins())
    const inline = decoAttrs(state).find(a => a.from === 2 && (a.attrs.style ?? '').includes('font-weight:400'))
    expect(inline).toBeTruthy()
  })

  it('narrows multi-column sections to the first column and compensates margin collapsing', () => {
    const shaded = { shading: '#eeeeee', spaceAfter: 10, spaceBefore: 4 }
    const doc = createDocument([P('a', shaded), P('b', shaded)])
    const sec = doc.firstChild!
    const doc2 = doc.type.create(doc.attrs, [sec.type.create({ ...sec.attrs, columns: { count: 2, space: 36, separator: false } }, sec.content)])
    const state = createEditorState(doc2, editorPlugins())
    const f = buildFormatting(state)
    const all = f.decorations.find().map(d => (d as unknown as { type: { attrs?: Record<string, string> } }).type.attrs ?? {})
    const section = all.find(a => (a.class ?? '').includes('q-section'))!
    // 612 - 144 = 468pt text width, column = (468 - 36) / 2 = 216pt -> padding-right = 72 + 252 = 324pt
    expect(section.style).toContain(`padding-right:${324 * 96 / 72}px`)
    expect(section.class).toContain('q-sec-columns')
    const second = all.filter(a => (a.class ?? '').includes('q-p'))[1]
    expect(second.style).toContain('margin-top:14pt')
  })
})

describe('widgets', () => {
  const geom = { width: 816, height: 1056, marginTop: 96, marginBottom: 96, marginLeft: 96, marginRight: 96, headerDist: 48, footerDist: 48 }
  const page = (index: number, extra: Partial<PlannedPage> = {}): PlannedPage => ({ index, section: 0, pageInSection: index, number: index + 1, variant: 'default', startPos: 1, topZone: 96, bottomZone: 96, contentHeight: 864, notes: [], notesHeight: 0, vTop: 96, ...extra })
  const wp = (p: PlannedPage, endnotes: WidgetPage['endnotes'] = []): WidgetPage => ({ page: p, geom, header: null, footer: null, headerSource: -1, footerSource: -1, sectionId: 's', notes: [], endnotes, ctx: { sheet: defaultStyleSheet(), defaultTab: 36 } })
  const brk = (extra: Partial<PlannedBreak>): PlannedBreak => ({ kind: 'line', pos: 5, section: 0, pageBefore: 0, pageAfter: 1, fill: 100, blankPages: [], repeatHeader: null, height: 100 + 96 + 24 + 96, gapAfter: 0, ...extra })
  const spec = (b: PlannedBreak, extra: Partial<WidgetSpec> = {}): WidgetSpec => ({ brk: b, before: wp(page(0)), after: wp(page(1)), blanks: [], gap: 24, pageColor: null, watermark: null, columns: 1, showMarks: false, sectionLabel: null, ...extra })

  it('uses an inline-block widget in justified paragraphs and records its flow height', () => {
    const w = buildWidget(spec(brk({}), { inline: true }), 'span')
    expect(w.className).toContain('q-pbw-inline')
    expect(w.dataset.h).toBe(String(316))
    expect(w.dataset.pos).toBe('5')
  })
  it('defers negative pulls and counter-shifts widgets in shifted column regions', () => {
    const w = buildWidget(spec(brk({ fill: -500, height: -500 + 216 }), { counter: { x: -324, y: 800 }, deferPull: -500 } as Partial<WidgetSpec>), 'span')
    expect(w.style.marginTop).toBe('')
    expect(w.style.top).toBe('300px')
    expect(w.style.left).toBe('-324px')
    expect(w.dataset.h).toBe(String(216))
    expect(w.dataset.shift).toBe('1')
  })
  it('renders endnotes and extra endnote pages in the section-end widget', () => {
    const en = { id: 'e1', number: 1, kind: 'endnote' as const, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Endnote body' }] }] }
    const b = brk({ kind: 'sectionEnd', pageAfter: null, trailingPages: [1], trailingOffset: 0 })
    const w = buildWidget(spec(b, { before: wp(page(0), [en]), after: null, trailing: [wp(page(1), [en])], endnotesFirst: true }), 'div')
    expect(w.querySelectorAll('.q-endnotes')).toHaveLength(2)
    expect(w.querySelectorAll('.q-endnote-page')).toHaveLength(1)
    expect(w.querySelectorAll('.q-zone-top')).toHaveLength(1)
    expect(w.querySelectorAll('.q-zone-bottom')).toHaveLength(2)
  })
  it('marks in-cell widgets with their net flow height; spacers draw nothing', () => {
    const p = buildWidget(spec(brk({ kind: 'cell' }), { cell: { net: 42 } }), 'div')
    expect(p.dataset.cell).toBe('1')
    expect(p.dataset.net).toBe('42')
    const s = buildWidget(spec(brk({ kind: 'cell' }), { cell: { net: 0 }, blankSpacer: true }), 'div')
    expect(s.querySelector('.q-pbw-inner')).toBeNull()
  })
})

describe('object wrapping', () => {
  it('uses shape-outside for tight/through wrap and marks anchored objects', () => {
    const el = document.createElement('span')
    applyWrap(el, 'tight', null, { position: { h: { relative: 'margin', offset: 10 }, v: {} } as never, distance: { top: 0, right: 6, bottom: 0, left: 6 }, kind: 'ellipse' })
    expect(el.style.shapeOutside).toBe('ellipse(50% 50%)')
    expect(el.dataset.positioned).toBe('float')
    applyWrap(el, 'behind', null, { position: { h: { relative: 'page', offset: 0 }, v: {} } as never })
    expect(el.dataset.positioned).toBe('absolute')
    expect(el.classList.contains('q-wrap-behind')).toBe(true)
    applyWrap(el, 'inline', null)
    expect(el.dataset.positioned).toBeUndefined()
    expect(wrapShape({ position: { wrapPolygon: { points: [{ kind: 'start', x: 0, y: 0 }, { kind: 'lineTo', x: 10, y: 0 }, { kind: 'lineTo', x: 5, y: 10 }] } } })).toBe('polygon(0pt 0pt, 10pt 0pt, 5pt 10pt)')
    applyWrap(el, 'square', 'right', { distance: { top: 2, right: 4, bottom: 2, left: 8 } })
    expect(el.style.margin).toBe('2pt 0px 2pt 8pt')
  })
})

describe('TOC entries', () => {
  it('follow only on Ctrl/Cmd+Click (plain click is left to the editor)', () => {
    const toc = schema.nodes.toc.create({ entries: [{ text: 'Intro', level: 1, target: 'p1', page: 1 }] })
    const state = createEditorState(createDocument([toc, P('Intro', { id: 'p1', styleId: 'Heading1' })]), editorPlugins())
    const mount = document.createElement('div')
    document.body.appendChild(mount)
    const view = new EditorView(mount, { state, nodeViews: createNodeViews(), markViews })
    ;(document as unknown as { elementFromPoint: () => null }).elementFromPoint = () => null // jsdom lacks hit testing
    const entry = view.dom.querySelector<HTMLElement>('.q-toc-entry[data-target]')!
    expect(entry.title).toMatch(/(Ctrl|Cmd)\+Click to follow link/)
    const before = view.state.selection.from
    entry.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
    expect(view.state.selection.from).toBe(before)
    entry.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, ctrlKey: true }))
    expect(view.state.selection.$from.parent.textContent).toBe('Intro')
    view.destroy()
  })
})

describe('split view API', () => {
  it('toggles useEditorView.split', () => {
    setSplitView(true)
    expect(useEditorView.getState().split).toBe(true)
    toggleSplitView()
    expect(isSplitView()).toBe(false)
  })
})
