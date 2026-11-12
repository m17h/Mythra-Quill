// @vitest-environment jsdom
/**
 * Dialog modules are lazy chunks. Opening one renders nothing until its chunk arrives (no flash), shows
 * a small loading box only when that takes longer than SLOW_DIALOG_MS, and the loaded dialog still
 * opens with its dialog motion.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { useUi } from '@renderer/state/ui'
import { registerAllCommands } from '@renderer/commands/actions'
import { Dialogs, SLOW_DIALOG_MS } from './Dialogs'

// A chunk that never finishes loading.
vi.mock('./SortDialog', () => new Promise(() => {}))

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
beforeAll(() => registerAllCommands())

let root: Root | null = null
let host: HTMLDivElement
const q = (sel: string) => document.querySelector<HTMLElement>(sel)
async function mount(): Promise<void> {
  host = document.createElement('div'); document.body.append(host)
  root = createRoot(host)
  await act(async () => root!.render(<Dialogs />))
}
afterEach(async () => {
  await act(async () => useUi.getState().set({ dialog: null }))
  await act(async () => root?.unmount()); root = null; host?.remove()
  vi.useRealTimers()
})

describe('lazy dialogs', () => {
  it('loads a dialog chunk on demand and opens it with dialog motion', async () => {
    await mount()
    await act(async () => useUi.getState().openDialog({ type: 'wordCount' }))
    await vi.waitFor(() => expect(q('.modal[aria-label="Word Count"]')).toBeTruthy(), { timeout: 5000 })
    const box = q('.modal')!
    expect(box.dataset.motion).toBe('dialog')
    expect(box.dataset.state).toBe('open')
    expect(q('.modal-backdrop')?.dataset.motion).toBe('fade')
  })

  it('reopens a loaded dialog in the same commit (no chunk wait, no Suspense reveal delay)', async () => {
    await mount()
    await act(async () => useUi.getState().openDialog({ type: 'zoom' }))
    await vi.waitFor(() => expect(q('.modal[aria-label="Zoom"]')).toBeTruthy(), { timeout: 5000 })
    await act(async () => useUi.getState().set({ dialog: null }))
    act(() => useUi.getState().openDialog({ type: 'zoom' }))
    expect(q('.modal[aria-label="Zoom"]')?.dataset.state).toBe('open')
  })

  it('shows nothing while a chunk loads, then a loading box after the delay', async () => {
    vi.useFakeTimers()
    await mount()
    await act(async () => useUi.getState().openDialog({ type: 'sort' }))
    expect(q('.modal')).toBeNull()
    await act(async () => { vi.advanceTimersByTime(SLOW_DIALOG_MS - 10) })
    expect(q('.modal')).toBeNull()
    await act(async () => { vi.advanceTimersByTime(20) })
    expect(q('.modal')?.getAttribute('aria-label')).toBe('Loading…')
    expect(q('[role="status"]')?.textContent).toContain('Loading')
  })

  it('keeps confirmations in the entry: a message dialog renders synchronously', () => {
    host = document.createElement('div'); document.body.append(host)
    root = createRoot(host)
    act(() => root!.render(<Dialogs />))
    act(() => useUi.getState().openDialog({ type: 'message', title: 'Hello', message: 'World' }))
    expect(q('.modal[aria-label="Hello"]')).toBeTruthy()
  })
})
