/** Focus Mode (full screen, page only) and Multiple Pages. */
import { create } from 'zustand'
import { useEditorView } from '@renderer/editor/viewState'
import { focusEditor } from '@renderer/commands/focus'

interface ViewsState { focus: boolean; pages: boolean }
export const useViews = create<ViewsState>(() => ({ focus: false, pages: false }))

export function setFocusMode(on: boolean): void {
  if (useViews.getState().focus === on) return
  useViews.setState({ focus: on, pages: false })
  document.documentElement.toggleAttribute('data-focus-mode', on)
  window.api?.workspace?.setFullScreen(on)
  focusEditor()
}
export function setPagesView(on: boolean): void {
  if (on && useEditorView.getState().mode !== 'print') useEditorView.getState().set({ mode: 'print' })
  useViews.setState({ pages: on })
  if (!on) focusEditor()
}
/** Leaving Print Layout ends Multiple Pages; the system's own way out of full screen ends Focus Mode. */
export function installViews(): () => void {
  const offMode = useEditorView.subscribe(s => { if (s.mode !== 'print' && useViews.getState().pages) useViews.setState({ pages: false }) })
  const offFull = window.api?.workspace?.onLeftFullScreen(() => setFocusMode(false))
  return () => { offMode(); offFull?.() }
}
