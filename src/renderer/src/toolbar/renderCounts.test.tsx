// @vitest-environment jsdom
/**
 * Typing-performance regression guard: plain keystrokes must not re-render the chrome. Each control
 * subscribes to exactly the state it shows (toolbar/commandState.ts), so only controls whose state
 * really changed render; selection and formatting changes must still reach them.
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { act, Profiler } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { TextSelection } from 'prosemirror-state'
import { createDocument } from '@core/model/document'
import { schema } from '@core/model/schema'
import { createTable } from '@core/commands'
import { useDoc } from '@renderer/state/doc'
import { useUi } from '@renderer/state/ui'
import { registerAllCommands } from '@renderer/commands/actions'
import { run } from '@renderer/commands/registry'
import { Ribbon } from './Ribbon'
import { StatusBar } from '@renderer/statusbar/StatusBar'
import { TitleBar } from '@renderer/titlebar/TitleBar'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
beforeAll(() => registerAllCommands())

let root: Root | null = null
let host: HTMLDivElement
const renders: Record<string, number> = {}
const count = (id: string) => () => { renders[id] = (renders[id] ?? 0) + 1 }
function mountChrome(): HTMLDivElement {
  host = document.createElement('div'); document.body.append(host)
  root = createRoot(host)
  act(() => root!.render(<>
    <Profiler id="titlebar" onRender={count('titlebar')}><TitleBar /></Profiler>
    <Profiler id="ribbon" onRender={count('ribbon')}><Ribbon /></Profiler>
    <Profiler id="statusbar" onRender={count('statusbar')}><StatusBar /></Profiler>
  </>))
  return host
}
const reset = () => { for (const k of Object.keys(renders)) renders[k] = 0 }
afterEach(() => { act(() => root?.unmount()); host?.remove(); root = null; useUi.getState().set({ ribbonTab: 'home' }) })

const para = (text: string, attrs: Record<string, unknown> | null = null, marks: string[] = []) =>
  schema.nodes.paragraph.create(attrs, text ? schema.text(text, marks.map(m => schema.marks[m].create())) : undefined)
function caret(pos: number): void {
  const { state, dispatch } = useDoc.getState()
  act(() => dispatch(state.tr.setSelection(TextSelection.create(state.doc, pos))))
}
/** Document position of the first occurrence of `text`. */
function posOf(text: string): number {
  let at = -1
  useDoc.getState().state.doc.descendants((n, pos) => { if (at < 0 && n.isText && n.text!.includes(text)) at = pos + n.text!.indexOf(text); return at < 0 })
  return at
}
function type(n: number): void {
  for (let i = 0; i < n; i++) act(() => { const { state, dispatch } = useDoc.getState(); dispatch(state.tr.insertText('a')) })
}
const wait = (ms: number) => act(() => new Promise(r => setTimeout(r, ms)))
const $ = <T extends Element>(sel: string) => host.querySelector<T>(sel)!

describe('chrome render counts while typing', () => {
  it('50 plain keystrokes do not re-render the ribbon, and barely touch the title/status bars', async () => {
    useDoc.getState().setDocument(createDocument([para('Hello world'), para('Second paragraph here')]))
    caret(posOf('world') + 5)
    mountChrome()
    type(1) // the first edit legitimately flips Undo / dirty
    await wait(400)
    reset()
    type(50)
    const burst = { ...renders }
    await wait(400)
    console.info('[render counts] 50 keystrokes:', JSON.stringify(burst), 'after idle:', JSON.stringify(renders))
    expect(burst.ribbon ?? 0).toBe(0)
    expect(burst.titlebar ?? 0).toBe(0)
    expect(burst.statusbar ?? 0).toBeLessThanOrEqual(1)
    // Word count catches up once typing pauses.
    expect(renders.statusbar ?? 0).toBeLessThanOrEqual(2)
    expect(host.textContent).toContain('5 words')
    expect(useDoc.getState().state.doc.textContent.length).toBe(11 + 51 + 21)
  })

  it('still reflects bold, font, size, style, alignment and contextual tabs', async () => {
    const h1 = schema.nodes.paragraph.create({ styleId: 'Heading1' }, schema.text('Title'))
    useDoc.getState().setDocument(createDocument([para('plain text'), para('bold text', null, ['bold']), h1, createTable(2, 2)]))
    caret(posOf('plain'))
    mountChrome()
    const bold = () => $<HTMLButtonElement>('button[aria-label="Bold"]').getAttribute('aria-pressed')
    const font = () => $<HTMLInputElement>('input[aria-label="Font"]').value
    const size = () => $<HTMLInputElement>('input[aria-label="Font Size"]').value
    const style = () => host.querySelector('.style-gallery .style-tile.active')?.getAttribute('title')
    const pressed = (label: string) => $<HTMLButtonElement>(`button[aria-label="${label}"]`).getAttribute('aria-pressed')
    expect(bold()).toBe('false')
    expect(font()).toBe('Aptos')
    expect(style()).toBe('Normal')
    expect(pressed('Align Left')).toBe('true')

    // Selection moves into differently formatted text.
    caret(posOf('bold text') + 2)
    expect(bold()).toBe('true')
    caret(posOf('Title') + 1)
    expect(style()).toBe('Heading 1')
    expect(size()).not.toBe('12')

    // Formatting changes at the caret.
    caret(posOf('plain') + 1)
    reset()
    act(() => { run('format.bold') })
    expect(bold()).toBe('true')
    expect(renders.ribbon).toBeGreaterThan(0)
    act(() => { run('format.alignCenter') })
    expect(pressed('Center')).toBe('true')
    expect(pressed('Align Left')).toBe('false')
    act(() => { run('format.fontSize', 20) })
    expect(size()).toBe('20')
    act(() => { run('format.fontFamily', 'Georgia') })
    expect(font()).toBe('Georgia')

    // Contextual tabs follow the selection.
    expect(host.textContent).not.toContain('Table Design')
    const d = useDoc.getState().state.doc
    let cellPos = -1
    d.descendants((n, pos) => { if (cellPos < 0 && n.type.name === 'table_cell') cellPos = pos; return cellPos < 0 })
    caret(cellPos + 2)
    expect(host.textContent).toContain('Table Design')
    const tableTab = [...host.querySelectorAll<HTMLButtonElement>('.ribbon-tab')].find(b => b.textContent === 'Table Design')!
    act(() => tableTab.click())
    expect($('input[type="checkbox"]')).toBeTruthy()
    // Typing inside the table re-renders nothing in the ribbon either.
    reset()
    type(20)
    expect(renders.ribbon ?? 0).toBe(0)
    caret(posOf('plain') + 1)
    expect(host.textContent).not.toContain('Table Design')
    // Leaving the table drops the contextual tabs and falls back to Home.
    expect(host.querySelector('[data-tab="home"]')?.getAttribute('aria-selected')).toBe('true')
  })
})
