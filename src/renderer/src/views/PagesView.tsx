/** View > Multiple Pages: whole pages side by side to look over the document; clicking one goes there to edit. */
import { useEffect, useMemo, useRef, useState, type JSX } from 'react'
import { Minus, Plus, X } from 'lucide-react'
import { useDoc } from '@renderer/state/doc'
import { selectRange } from '@renderer/commands/actions/common'
import { useEditorView } from '@renderer/editor/viewState'
import { posOfPage } from '@renderer/state/pages'
import { MOTION, motionState, usePresence } from '@renderer/motion/presence'
import { pageBoxes } from './pageClone'
import { PageTile } from './PageTile'
import { setPagesView, useViews } from './state'

const GAP = 24

function Pages({ closing }: { closing: boolean }): JSX.Element {
  const layout = useDoc(s => s.layout), view = useDoc(s => s.view)
  const current = useDoc(s => s.layout?.currentPage ?? 1)
  const [columns, setColumns] = useState(() => Number(localStorage.getItem('quill.pagesColumns')) || 2)
  const [width, setWidth] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const pages = useMemo(() => view ? pageBoxes(view) : [], [layout, view])
  useEffect(() => {
    const el = box.current!, ro = new ResizeObserver(() => setWidth(el.clientWidth))
    ro.observe(el); setWidth(el.clientWidth); el.focus({ preventScroll: true })
    return () => ro.disconnect()
  }, [])
  const widest = Math.max(1, ...pages.map(p => p.width))
  const scale = width ? Math.max(0.08, Math.min(1, (width - GAP * (columns + 1) - 16) / columns / widest)) : 0
  const change = (n: number): void => { const c = Math.max(1, Math.min(8, n)); setColumns(c); localStorage.setItem('quill.pagesColumns', String(c)) }
  const open = (index: number): void => { setPagesView(false); const pos = posOfPage(index + 1); if (pos !== null) selectRange(pos) }
  return <div className="pages-view" data-motion="fade" data-state={motionState(closing)} inert={closing} role="region" aria-label="Multiple Pages"
    onKeyDown={e => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setPagesView(false) }
      else if (e.key.startsWith('Arrow') && document.activeElement?.matches('.page-tile')) {
        const tiles = [...box.current!.querySelectorAll<HTMLElement>('.page-tile')], i = tiles.indexOf(document.activeElement as HTMLElement)
        const next = tiles[i + ({ ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns } as Record<string, number>)[e.key]]
        if (next) { e.preventDefault(); next.focus() }
      }
    }}>
    <div className="pages-bar">
      <span>{pages.length} page{pages.length === 1 ? '' : 's'}</span><span className="muted">Click a page to edit it</span><span className="flex" />
      <button type="button" className="icon-btn" aria-label="Fewer pages across" title="Fewer pages across" disabled={columns <= 1} onClick={() => change(columns - 1)}><Minus size={14} /></button>
      <span aria-live="polite">{columns} across</span>
      <button type="button" className="icon-btn" aria-label="More pages across" title="More pages across" disabled={columns >= 8} onClick={() => change(columns + 1)}><Plus size={14} /></button>
      <button type="button" className="icon-btn" aria-label="Close Multiple Pages" title="Close (Esc)" onClick={() => setPagesView(false)}><X size={14} /></button>
    </div>
    <div ref={box} className="pages-grid" tabIndex={-1} style={{ gap: GAP, padding: GAP, gridTemplateColumns: `repeat(${Math.min(columns, Math.max(1, pages.length))}, ${Math.floor(widest * scale)}px)` }}
      onWheel={e => { if (e.ctrlKey || e.metaKey) { e.stopPropagation(); if (Math.abs(e.deltaY) > 20) change(columns + (e.deltaY > 0 ? 1 : -1)) } }}>
      {scale > 0 && pages.map(p => <PageTile key={p.index} page={p} scale={scale} current={p.index + 1 === current} label={`Page ${p.index + 1}`} onOpen={() => open(p.index)} />)}
    </div>
  </div>
}

export function PagesView(): JSX.Element | null {
  const open = useViews(s => s.pages), mode = useEditorView(s => s.mode)
  const { mounted, closing } = usePresence(open && mode === 'print', MOTION.fast)
  return mounted ? <Pages closing={closing} /> : null
}
