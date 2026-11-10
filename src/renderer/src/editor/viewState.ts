/**
 * Editor view settings shared between the editor (reads/applies) and chrome (ribbon/status bar controls).
 * OWNED BY: editor agent (contract: keep these fields; add more freely).
 * Must not import the doc store (doc.ts -> plugins.ts -> here would form an init-order cycle).
 */
import { create } from 'zustand'

export type LayoutMode = 'print' | 'web' | 'read'
export interface HeaderFooterTarget {
  sectionId: string
  kind: 'header' | 'footer'
  variant: 'default' | 'first' | 'even'
  /** Physical page index (0-based) whose header/footer area hosts the editor; defaults to the section's first page. */
  page?: number
}

export interface EditorViewState {
  /** 1 = 100%. Clamped to 0.1..5. */
  zoom: number
  mode: LayoutMode
  /** Show ¶, tabs, spaces and hidden text (Ctrl+Shift+8). */
  showMarks: boolean
  showRuler: boolean
  /** Active header/footer editing session (double-click header area), or null for the body. */
  headerFooter: HeaderFooterTarget | null
  /** Comment highlighted strongly (comments pane selection); the comment under the cursor is also active. */
  activeCommentId: string | null
  /** Track-changes display: all = coloured revisions; simple = final text + change bars; none = as if accepted; original = as if rejected. */
  markup: 'all' | 'simple' | 'none' | 'original'
  /** View > Split: a second, independently scrollable view of the same document below the main one. */
  split: boolean
  set(patch: Partial<Omit<EditorViewState, 'set'>>): void
}

export const useEditorView = create<EditorViewState>(set => ({
  zoom: 1,
  mode: 'print',
  showMarks: false,
  showRuler: true,
  headerFooter: null,
  activeCommentId: null,
  markup: 'all',
  split: false,
  set: patch => set(s => ({ ...patch, zoom: Math.max(0.1, Math.min(5, patch.zoom ?? s.zoom)) }))
}))

/** Page size (CSS px at zoom 1) of the section containing the cursor; registered by <Editor/>. */
let pageSizeSource: (() => { width: number; height: number } | null) | null = null
export function registerPageSizeSource(fn: (() => { width: number; height: number } | null) | null): void { pageSizeSource = fn }

/**
 * Zoom that fits one whole page ('page') or the page width ('width') of the current section into the
 * `.editor-scroll` viewport. Returns the current zoom when no editor is mounted.
 */
export function fitZoom(kind: 'page' | 'width'): number {
  const current = useEditorView.getState().zoom
  const scroller = typeof document !== 'undefined' ? document.querySelector<HTMLElement>('.editor-scroll') : null
  const size = pageSizeSource?.() ?? { width: 816, height: 1056 }
  if (!scroller) return current
  const pad = 48
  const availW = Math.max(100, scroller.clientWidth - pad)
  const availH = Math.max(100, scroller.clientHeight - pad)
  const z = kind === 'width' ? availW / size.width : Math.min(availW / size.width, availH / size.height)
  return Math.max(0.1, Math.min(5, Math.floor(z * 100) / 100))
}
