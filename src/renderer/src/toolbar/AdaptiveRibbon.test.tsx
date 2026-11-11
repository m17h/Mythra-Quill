// @vitest-environment jsdom
/**
 * AdaptiveRibbon wiring: the offscreen probe measures each reduction, the visible groups get the fitted
 * data-reduction, widening restores them, and a collapsed group opens as an animated popover that survives
 * clicks in child portals (palettes, menus), closes on commands and Escape, and keeps its dialog launcher.
 * jsdom has no layout, so group widths come from a per-reduction table.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { Bold, Search } from 'lucide-react'
import { AdaptiveGroup, AdaptiveRibbon } from './AdaptiveRibbon'
import { register, run, unregisterAll } from '@renderer/commands/registry'
import { useUi } from '@renderer/state/ui'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const WIDTHS: Record<string, number> = { full: 200, compact: 140, icons: 100, collapsed: 72 }
let available = 1000
const observers: (() => void)[] = []
let root: Root | null = null
let host: HTMLDivElement

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const w = this.classList.contains('rb-adaptive-group') ? WIDTHS[this.dataset.reduction ?? 'full'] : 0
    return { left: 0, top: 0, right: w, bottom: 90, width: w, height: 90, x: 0, y: 0, toJSON: () => ({}) } as DOMRect
  })
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get(this: HTMLElement) { return this.classList.contains('ribbon-body') ? available : 0 } })
  ;(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class { constructor(cb: () => void) { observers.push(cb) } observe() {} disconnect() {} }
  register([{ id: 'test.cmd', label: 'Test', run: () => {} }, { id: 'test.launch', label: 'Launch', run: () => {} }] as never)
})
afterEach(() => {
  act(() => root?.unmount()); root = null; host?.remove()
  observers.length = 0; available = 1000
  delete (HTMLElement.prototype as unknown as { clientWidth?: number }).clientWidth
  vi.restoreAllMocks(); unregisterAll()
  useUi.getState().set({ menu: null, popup: null })
})

function mount(): HTMLDivElement {
  host = document.createElement('div'); document.body.append(host)
  root = createRoot(host)
  act(() => root!.render(<AdaptiveRibbon label="home">
    <AdaptiveGroup label="Font" icon={Bold} priority={-1} launcher="test.launch"><button type="button" aria-label="Bold">B</button></AdaptiveGroup>
    <AdaptiveGroup label="Editing" icon={Search} compact><button type="button" aria-label="Find">F</button></AdaptiveGroup>
  </AdaptiveRibbon>))
  return host
}
const reductions = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>('.ribbon-body > .rb-adaptive-group')].map(g => g.dataset.reduction)
const resize = (w: number) => { available = w; act(() => observers.forEach(cb => cb())) }

describe('AdaptiveRibbon', () => {
  it('fits groups to the available width, secondary groups first, and restores them when widened', () => {
    const el = mount()
    expect(reductions(el)).toEqual(['full', 'full'])
    resize(350)
    expect(reductions(el)).toEqual(['full', 'compact'])
    resize(180)
    expect(reductions(el)).toEqual(['icons', 'collapsed'])
    resize(1000)
    expect(reductions(el)).toEqual(['full', 'full'])
    // The measurement probe never stays in the document.
    expect(document.querySelector('.ribbon-measure')).toBeNull()
  })

  it('opens a collapsed group as an animated popover that keeps child portals alive and closes on commands', () => {
    const el = mount()
    resize(140)
    expect(reductions(el)).toEqual(['collapsed', 'collapsed'])
    const trigger = el.querySelector<HTMLButtonElement>('.rb-group-trigger[aria-label="Font"]')!
    act(() => trigger.click())
    const layer = document.querySelector<HTMLElement>('.rb-group-layer')!
    expect(layer.dataset.motion).toBe('pop')
    expect(layer.dataset.state).toBe('open')
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    // Focus moves into the popup; the dialog launcher is still reachable there.
    expect(layer.contains(document.activeElement)).toBe(true)
    expect(layer.querySelector('.rb-launcher[aria-label="Font settings"]')).not.toBeNull()
    // A click inside a child portal (e.g. a colour palette opened from the popup) must not dismiss it.
    const child = document.createElement('div'); child.className = 'popup'; document.body.append(child)
    act(() => { child.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })) })
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    child.remove()
    // Running any command closes it (the layer then animates out).
    act(() => { run('test.cmd') })
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(document.querySelector<HTMLElement>('.rb-group-layer')?.dataset.state ?? 'closing').toBe('closing')
  })

  it('closes on Escape (with any child menu/popup) and returns focus to the group button', () => {
    const el = mount()
    resize(140)
    const trigger = el.querySelector<HTMLButtonElement>('.rb-group-trigger[aria-label="Editing"]')!
    act(() => trigger.click())
    act(() => useUi.getState().set({ popup: { x: 0, y: 0, id: 'x', render: () => null } }))
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })) })
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(useUi.getState().popup).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('closes on an outside mousedown', () => {
    const el = mount()
    resize(140)
    const trigger = el.querySelector<HTMLButtonElement>('.rb-group-trigger[aria-label="Font"]')!
    act(() => trigger.click())
    act(() => { document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })) })
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
  })
})
