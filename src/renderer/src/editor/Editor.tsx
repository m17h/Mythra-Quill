/**
 * Document surface: mounts the ProseMirror EditorView on the store's state.
 * OWNED BY: editor agent.
 *
 * Layout: <Editor/> renders its own rulers (horizontal above, vertical at the left) when
 * `useEditorView.showRuler` is on and the mode is Print Layout — the chrome only needs to place <Editor/>
 * in the workspace. The scroll container has the class `editor-scroll` (used by fitZoom and others).
 * Zoom uses CSS `zoom` on the canvas; Ctrl/Cmd+wheel zooms around the pointer.
 */
import { useEffect, useRef, useState, type JSX } from 'react'
import { EditorView } from 'prosemirror-view'
import { useDoc } from '@renderer/state/doc'
import { sectionAt } from '@core/commands'
import { useEditorView, registerPageSizeSource } from './viewState'
import { createNodeViews, markViews } from './nodeviews'
import { pushViewOptions } from './options'
import { paginationKey, setLayoutPublisher, whenPaginated } from './pagination'
import { skipReactSelectionTracking } from './reactFocus'
import { registerSearchView } from './search'
import { nativeSpelling } from './proofing'
import { interactionHooks } from './interaction'
import { startHeaderFooterSession, zoneAt, type HFSession } from './hfEditor'
import { HorizontalRuler, VerticalRuler } from './Ruler'
import { requestRelayout } from './events'
import { preparePrint } from './print'
import { installFontMetrics } from './fontMetrics'
import { viewOptionsKey } from './options'
import { SplitPane } from './SplitPane'
import { reportBlocked, textLocked } from '@core/protection'
import './editor.css'

const READ_SCALE = 1.2

export function Editor(): JSX.Element {
  const host = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null)
  const zoom = useEditorView(s => s.zoom)
  const mode = useEditorView(s => s.mode)
  const showRuler = useEditorView(s => s.showRuler)
  const showMarks = useEditorView(s => s.showMarks)
  const hfActive = useEditorView(s => !!s.headerFooter)
  const markup = useEditorView(s => s.markup)
  const split = useEditorView(s => s.split)
  const [splitH, setSplitH] = useState(0.45)
  const rootRef = useRef<HTMLDivElement>(null)
  const session = useRef<HFSession | null>(null)

  useEffect(() => {
    const vs = useEditorView.getState
    const view = new EditorView({ mount: host.current! }, {
      state: useDoc.getState().state,
      dispatchTransaction: tr => useDoc.getState().dispatch(tr),
      nodeViews: createNodeViews(),
      markViews,
      editable: () => vs().mode !== 'read' && !vs().headerFooter,
      attributes: state => ({ class: 'q-editor', spellcheck: nativeSpelling(state), role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Document' }),
      scrollThreshold: 40,
      scrollMargin: { top: 60, bottom: 60, left: 20, right: 20 }
    })
    skipReactSelectionTracking(view.dom)
    useDoc.getState().setView(view)
    // Real font metrics for "single" line spacing; re-render paragraphs when they change (fonts loaded).
    const relayoutFormatting = () => { const v = useDoc.getState().view; if (v && !v.isDestroyed) v.dispatch(v.state.tr.setMeta(viewOptionsKey, {}).setMeta('addToHistory', false)) }
    const uninstallMetrics = installFontMetrics(relayoutFormatting)
    relayoutFormatting()
    // Diagnostics hook (devtools / automated smoke tests).
    ;(window as unknown as { __quillView?: EditorView; __quillPreparePrint?: typeof preparePrint }).__quillView = view
    ;(window as unknown as { __quillPreparePrint?: typeof preparePrint }).__quillPreparePrint = preparePrint
    ;(window as unknown as { __quillViewState?: typeof useEditorView }).__quillViewState = useEditorView
    setLayoutPublisher(l => useDoc.getState().setLayout(l))
    registerSearchView(() => { const v = useDoc.getState().view; return v && !v.isDestroyed ? v : null })
    registerPageSizeSource(() => {
      const st = useDoc.getState().state
      const sec = sectionAt(st)
      return sec ? { width: sec.node.attrs.pageWidth * 96 / 72, height: sec.node.attrs.pageHeight * 96 / 72 } : null
    })

    // Header/footer double-click handling (enter on a zone, leave on the body).
    /** Open (or switch to) the header/footer zone under the pointer; false when there is none. */
    const openZone = (v: EditorView, z: ReturnType<typeof zoneAt>): boolean => {
      if (!z || vs().mode !== 'print') return false
      const page = paginationKey.getState(v.state)?.pages[z.page]
      if (!page) return false
      const cur = vs().headerFooter
      if (cur && cur.sectionId === z.sectionId && cur.kind === z.kind && cur.page === z.page) return true
      useEditorView.getState().set({ headerFooter: { sectionId: z.sectionId, kind: z.kind, variant: page.variant, page: z.page } })
      return true
    }
    interactionHooks.onZoneDoubleClick = (v, e) => {
      const z = zoneAt(v, e.clientX, e.clientY)
      if (session.current && !z) { useEditorView.getState().set({ headerFooter: null }); return true }
      return openZone(v, z)
    }
    const onDbl = (e: MouseEvent) => {
      // When the body is not editable PM may not route dblclick; handle zone hits here too.
      if ((e.target as HTMLElement).closest('.q-hf-overlay')) return
      if (!session.current) return
      const z = zoneAt(view, e.clientX, e.clientY)
      e.preventDefault()
      if (!z) useEditorView.getState().set({ headerFooter: null })
      else openZone(view, z)
    }
    canvas.current!.addEventListener('dblclick', onDbl)

    // Mirror view settings into the state + react to header/footer target changes.
    const sync = () => {
      const s = vs()
      if (view.isDestroyed) return
      if (s.headerFooter && textLocked(view.state)) { reportBlocked(view.state); s.set({ headerFooter: null }); return }
      view.setProps({ editable: () => s.mode !== 'read' && !s.headerFooter })
      pushViewOptions(view, { mode: s.mode, showMarks: s.showMarks, activeCommentId: s.activeCommentId, hfEditing: !!s.headerFooter, markup: s.markup })
      const target = s.headerFooter
      const cur = session.current
      if (!target && cur) { session.current = null; cur.end(true) }
      else if (target && (!cur || cur.target.sectionId !== target.sectionId || cur.target.kind !== target.kind || cur.target.variant !== target.variant || (target.page !== undefined && cur.target.page !== target.page))) {
        if (cur) { session.current = null; cur.end(true) }
        if (s.mode !== 'print') { s.set({ mode: 'print' }); return }
        // Wait for pagination widgets to exist before laying the editor over the zone.
        const open = (tries: number) => {
          const t = vs().headerFooter
          if (!t || session.current || view.isDestroyed) return
          const sess = startHeaderFooterSession(view, t, () => { if (session.current === sess) { session.current = null; if (vs().headerFooter) vs().set({ headerFooter: null }) } })
          if (sess) session.current = sess
          else if (tries > 0) setTimeout(() => open(tries - 1), 120)
          else vs().set({ headerFooter: null })
        }
        requestAnimationFrame(() => open(15))
      }
    }
    const unsubView = useEditorView.subscribe(sync)
    sync()
    // A replaced document ends any header/footer session without committing.
    let generation = useDoc.getState().generation
    const unsubDoc = useDoc.subscribe(s => {
      if (s.generation !== generation) {
        generation = s.generation
        if (session.current) { const c = session.current; session.current = null; c.end(false); vs().set({ headerFooter: null }) }
        pushViewOptions(view, { mode: vs().mode, showMarks: vs().showMarks, activeCommentId: vs().activeCommentId, hfEditing: !!vs().headerFooter, markup: vs().markup })
      }
    })
    view.focus()
    return () => {
      unsubView(); unsubDoc(); uninstallMetrics()
      canvas.current?.removeEventListener('dblclick', onDbl)
      session.current?.end(true); session.current = null
      interactionHooks.onZoneDoubleClick = null
      setLayoutPublisher(null); registerSearchView(null); registerPageSizeSource(null)
      useDoc.getState().setView(null)
      view.destroy()
    }
  }, [])

  // Ctrl/Cmd + wheel zoom around the pointer.
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return
      e.preventDefault()
      const s = useEditorView.getState()
      const factor = Math.exp(-e.deltaY * 0.0015)
      const next = Math.max(0.1, Math.min(5, Math.round(s.zoom * factor * 100) / 100))
      if (next === s.zoom) return
      const r = el.getBoundingClientRect()
      const px = e.clientX - r.left + el.scrollLeft, py = e.clientY - r.top + el.scrollTop
      const ratio = next / s.zoom
      s.set({ zoom: next })
      requestAnimationFrame(() => { el.scrollLeft = px * ratio - (e.clientX - r.left); el.scrollTop = py * ratio - (e.clientY - r.top) })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  // Keep the cursor in view across zoom / mode changes.
  const prevZoom = useRef(zoom), prevMode = useRef(mode)
  useEffect(() => {
    const view = useDoc.getState().view
    if (!view || view.isDestroyed) return
    if (prevZoom.current !== zoom) {
      prevZoom.current = zoom
      requestRelayout()
    }
    const show = () => { if (!view.isDestroyed && view.hasFocus()) view.dispatch(view.state.tr.scrollIntoView().setMeta('addToHistory', false)) }
    requestAnimationFrame(show)
    // Pages move the text again once they are laid out.
    if (prevMode.current !== mode) { prevMode.current = mode; if (mode === 'print') void whenPaginated().then(() => requestAnimationFrame(show)) }
  }, [zoom, mode])

  const effZoom = mode === 'read' ? zoom * READ_SCALE : zoom
  const rulers = showRuler && mode === 'print'
  const startSplitDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const root = rootRef.current
    if (!root) return
    e.preventDefault()
    const target = e.currentTarget
    target.setPointerCapture(e.pointerId)
    const move = (ev: PointerEvent) => { const r = root.getBoundingClientRect(); setSplitH(Math.max(0.1, Math.min(0.9, (r.bottom - ev.clientY) / Math.max(1, r.height)))) }
    const up = () => { target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', up) }
    target.addEventListener('pointermove', move)
    target.addEventListener('pointerup', up)
  }
  return <div ref={rootRef} className={`q-editor-root${rulers ? ' with-rulers' : ''}${split ? ' with-split' : ''}`}>
    {rulers && <div className="q-ruler-row"><div className="q-ruler-corner" /><HorizontalRuler scroller={scroller} /></div>}
    <div className="q-editor-body">
      {rulers && <VerticalRuler scroller={scroller} />}
      <div className={`editor-scroll q-scroll mode-${mode}`} ref={el => { scrollRef.current = el; if (el !== scroller) setScroller(el) }}>
        <div className={`q-canvas mode-${mode}${showMarks ? ' show-marks' : ''}${hfActive ? ' q-hf-active' : ''} markup-${markup}`} ref={canvas} style={{ zoom: effZoom }}>
          <div ref={host} />
        </div>
      </div>
    </div>
    {split && <>
      <div className="q-split-divider" role="separator" aria-orientation="horizontal" title="Drag to resize the split" onPointerDown={startSplitDrag} onDoubleClick={() => useEditorView.getState().set({ split: false })} />
      <div className="q-split-pane" style={{ flex: `0 0 ${Math.round(splitH * 100)}%` }}><SplitPane zoom={effZoom} /></div>
    </>}
  </div>
}
