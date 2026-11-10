/**
 * View > Split (Word "Split"): a second, independently scrollable view of the same document below the
 * main one. Both views render the same EditorState from the doc store, so edits in either stay in sync
 * and share one undo history. The second view mirrors the main view's pagination (its paginator only
 * does DOM fix-ups). Rendered by <Editor/> while `useEditorView.split` is on.
 */
import { useEditorView } from './viewState'

export function setSplitView(on: boolean): void { useEditorView.getState().set({ split: on }) }
export function toggleSplitView(): void { setSplitView(!useEditorView.getState().split) }
export const isSplitView = (): boolean => useEditorView.getState().split
