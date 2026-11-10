/**
 * View options mirrored into the EditorState (so decoration plugins recompute when they change).
 * Editor.tsx pushes `useEditorView` changes in with `pushViewOptions`.
 */
import { Plugin, PluginKey, type EditorState, type Transaction } from 'prosemirror-state'
import type { EditorView } from 'prosemirror-view'
import { useEditorView, type LayoutMode } from './viewState'

export interface ViewOptions { mode: LayoutMode; showMarks: boolean; activeCommentId: string | null; hfEditing: boolean; markup: 'all' | 'simple' | 'none' | 'original' }
export const viewOptionsKey = new PluginKey<ViewOptions>('quill:viewOptions')

function initial(): ViewOptions {
  try {
    const s = useEditorView.getState()
    return { mode: s.mode, showMarks: s.showMarks, activeCommentId: s.activeCommentId, hfEditing: !!s.headerFooter, markup: s.markup ?? 'all' }
  } catch { return { mode: 'print', showMarks: false, activeCommentId: null, hfEditing: false, markup: 'all' } }
}

export function viewOptionsPlugin(override?: Partial<ViewOptions>): Plugin<ViewOptions> {
  return new Plugin<ViewOptions>({
    key: viewOptionsKey,
    state: {
      init: () => ({ ...initial(), ...override }),
      apply(tr: Transaction, value: ViewOptions) {
        const patch = tr.getMeta(viewOptionsKey) as Partial<ViewOptions> | undefined
        return patch ? { ...value, ...patch } : value
      }
    }
  })
}

export const viewOptions = (state: EditorState): ViewOptions => viewOptionsKey.getState(state) ?? initial()

/** Update options on a view if anything changed (no history entry, no dirty flag). */
export function pushViewOptions(view: EditorView, patch: Partial<ViewOptions>): void {
  const cur = viewOptions(view.state)
  if (!Object.entries(patch).some(([k, v]) => (cur as unknown as Record<string, unknown>)[k] !== v)) return
  view.dispatch(view.state.tr.setMeta(viewOptionsKey, patch).setMeta('addToHistory', false))
}
