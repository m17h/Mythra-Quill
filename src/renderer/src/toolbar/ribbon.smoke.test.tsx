// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { TextSelection } from 'prosemirror-state'
import { createDocument } from '@core/model/document'
import { schema } from '@core/model/schema'
import { useDoc } from '@renderer/state/doc'
import { useUi, type MenuItem } from '@renderer/state/ui'
import { registerAllCommands } from '@renderer/commands/actions'
import { getCommand } from '@renderer/commands/registry'
import { Ribbon, MAIN_TABS } from './Ribbon'
import { StatusBar } from '@renderer/statusbar/StatusBar'
import * as menus from './menus'
import { QAT_ITEMS } from '@renderer/titlebar/TitleBar'
import { SHORTCUTS } from '@renderer/commands/keyboard'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
beforeAll(() => registerAllCommands())

let root: Root | null = null
let host: HTMLDivElement
function mount(el: React.ReactNode): HTMLDivElement {
  host = document.createElement('div'); document.body.append(host)
  root = createRoot(host)
  act(() => root!.render(el))
  return host
}
afterEach(() => { act(() => root?.unmount()); host?.remove(); root = null })

function loadText(): void {
  useDoc.getState().setDocument(createDocument([schema.nodes.paragraph.create(null, schema.text('Hello world'))]))
  const { state, dispatch } = useDoc.getState()
  dispatch(state.tr.setSelection(TextSelection.create(state.doc, 2, 7)))
}

describe('ribbon smoke test', () => {
  it('renders every tab without crashing and reflects bold state', () => {
    loadText()
    const el = mount(<Ribbon />)
    for (const [id, label] of MAIN_TABS) {
      const tab = [...el.querySelectorAll<HTMLButtonElement>('.ribbon-tab')].find(b => b.textContent === label)!
      act(() => tab.click())
      expect(useUi.getState().ribbonTab).toBe(id)
      expect(el.querySelector('.ribbon-body')?.children.length).toBeGreaterThan(0)
    }
    act(() => [...el.querySelectorAll<HTMLButtonElement>('.ribbon-tab')].find(b => b.textContent === 'Home')!.click())
    const bold = el.querySelector<HTMLButtonElement>('button[aria-label="Bold"]')!
    expect(bold.getAttribute('aria-pressed')).toBe('false')
    act(() => bold.click())
    expect(el.querySelector('button[aria-label="Bold"]')!.getAttribute('aria-pressed')).toBe('true')
    expect((el.querySelector('input[aria-label="Font"]') as HTMLInputElement).value).toBe('Aptos')
  })
  it('collapses on double-click of a tab', () => {
    const el = mount(<Ribbon />)
    const tab = el.querySelector<HTMLButtonElement>('.ribbon-tab')!
    act(() => { tab.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })) })
    expect(useUi.getState().ribbonCollapsed).toBe(true)
    expect(el.querySelector('.ribbon-body')).toBeNull()
    act(() => { useUi.getState().set({ ribbonCollapsed: false }) })
  })
  it('renders the status bar with page and word counts', () => {
    loadText()
    const el = mount(<StatusBar />)
    expect(el.textContent).toContain('Page 1 of 1')
    expect(el.textContent).toContain('1 of 2 words')
  })
})

describe('menus reference registered commands', () => {
  const collect = (items: MenuItem[]): string[] => items.flatMap(i => [...(i.command ? [i.command] : []), ...(i.submenu ? collect(i.submenu) : [])])
  it('every ribbon menu item, QAT entry and shortcut has a command', () => {
    loadText()
    const builders = Object.entries(menus).filter(([, v]) => typeof v === 'function') as [string, () => MenuItem[]][]
    const ids = new Set<string>()
    for (const [name, build] of builders) for (const id of collect(name === 'headerMenu' ? (build as unknown as (k: string) => MenuItem[])('header') : build())) ids.add(id)
    for (const id of Object.keys(QAT_ITEMS)) if (!id.startsWith('file.')) ids.add(id)
    for (const s of SHORTCUTS) ids.add(s.command)
    const missing = [...ids].filter(id => !getCommand(id))
    expect(missing).toEqual([])
  })
})
