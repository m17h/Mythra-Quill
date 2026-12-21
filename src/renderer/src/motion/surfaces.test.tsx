// @vitest-environment jsdom
/**
 * Every transient surface opens with its motion kind, stays mounted (inert, data-state="closing") for
 * the exit duration, then unmounts — and closes instantly with File › Options › Reduce animations.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { useUi } from '@renderer/state/ui'
import { useSettings } from '@renderer/state/settings'
import { registerAllCommands } from '@renderer/commands/actions'
import { MenuHost, PopupHost } from '@renderer/menus/Menu'
import { Dialogs } from '@renderer/dialogs/Dialogs'
import { Backstage } from '@renderer/backstage/Backstage'
import { MOTION } from './presence'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
beforeAll(() => {
  registerAllCommands()
  // The Options page shows the app version and a Check for Updates button.
  ;(window as unknown as { api: unknown }).api = { app: { version: () => Promise.resolve('0.0.0'), checkForUpdates: () => Promise.resolve() } }
})

let root: Root | null = null
let host: HTMLDivElement
function mount(el: React.ReactNode): void {
  host = document.createElement('div'); document.body.append(host)
  root = createRoot(host)
  act(() => root!.render(el))
}
beforeEach(() => {
  vi.useFakeTimers()
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1200 })
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 })
})
afterEach(() => {
  act(() => useUi.getState().set({ menu: null, popup: null, dialog: null, backstage: null }))
  act(() => { vi.runOnlyPendingTimers() })
  act(() => root?.unmount()); root = null; host?.remove()
  vi.useRealTimers()
  useSettings.getState().update({ reduceMotion: false })
})
const tick = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })
const q = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel)

describe('menus', () => {
  it('pops a menu in and out, and a submenu beside its item', () => {
    mount(<MenuHost />)
    act(() => useUi.getState().set({ menu: { x: 20, y: 30, items: [{ label: 'Alpha', action: () => {} }, { label: 'More', submenu: [{ label: 'Inner', action: () => {} }] }] } }))
    const menu = q('.menu')!
    expect(menu.dataset.motion).toBe('pop')
    expect(menu.dataset.state).toBe('open')
    const more = [...menu.querySelectorAll<HTMLElement>('.menu-item')].find(li => li.textContent?.includes('More'))!
    act(() => { more.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })) })
    const menus = () => [...document.querySelectorAll<HTMLElement>('.menu')]
    expect(menus()).toHaveLength(2)
    const sub = menus()[1]
    // Portalled to <body> so the parent's transform animation cannot offset it.
    expect(sub.parentElement).toBe(document.body)
    expect(sub.dataset.placement).toBe('right')
    act(() => useUi.getState().set({ menu: null }))
    // The open submenu animates out together with its parent.
    expect(menus().map(m => m.dataset.state)).toEqual(['closing', 'closing'])
    expect(menu.hasAttribute('inert')).toBe(true)
    tick(MOTION.fast)
    expect(menus()).toHaveLength(0)
  })

  it('pops a ribbon popup (palette/gallery) in and out, rising when flipped above its anchor', () => {
    mount(<PopupHost />)
    act(() => useUi.getState().set({ popup: { x: 100, y: 780, id: 'p', render: () => <div className="palette">swatches</div>, anchor: { left: 100, top: 750, right: 130, bottom: 778 } } }))
    const pop = q('.popup')!
    expect(pop.dataset.state).toBe('open')
    expect(pop.dataset.motion).toBe('pop')
    act(() => useUi.getState().set({ popup: null }))
    expect(q('.popup')?.dataset.state).toBe('closing')
    tick(MOTION.fast)
    expect(q('.popup')).toBeNull()
  })

  it('closes instantly with Reduce animations on', () => {
    useSettings.getState().update({ reduceMotion: true })
    mount(<MenuHost />)
    act(() => useUi.getState().set({ menu: { x: 20, y: 30, items: [{ label: 'Alpha', action: () => {} }] } }))
    expect(q('.menu')).toBeTruthy()
    act(() => useUi.getState().set({ menu: null }))
    expect(q('.menu')).toBeNull()
  })
})

describe('dialogs', () => {
  it('fades the backdrop and scales the box, staying inert while closing', () => {
    mount(<Dialogs />)
    act(() => useUi.getState().openDialog({ type: 'message', title: 'Hello', message: 'World' }))
    const backdrop = q('.modal-backdrop')!, box = q('.modal')!
    expect(backdrop.dataset.motion).toBe('fade')
    expect(box.dataset.motion).toBe('dialog')
    expect(box.dataset.state).toBe('open')
    act(() => useUi.getState().closeDialog())
    expect(q('.modal')?.dataset.state).toBe('closing')
    expect(q('.modal-backdrop')?.hasAttribute('inert')).toBe(true)
    tick(MOTION.fast)
    expect(q('.modal')).toBeNull()
  })

  it('a dialog opened while another animates out is a fresh instance', () => {
    mount(<Dialogs />)
    act(() => useUi.getState().openDialog({ type: 'message', title: 'One', message: '1' }))
    act(() => useUi.getState().closeDialog())
    act(() => useUi.getState().openDialog({ type: 'message', title: 'Two', message: '2' }))
    const boxes = document.querySelectorAll<HTMLElement>('.modal')
    expect(boxes).toHaveLength(1)
    expect(boxes[0].getAttribute('aria-label')).toBe('Two')
    expect(boxes[0].dataset.state).toBe('open')
  })
})

describe('backstage', () => {
  it('slides in and out, and its Options page toggles Reduce animations', () => {
    mount(<Backstage />)
    act(() => useUi.getState().set({ backstage: 'settings' }))
    const bs = q('.backstage')!
    expect(bs.dataset.state).toBe('open')
    expect(bs.querySelector('.bs-page-wrap')).toBeTruthy()
    const toggle = [...bs.querySelectorAll('label.bs-option')].find(l => l.textContent?.includes('Reduce animations'))!
    expect(toggle.textContent).toContain('Mythra Quill also follows your system')
    const box = toggle.querySelector('input')!
    expect(box.checked).toBe(false)
    act(() => useUi.getState().set({ backstage: null }))
    expect(q('.backstage')?.dataset.state).toBe('closing')
    tick(MOTION.base)
    expect(q('.backstage')).toBeNull()

    act(() => useUi.getState().set({ backstage: 'settings' }))
    act(() => { q<HTMLInputElement>('label.bs-option input')!.click() })
    expect(useSettings.getState().reduceMotion).toBe(true)
    expect(document.documentElement.hasAttribute('data-reduce-motion')).toBe(true)
    act(() => useUi.getState().set({ backstage: null }))
    expect(q('.backstage')).toBeNull()
  })
})
