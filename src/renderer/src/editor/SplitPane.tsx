/**
 * Second pane of View > Split: another EditorView over the doc store's EditorState. Dispatches go to the
 * store (so both views and the single history stay in sync); the store only pushes new states to the
 * main view, so this pane subscribes and updates itself.
 */
import { useEffect, useRef, type JSX } from 'react'
import { EditorView } from 'prosemirror-view'
import { useDoc } from '@renderer/state/doc'
import { useEditorView } from './viewState'
import { nativeSpelling } from './proofing'
import { updateView } from './attrUpdate'
import { skipReactSelectionTracking } from './reactFocus'
import { createNodeViews, markViews } from './nodeviews'

export function SplitPane({ zoom }: { zoom: number }): JSX.Element {
  const host = useRef<HTMLDivElement>(null)
  const mode = useEditorView(s => s.mode)
  const showMarks = useEditorView(s => s.showMarks)
  const markup = useEditorView(s => s.markup)

  useEffect(() => {
    const vs = useEditorView.getState
    const view = new EditorView({ mount: host.current! }, {
      state: useDoc.getState().state,
      dispatchTransaction: tr => useDoc.getState().dispatch(tr),
      nodeViews: createNodeViews(),
      markViews,
      editable: () => vs().mode !== 'read' && !vs().headerFooter,
      attributes: state => ({ class: 'q-editor', spellcheck: nativeSpelling(state), role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Document (split view)', 'data-secondary': 'true' }),
      scrollThreshold: 40,
      scrollMargin: { top: 60, bottom: 60, left: 20, right: 20 }
    })
    skipReactSelectionTracking(view.dom)
    ;(window as unknown as { __quillSplitView?: EditorView }).__quillSplitView = view
    const unsub = useDoc.subscribe(s => { if (!view.isDestroyed && s.state !== view.state) updateView(view, s.state) })
    const unsubView = useEditorView.subscribe(s => { if (!view.isDestroyed) view.setProps({ editable: () => s.mode !== 'read' && !s.headerFooter }) })
    return () => {
      unsub(); unsubView()
      if ((window as unknown as { __quillSplitView?: EditorView }).__quillSplitView === view) delete (window as unknown as { __quillSplitView?: EditorView }).__quillSplitView
      view.destroy()
    }
  }, [])

  return <div className={`editor-scroll q-scroll q-split-scroll mode-${mode}`}>
    <div className={`q-canvas mode-${mode}${showMarks ? ' show-marks' : ''} markup-${markup}`} style={{ zoom }}>
      <div ref={host} />
    </div>
  </div>
}
