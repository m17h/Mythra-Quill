/**
 * Document session store shared by the editor, chrome UI, file commands and the Claude panel.
 * OWNED BY: lead. Keep this exported contract stable; extend additively.
 *
 * The ProseMirror EditorState here is the SINGLE source of truth. The EditorView (editor module)
 * dispatches into `dispatch`, which applies the transaction and pushes the new state to the view.
 * Everything else (ribbon, dialogs, Claude tools) reads `state` and calls `dispatch` too.
 */
import { create } from 'zustand'
import type { EditorState, Transaction } from 'prosemirror-state'
import type { EditorView } from 'prosemirror-view'
import type { Node as PMNode } from 'prosemirror-model'
import { createEditorState, originOf, type ChangeOrigin } from '@core/model/state'
import { createDocument } from '@core/model/document'
import { editorPlugins } from '@renderer/editor/plugins'
import { updateView } from '@renderer/editor/attrUpdate'

/** Published by the editor's paginator so tools/status bar can talk about pages. */
export interface LayoutInfo {
  pageCount: number
  /** 1-based page number containing a document position, or null if unknown. */
  pageOfPos(pos: number): number | null
  /** Page the cursor is on (1-based). */
  currentPage: number
  /** Displayed page number text at a position (honours section pageNumberStart/pageNumberFormat), e.g. "iv". */
  displayPageOfPos?: (pos: number) => string | null
}

export interface DocState {
  state: EditorState
  view: EditorView | null
  filePath: string | null
  /** Display name for unsaved documents: 'Document1', 'Document2', ... */
  untitledName: string
  dirty: boolean
  /** Bumped when the document content changes. */
  version: number
  /** Bumped on every applied transaction (selection or content). Subscribe for ribbon state. */
  tick: number
  /** Bumped when the whole document is replaced (open/new). Stale async work must check it. */
  generation: number
  lastOrigin: ChangeOrigin
  layout: LayoutInfo | null
  dispatch(tr: Transaction): void
  /** Replace the document (open file / new). Resets history and selection. */
  setDocument(doc: PMNode, filePath?: string | null): void
  setView(view: EditorView | null): void
  setLayout(layout: LayoutInfo | null): void
  markSaved(filePath: string): void
}

let untitledCounter = 0
const nextUntitled = () => `Document${++untitledCounter}`

export function newEditorState(doc: PMNode = createDocument()): EditorState {
  return createEditorState(doc, editorPlugins())
}

export const useDoc = create<DocState>((set, get) => ({
  state: newEditorState(),
  view: null,
  filePath: null,
  untitledName: nextUntitled(),
  dirty: false,
  version: 0,
  tick: 0,
  generation: 0,
  lastOrigin: 'system',
  layout: null,
  dispatch(tr) {
    const current = get()
    const next = current.state.apply(tr)
    if (current.view && !current.view.isDestroyed) updateView(current.view, next)
    const origin = originOf(tr)
    set({
      state: next,
      tick: current.tick + 1,
      version: tr.docChanged ? current.version + 1 : current.version,
      dirty: current.dirty || (tr.docChanged && origin !== 'import'),
      lastOrigin: tr.docChanged ? origin : current.lastOrigin
    })
  },
  setDocument(doc, filePath = null) {
    const state = newEditorState(doc)
    const view = get().view
    if (view && !view.isDestroyed) view.updateState(state)
    set(s => ({ state, filePath, dirty: false, version: s.version + 1, tick: s.tick + 1, generation: s.generation + 1, lastOrigin: 'import', layout: null, untitledName: filePath ? s.untitledName : s.generation === 0 && !s.dirty ? s.untitledName : nextUntitled() }))
  },
  setView(view) { set({ view }) },
  setLayout(layout) { set({ layout }) },
  markSaved(filePath) { set({ filePath, dirty: false }) }
}))

/** Display title: file name or 'Document1'. */
export function documentTitle(s: Pick<DocState, 'filePath' | 'untitledName'> = useDoc.getState()): string {
  return s.filePath ? s.filePath.split(/[\\/]/).at(-1)!.replace(/\.[^.]+$/, '') : s.untitledName
}

/** Run a ProseMirror command against the live document. Returns whether it applied. */
export function runCommand(cmd: (state: EditorState, dispatch?: (tr: Transaction) => void) => boolean): boolean {
  const { state, dispatch, view } = useDoc.getState()
  const ok = cmd(state, dispatch)
  if (ok && view && !view.hasFocus()) view.focus()
  return ok
}
