/** View Side by Side in this window: state from the main process, and scrolling in step with the other window. */
import { create } from 'zustand'
import { useEditorView } from '@renderer/editor/viewState'

export const useSideBySide = create<{ active: boolean; sync: boolean }>(() => ({ active: false, sync: false }))

const scroller = (): HTMLElement | null => document.querySelector<HTMLElement>('.editor-scroll:not(.q-split-scroll)')
/** Distances travel at 100% zoom, so two windows at different zooms still move by the same amount of page. */
export function installSideBySide(): () => void {
  const ws = window.api?.workspace
  if (!ws) return () => {}
  let last: { x: number; y: number; el: HTMLElement } | null = null
  // Scrolling we did ourselves on behalf of the other window; not sent back.
  let expected: { x: number; y: number } | null = null
  const zoom = (): number => useEditorView.getState().zoom || 1
  const onScroll = (e: Event): void => {
    const el = scroller()
    if (!el || e.target !== el) return
    const { active, sync } = useSideBySide.getState()
    const from = last?.el === el ? last : { x: el.scrollLeft, y: el.scrollTop, el }
    last = { x: el.scrollLeft, y: el.scrollTop, el }
    if (!active || !sync) return
    if (expected && Math.abs(expected.x - last.x) < 2 && Math.abs(expected.y - last.y) < 2) { expected = null; return }
    expected = null
    const dx = (last.x - from.x) / zoom(), dy = (last.y - from.y) / zoom()
    if (dx || dy) ws.sendScroll(dx, dy)
  }
  document.addEventListener('scroll', onScroll, { capture: true, passive: true })
  const offs = [
    ws.onSideBySide(s => { useSideBySide.setState(s); const el = scroller(); last = el && { x: el.scrollLeft, y: el.scrollTop, el } }),
    ws.onScroll(({ dx, dy }) => {
      const el = scroller()
      if (!el) return
      el.scrollLeft += dx * zoom(); el.scrollTop += dy * zoom()
      expected = { x: el.scrollLeft, y: el.scrollTop }
      last = { x: el.scrollLeft, y: el.scrollTop, el }
    })
  ]
  return () => { document.removeEventListener('scroll', onScroll, true); offs.forEach(off => off()) }
}
