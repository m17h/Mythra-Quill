// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { lazyComponent } from './lazyComponent'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
let root: Root | null = null
let host: HTMLDivElement
const render = (el: React.ReactNode) => act(() => { root!.render(el) })
const mount = () => { host = document.createElement('div'); document.body.append(host); root = createRoot(host) }
afterEach(() => { act(() => root?.unmount()); root = null; host?.remove(); vi.useRealTimers() })

function deferred<T>() { let resolve!: (v: T) => void; let reject!: (e: unknown) => void; const promise = new Promise<T>((a, b) => { resolve = a; reject = b }); return { promise, resolve, reject } }
const Hello = ({ name }: { name: string }) => <p className="hello">Hello {name}</p>

describe('lazyComponent', () => {
  it('shows the fallback until the chunk arrives, then renders without a Suspense reveal delay', async () => {
    const chunk = deferred<{ Hello: typeof Hello }>()
    const Lazy = lazyComponent(() => chunk.promise, m => m.Hello, { fallback: () => <span className="wait">…</span> })
    mount(); render(<Lazy name="Ada" />)
    expect(host.querySelector('.wait')).toBeTruthy()
    expect(Lazy.loaded()).toBeNull()
    vi.useFakeTimers() // no timers may be needed to reveal the content (React's Suspense throttle would need 300 ms)
    await act(async () => { chunk.resolve({ Hello }); await chunk.promise })
    expect(host.querySelector('.hello')?.textContent).toBe('Hello Ada')
    expect(Lazy.loaded()).toBe(Hello)
  })

  it('renders synchronously once loaded, and preloads once', async () => {
    const load = vi.fn(async () => ({ Hello }))
    const Lazy = lazyComponent(load, m => m.Hello)
    await Lazy.preload(); await Lazy.preload()
    expect(load).toHaveBeenCalledTimes(1)
    mount(); render(<Lazy name="Grace" />)
    expect(host.querySelector('.hello')?.textContent).toBe('Hello Grace')
  })

  it('reports a failed load and retries on the next mount', async () => {
    const onError = vi.fn()
    let fail = true
    const Lazy = lazyComponent(async () => { if (fail) throw new Error('offline'); return { Hello } }, m => m.Hello, { onError })
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    mount(); await act(async () => { root!.render(<Lazy name="Lin" />) })
    await vi.waitFor(() => expect(onError).toHaveBeenCalledTimes(1))
    expect(host.querySelector('.hello')).toBeNull()
    fail = false
    act(() => root!.unmount()); root = createRoot(host)
    await act(async () => { root!.render(<Lazy name="Lin" />) })
    await vi.waitFor(() => expect(host.querySelector('.hello')).toBeTruthy())
    quiet.mockRestore()
  })
})
