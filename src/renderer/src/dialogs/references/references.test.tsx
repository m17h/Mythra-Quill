// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { TextSelection, type Command } from 'prosemirror-state'
import * as core from '@core/commands'
import { createDocument, plainText } from '@core/model/document'
import { defaultStyleSheet } from '@core/model/styles'
import { schema } from '@core/model/schema'
import { useDoc } from '@renderer/state/doc'
import { useUi } from '@renderer/state/ui'
import { registerAllCommands } from '@renderer/commands/actions'
import { Dialogs } from '@renderer/dialogs/Dialogs'
import { renderGeneratedList } from '@renderer/editor/generatedList'
import { isListPos, listLine, listLineCount, ListLayouts } from '@renderer/editor/layout/listLines'
import { masterSources, removeFromMaster, saveToMaster } from '@renderer/state/masterSources'
import { bibliographyMenu, citationStyleMenu, insertCitationMenu } from '@renderer/toolbar/referenceMenus'
import type { ReferenceDialogState } from './state'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
beforeAll(() => registerAllCommands())

const smith = { tag: 'Smi20', type: 'Book', authors: [{ first: 'John', last: 'Smith' }], title: 'Rivers', year: '2020', fields: { Publisher: 'Norton' } }
const p = (text: string) => schema.nodes.paragraph.create(null, text ? schema.text(text) : null)
const run = (c: Command) => { const { state, dispatch } = useDoc.getState(); expect(c(state, dispatch)).toBe(true) }
const cursor = (pos: number) => { const { state, dispatch } = useDoc.getState(); dispatch(state.tr.setSelection(TextSelection.create(state.doc, pos))) }
beforeEach(() => {
  localStorage.clear()
  const cell = (t: string) => schema.nodes.table_cell.create(null, p(t))
  useDoc.getState().setDocument(createDocument([p('Hello'), schema.nodes.table.create(null, ['4', '5', ''].map(t => schema.nodes.table_row.create(null, cell(t)))), p('End')]))
  run(core.saveSource(smith))
})

describe('master source list', () => {
  it('stores, replaces and removes sources by tag and survives damaged data', () => {
    expect(masterSources()).toEqual([])
    saveToMaster([smith]); saveToMaster([{ ...smith, tag: 'smi20', title: 'Lakes' }]); expect(masterSources().map(s => s.title)).toEqual(['Lakes'])
    saveToMaster([{ ...smith, tag: 'New' }], 'smi20'); expect(masterSources().map(s => s.tag)).toEqual(['New'])
    removeFromMaster(['NEW']); expect(masterSources()).toEqual([])
    localStorage.setItem('quill.sources', '{oops'); expect(masterSources()).toEqual([])
  })
})

describe('reference menus', () => {
  it('list the document sources, the current style and its bibliography heading', () => {
    expect(insertCitationMenu().some(i => i.arg === 'Smi20')).toBe(true)
    run(core.setCitationStyle('mla'))
    expect(citationStyleMenu().filter(i => i.checked).map(i => i.arg)).toEqual(['mla'])
    expect(bibliographyMenu()[1].label).toBe('Works Cited')
  })
})

describe('generated lists', () => {
  const list = (attrs: object) => schema.nodes.toc.create(attrs)
  it('draw entries with page numbers, leaders and italics', () => {
    const dom = document.createElement('div')
    renderGeneratedList(dom, list({ kind: 'toc', title: 'Contents', leader: 'dot', entries: [{ text: 'One', level: 1, target: 'a', page: 2 }] }), defaultStyleSheet(), { pages: { a: 7 } })
    expect(dom.querySelector('.q-toc-text')?.textContent).toBe('One'); expect(dom.querySelector('.q-toc-page')?.textContent).toBe('7'); expect(dom.querySelector('.q-leader-dot')).toBeTruthy()
    renderGeneratedList(dom, list({ kind: 'bibliography', title: '', entries: [{ text: 'Smith. Rivers.', level: 1, target: null, page: null, runs: [{ text: 'Smith. ' }, { text: 'Rivers', italic: true }] }] }), defaultStyleSheet())
    expect([...dom.querySelectorAll('span')].find(s => s.textContent === 'Rivers')?.style.fontStyle).toBe('italic')
  })
  it('give each line its own place between the list and the next block', () => {
    const node = list({ title: 'Contents', entries: Array.from({ length: 200 }, (_, i) => ({ text: `${i}`, level: 1 })) }), n = listLineCount(node)
    expect(n).toBe(201)
    for (const i of [0, 1, 100, 200]) { const pos = 5000 + (i + 1) / (n + 1); expect(isListPos(pos)).toBe(true); expect(Math.floor(pos)).toBe(5000); expect(listLine(node, pos)).toBe(i) }
    const layouts = new ListLayouts(); layouts.addBreak(node, 5000 + 11 / (n + 1), 'k', () => document.createElement('div')); layouts.addShift(node, 5000 + 11 / (n + 1), 5001, 'left:1px')
    expect(layouts.get(5000)).toMatchObject({ breaks: [{ line: 10 }], shifts: [{ from: 10, to: Infinity }] }); expect(layouts.get(1)).toBeUndefined()
  })
})

describe('reference dialogs', () => {
  let root: Root | null = null, host: HTMLElement
  const open = async (d: ReferenceDialogState, title: string) => {
    host = document.createElement('div'); document.body.append(host); root = createRoot(host)
    await act(async () => root!.render(<Dialogs />))
    await act(async () => useUi.getState().openDialog(d))
    await vi.waitFor(() => expect(document.querySelector(`.modal[aria-label="${title}"]`)).toBeTruthy(), { timeout: 5000 })
    return document.querySelector<HTMLElement>('.modal')!
  }
  const press = (box: HTMLElement, label: string) => act(async () => [...box.querySelectorAll('button')].find(b => b.textContent === label)!.click())
  afterEach(async () => { await act(async () => useUi.getState().set({ dialog: null })); await act(async () => root?.unmount()); root = null; host?.remove() })

  it('all open', async () => {
    const all: [ReferenceDialogState, string][] = [
      [{ type: 'citation' }, 'Insert Citation'], [{ type: 'source' }, 'Create Source'], [{ type: 'source', tag: 'Smi20' }, 'Edit Source'], [{ type: 'toc' }, 'Table of Contents'],
      [{ type: 'tableOfFigures' }, 'Table of Figures'], [{ type: 'index' }, 'Index'], [{ type: 'markIndexEntry' }, 'Mark Index Entry']
    ]
    for (const [d, title] of all) { await open(d, title); await act(async () => useUi.getState().set({ dialog: null })); await act(async () => root?.unmount()); root = null; host.remove() }
  })
  it('Manage Sources lists the document sources without looping', async () => { expect((await open({ type: 'manageSources' }, 'Source Manager')).textContent).toContain('Rivers') })
  it('Formula suggests SUM(ABOVE) and inserts the result', async () => {
    let at = 0; useDoc.getState().state.doc.descendants((n, pos) => { if (n.type.name === 'table_cell') at = pos + 2; return true })
    cursor(at)
    const box = await open({ type: 'formula' }, 'Formula')
    expect([...box.querySelectorAll('input')].some(i => i.value === '=SUM(ABOVE)')).toBe(true)
    await press(box, 'OK')
    expect(plainText(useDoc.getState().state.doc)).toContain('9')
  })
})
