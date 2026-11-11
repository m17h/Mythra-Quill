// @vitest-environment jsdom
/**
 * Motion primitives shared with Cellar: surfaces stay mounted with data-state="closing" for the exit
 * duration, then unmount; Reduce animations (or the OS setting) makes them close instantly.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { Exit, usePresentList } from './Exit'
import { MOTION, motionState, prefersReducedMotion, usePresence, usePresentValue } from './presence'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
let host: HTMLDivElement
function mount(el: React.ReactNode): void {
  host = document.createElement('div'); document.body.append(host)
  root = createRoot(host)
  act(() => root!.render(el))
}
beforeEach(() => { vi.useFakeTimers() })
afterEach(() => {
  act(() => root?.unmount()); root = null; host?.remove()
  vi.useRealTimers()
  document.documentElement.removeAttribute('data-reduce-motion')
})
const box = () => host.querySelector<HTMLElement>('.box')
const tick = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })

let setOpen: (v: boolean) => void = () => {}
function PresenceBox({ initial = false, exitMs }: { initial?: boolean; exitMs?: number }) {
  const [open, set] = useState(initial)
  setOpen = set
  const { mounted, closing } = usePresence(open, exitMs)
  return mounted ? <div className="box" data-motion="pop" data-state={motionState(closing)} /> : null
}

describe('usePresence', () => {
  it('mounts open, keeps the element closing for the exit duration, then unmounts', () => {
    mount(<PresenceBox />)
    expect(box()).toBeNull()
    act(() => setOpen(true))
    expect(box()?.dataset.state).toBe('open')
    act(() => setOpen(false))
    expect(box()?.dataset.state).toBe('closing')
    tick(MOTION.fast - 1)
    expect(box()?.dataset.state).toBe('closing')
    tick(1)
    expect(box()).toBeNull()
  })

  it('honours a custom exit duration and reopening mid-exit cancels the unmount', () => {
    mount(<PresenceBox initial exitMs={MOTION.base} />)
    act(() => setOpen(false))
    tick(MOTION.base - 20)
    act(() => setOpen(true))
    expect(box()?.dataset.state).toBe('open')
    tick(MOTION.base)
    expect(box()?.dataset.state).toBe('open')
  })

  it('closes instantly with Reduce animations on (data-reduce-motion)', () => {
    document.documentElement.setAttribute('data-reduce-motion', '')
    expect(prefersReducedMotion()).toBe(true)
    mount(<PresenceBox initial />)
    act(() => setOpen(false))
    expect(box()).toBeNull()
  })

  it('closes instantly when the OS asks for reduced motion', () => {
    const mm = vi.fn().mockReturnValue({ matches: true })
    vi.stubGlobal('matchMedia', mm)
    try {
      expect(prefersReducedMotion()).toBe(true)
      expect(mm).toHaveBeenCalledWith('(prefers-reduced-motion: reduce)')
    } finally { vi.unstubAllGlobals() }
  })
})

let setValue: (v: string | null) => void = () => {}
function ValueBox() {
  const [v, set] = useState<string | null>(null)
  setValue = set
  const { value, closing } = usePresentValue(v)
  return value ? <div className="box" data-state={motionState(closing)}>{value}</div> : null
}

describe('usePresentValue', () => {
  it('keeps rendering the last value while closing', () => {
    mount(<ValueBox />)
    act(() => setValue('first'))
    expect(box()?.textContent).toBe('first')
    act(() => setValue(null))
    expect(box()?.textContent).toBe('first')
    expect(box()?.dataset.state).toBe('closing')
    tick(MOTION.fast)
    expect(box()).toBeNull()
  })

  it('switches straight to a new value without closing', () => {
    mount(<ValueBox />)
    act(() => setValue('a'))
    act(() => setValue('b'))
    expect(box()?.textContent).toBe('b')
    expect(box()?.dataset.state).toBe('open')
  })
})

let setShow: (v: boolean) => void = () => {}
function ExitBox() {
  const [show, set] = useState(false)
  setShow = set
  return <Exit>{show && <div className="box" data-motion="drawer" data-state="open">drawer</div>}</Exit>
}

describe('Exit', () => {
  it('re-renders the last child as closing and inert, then removes it', () => {
    mount(<ExitBox />)
    expect(box()).toBeNull()
    act(() => setShow(true))
    expect(box()?.dataset.state).toBe('open')
    expect(box()?.hasAttribute('inert')).toBe(false)
    act(() => setShow(false))
    expect(box()?.dataset.state).toBe('closing')
    expect(box()?.hasAttribute('inert')).toBe(true)
    expect(box()?.textContent).toBe('drawer')
    tick(MOTION.fast)
    expect(box()).toBeNull()
  })
})

let setItems: (v: { id: string }[]) => void = () => {}
function ListBox() {
  const [items, set] = useState<{ id: string }[]>([{ id: 'a' }, { id: 'b' }, { id: 'c' }])
  setItems = set
  const shown = usePresentList(items, i => i.id)
  return <ul>{shown.map(({ item, closing }) => <li key={item.id} data-state={motionState(closing)}>{item.id}</li>)}</ul>
}

describe('usePresentList', () => {
  it('keeps removed items in place, flagged closing, until their exit finishes', () => {
    mount(<ListBox />)
    act(() => setItems([{ id: 'a' }, { id: 'c' }]))
    const rows = () => [...host.querySelectorAll('li')].map(li => `${li.textContent}:${li.dataset.state}`)
    expect(rows()).toEqual(['a:open', 'b:closing', 'c:open'])
    tick(MOTION.fast)
    expect(rows()).toEqual(['a:open', 'c:open'])
  })
})
