// @vitest-environment jsdom
/**
 * Regression: ribbon combobox lists (font name / size) were rendered inside .ribbon-body (overflow-x:auto;
 * overflow-y:hidden), so they were clipped, and scrollIntoView() on the active item scrolled the ribbon and
 * the page, pushing the title bar/ribbon up. The list must be portalled to <body> with fixed positioning
 * and must never call scrollIntoView or scroll any ancestor.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { RCombo } from './controls'
import { placeFloating } from '@renderer/state/ui'
import { MOTION } from '@renderer/motion/presence'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
let ribbon: HTMLDivElement
const rect = (left: number, top: number, width: number, height: number): DOMRect =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect

beforeEach(() => {
  ribbon = document.createElement('div')
  ribbon.className = 'ribbon-body'
  ribbon.style.cssText = 'overflow-x:auto;overflow-y:hidden;height:98px'
  document.body.append(ribbon)
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1200 })
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 })
})
afterEach(() => { act(() => root?.unmount()); root = null; ribbon.remove(); vi.restoreAllMocks(); vi.useRealTimers(); document.documentElement.removeAttribute('data-reduce-motion') })

/** The list pops out (still mounted, data-state=closing, inert) for MOTION.fast, then unmounts. */
function expectClosesAfterExit(): void {
  const list = document.querySelector('.rb-combo-list')
  expect(list?.getAttribute('data-state')).toBe('closing')
  expect(list?.hasAttribute('inert')).toBe(true)
  act(() => { vi.advanceTimersByTime(MOTION.fast) })
  expect(document.querySelector('.rb-combo-list')).toBeNull()
}

function mountCombo(onCommit = vi.fn()) {
  root = createRoot(ribbon)
  act(() => root!.render(<RCombo label="Font Size" width={52} value="12" options={['8', '9', '10', '11', '12', '14', '16']} onCommit={onCommit} />))
  const combo = ribbon.querySelector<HTMLElement>('.rb-combo')!
  // jsdom has no layout: give the anchor and the ribbon real rects.
  vi.spyOn(combo, 'getBoundingClientRect').mockReturnValue(rect(300, 60, 52, 24))
  vi.spyOn(ribbon, 'getBoundingClientRect').mockReturnValue(rect(0, 34, 1200, 98))
  return { combo, onCommit }
}

describe('RCombo list portal', () => {
  it('portals the open list to <body> with fixed coordinates below the anchor', () => {
    const scrollSpy = vi.fn()
    Element.prototype.scrollIntoView = scrollSpy
    mountCombo()
    act(() => ribbon.querySelector<HTMLButtonElement>('.rb-combo-arrow')!.click())
    const list = document.querySelector<HTMLUListElement>('.rb-combo-list')!
    expect(list).toBeTruthy()
    expect(ribbon.contains(list)).toBe(false)
    expect(list.parentElement).toBe(document.body)
    expect(list.style.top).toBe('86px') // anchor bottom (84) + 2
    expect(list.style.left).toBe('300px')
    expect(parseFloat(list.style.maxHeight)).toBeLessThanOrEqual(800 - 84)
    expect(scrollSpy).not.toHaveBeenCalled()
    expect(ribbon.scrollTop).toBe(0)
    expect(document.documentElement.scrollTop).toBe(0)
    expect(list.querySelector('li.active')?.textContent).toBe('12')
  })

  it('commits a clicked option and closes; closes on outside mousedown', () => {
    vi.useFakeTimers()
    const { onCommit } = mountCombo()
    act(() => ribbon.querySelector<HTMLButtonElement>('.rb-combo-arrow')!.click())
    const opt = [...document.querySelectorAll<HTMLLIElement>('.rb-combo-list li')].find(li => li.textContent === '14')!
    act(() => { opt.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })) })
    expect(onCommit).toHaveBeenCalledWith('14')
    expectClosesAfterExit()
    act(() => ribbon.querySelector<HTMLButtonElement>('.rb-combo-arrow')!.click())
    expect(document.querySelector('.rb-combo-list')?.getAttribute('data-state')).toBe('open')
    expect(document.querySelector('.rb-combo-list')?.getAttribute('data-motion')).toBe('pop')
    act(() => { document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })) })
    expectClosesAfterExit()
  })

  it('opens upward when there is no room below, and closes when the anchor scrolls out of the ribbon', () => {
    vi.useFakeTimers()
    const { combo } = mountCombo()
    vi.spyOn(combo, 'getBoundingClientRect').mockReturnValue(rect(300, 700, 52, 24))
    act(() => ribbon.querySelector<HTMLButtonElement>('.rb-combo-arrow')!.click())
    const list = document.querySelector<HTMLUListElement>('.rb-combo-list')!
    expect(list.style.top).toBe('')
    expect(list.style.bottom).toBe('102px') // 800 - 700 + 2
    expect(list.dataset.placement).toBe('top') // rises from the anchor
    vi.spyOn(combo, 'getBoundingClientRect').mockReturnValue(rect(-200, 60, 52, 24))
    act(() => { ribbon.dispatchEvent(new Event('scroll')) })
    expectClosesAfterExit()
  })

  it('closes instantly with Reduce animations on', () => {
    document.documentElement.setAttribute('data-reduce-motion', '')
    mountCombo()
    act(() => ribbon.querySelector<HTMLButtonElement>('.rb-combo-arrow')!.click())
    expect(document.querySelector('.rb-combo-list')).toBeTruthy()
    act(() => { document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })) })
    expect(document.querySelector('.rb-combo-list')).toBeNull()
  })

  it('removes the portalled list when the combo unmounts (tab switch / ribbon collapse)', () => {
    mountCombo()
    act(() => ribbon.querySelector<HTMLButtonElement>('.rb-combo-arrow')!.click())
    expect(document.querySelector('.rb-combo-list')).toBeTruthy()
    act(() => root!.unmount()); root = null
    expect(document.querySelector('.rb-combo-list')).toBeNull()
  })
})

describe('placeFloating', () => {
  const anchor = { left: 100, top: 600, right: 160, bottom: 624 }
  it('keeps a box below its anchor when it fits', () => {
    expect(placeFloating(100, 626, 200, 100, 1200, 800, anchor)).toEqual({ x: 100, y: 626, maxHeight: 170 })
  })
  it('flips above the anchor when there is more room there', () => {
    const p = placeFloating(100, 626, 200, 300, 1200, 800, anchor)
    expect(p.y + 300).toBeLessThanOrEqual(anchor.top)
    expect(p.y).toBeGreaterThanOrEqual(4)
  })
  it('clamps horizontally into the viewport and caps height', () => {
    const p = placeFloating(1100, 626, 300, 2000, 1200, 800, { ...anchor, top: 20, bottom: 44 })
    expect(p.x).toBe(896)
    expect(p.y).toBe(46)
    expect(p.maxHeight).toBe(800 - 4 - 46)
  })
})
