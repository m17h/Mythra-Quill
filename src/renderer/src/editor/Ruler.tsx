/**
 * Word-style rulers (Print Layout). Rendered by <Editor/> above / left of the scroll area.
 * Horizontal: margins (drag to change section margins), first-line / hanging / left / right indent
 * markers (drag -> setParagraphAttrs, one undo step), tab stops (click to add a left tab, drag to move,
 * drag off the ruler to remove). Vertical: top/bottom margins of the page containing the cursor.
 */
import { useEffect, useReducer, useRef, useState, type JSX, type PointerEvent as RPointerEvent } from 'react'
import type { Command } from 'prosemirror-state'
import { useDoc } from '@renderer/state/doc'
import { setParagraphAttrs, setSectionAttrs, sectionAt } from '@core/commands'
import type { SectionAttrs, TabStop } from '@core/model/schema'
import { effectiveAt } from './formatting'
import { pageAt, paginationKey } from './pagination'
import { onLayout } from './events'
import { useEditorView } from './viewState'

const PX = 96 / 72
const RULER = 22

/**
 * Re-render on scroll/resize/relayout, scroll-area size changes (rAF-coalesced) and zoom. Document state is subscribed by the
 * rulers through narrow selectors (useHorizontalInputs / useVerticalInputs), not per transaction: the
 * rulers measure the DOM while rendering, which must not happen on every keystroke.
 */
function useTick(scroller: HTMLElement | null): number {
  const [n, bump] = useReducer((x: number) => x + 1, 0)
  const zoom = useEditorView(s => s.zoom)
  useEffect(() => {
    let raf = 0
    const kick = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(bump) }
    const off = onLayout(kick)
    scroller?.addEventListener('scroll', kick, { passive: true })
    window.addEventListener('resize', kick)
    // Panes opening/closing (Navigation, Claude, task panes) resize the scroll area without a window resize
    // or relayout; the pages re-centre, so the rulers must re-measure too.
    const ro = scroller && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(kick) : null
    if (scroller && ro) { ro.observe(scroller); if (scroller.firstElementChild) ro.observe(scroller.firstElementChild) }
    return () => { off(); ro?.disconnect(); scroller?.removeEventListener('scroll', kick); window.removeEventListener('resize', kick); cancelAnimationFrame(raf) }
  }, [scroller])
  return n + zoom
}

/** What the horizontal ruler shows: the section's page setup and the paragraph (or cell) at the cursor. */
function useHorizontalInputs(): void {
  // Node attrs objects survive edits that don't change them (Node.copy keeps attrs), so these are stable while typing.
  useDoc(s => sectionAt(s.state)?.node.attrs)
  useDoc(s => sectionAt(s.state)?.pos)
  useDoc(s => s.state.selection.$from.parent.attrs)
  useDoc(s => s.state.selection.$from.start())
  useDoc(s => s.state.doc.attrs.styles)
  useDoc(s => { const $f = s.state.selection.$from; for (let d = $f.depth; d > 0; d--) if ($f.node(d).type.name === 'table_cell') return $f.before(d); return -1 })
}
/** The page containing the cursor (index, section, top zone) for the vertical ruler. */
function useVerticalInputs(): void {
  useDoc(s => { const p = pageAt(s.state, s.state.selection.head); return p ? `${p.index}:${p.section}:${p.topZone}` : '' })
}

interface Geo { left: number; scale: number; attrs: SectionAttrs; secPos: number }
function sectionGeo(container: HTMLElement | null): Geo | null {
  const { view, state } = useDoc.getState()
  if (!view || view.isDestroyed || !container) return null
  const sec = sectionAt(state)
  if (!sec) return null
  const el = view.nodeDOM(sec.pos) as HTMLElement | null
  if (!el) return null
  const attrs = sec.node.attrs as SectionAttrs
  const r = el.getBoundingClientRect()
  const scale = r.width / (attrs.pageWidth * PX) || 1
  return { left: r.left - container.getBoundingClientRect().left, scale, attrs, secPos: sec.pos }
}

type Drag = { kind: 'first' | 'hanging' | 'left' | 'right' | 'marginL' | 'marginR' | 'tab'; index?: number; startX: number; value: number }

export function HorizontalRuler({ scroller }: { scroller: HTMLElement | null }): JSX.Element {
  const box = useRef<HTMLDivElement>(null)
  useTick(scroller)
  useHorizontalInputs()
  const [drag, setDragState] = useState<(Drag & { current: number; off?: boolean }) | null>(null)
  const dragRef = useRef<(Drag & { current: number; off?: boolean }) | null>(null)
  const setDrag = (d: (Drag & { current: number; off?: boolean }) | null) => { dragRef.current = d; setDragState(d) }
  const geo = sectionGeo(box.current)
  const state = useDoc.getState().state
  const para = state.selection.$from.parent.type.name === 'paragraph' ? state.selection.$from.before(state.selection.$from.depth) : null
  const eff = para !== null ? effectiveAt(state, para) : null
  // Text-area origin for paragraphs in table cells is the cell; approximate with the cell's rect.
  let textLeftPt = 0, textWidthPt = 0
  if (geo) {
    const m = geo.attrs.margins
    textLeftPt = m.left + (m.gutter || 0)
    textWidthPt = geo.attrs.pageWidth - textLeftPt - m.right
    const view = useDoc.getState().view
    const cellDepth = (() => { const $f = state.selection.$from; for (let d = $f.depth; d > 0; d--) if ($f.node(d).type.name === 'table_cell') return d; return -1 })()
    if (view && cellDepth > 0) {
      const cellEl = view.nodeDOM(state.selection.$from.before(cellDepth)) as HTMLElement | null
      const secEl = view.nodeDOM(geo.secPos) as HTMLElement | null
      if (cellEl && secEl) {
        const cr = cellEl.getBoundingClientRect(), sr = secEl.getBoundingClientRect()
        textLeftPt = (cr.left - sr.left) / geo.scale / PX + 5.4
        textWidthPt = cr.width / geo.scale / PX - 10.8
      }
    }
  }
  const p = eff?.para
  const left = p?.indentLeft ?? 0, first = p?.indentFirstLine ?? 0, right = p?.indentRight ?? 0
  const tabs: TabStop[] = (p?.tabs ?? []).filter(t => t.align !== 'clear')
  const x = (pt: number) => geo ? geo.left + (pt * PX) * geo.scale : 0
  const toPt = (clientX: number) => { if (!geo || !box.current) return 0; return (clientX - box.current.getBoundingClientRect().left - geo.left) / geo.scale / PX }
  const snap = (pt: number, e: { altKey: boolean }) => e.altKey ? Math.round(pt * 10) / 10 : Math.round(pt / 4.5) * 4.5

  const start = (e: RPointerEvent, kind: Drag['kind'], value: number, index?: number) => {
    e.preventDefault(); e.stopPropagation()
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
    setDrag({ kind, value, index, startX: e.clientX, current: value })
  }
  const move = (e: RPointerEvent) => {
    const drag = dragRef.current
    if (!drag || !geo) return
    const delta = (e.clientX - drag.startX) / geo.scale / PX
    const off = drag.kind === 'tab' && Math.abs(e.clientY - (box.current?.getBoundingClientRect().top ?? 0) - RULER / 2) > 28
    setDrag({ ...drag, current: snap(drag.value + (drag.kind === 'marginR' || drag.kind === 'right' ? -delta : delta), e), off })
  }
  const end = (e?: RPointerEvent) => {
    if (e) move(e)
    const drag = dragRef.current
    if (!drag || !geo) return
    const d = drag; setDrag(null)
    const runCommand = (c: Command) => { const st = useDoc.getState(); const ok = c(st.state, st.dispatch); st.view?.focus(); return ok }
    const v = d.current
    switch (d.kind) {
      case 'first': runCommand(setParagraphAttrs({ indentFirstLine: Math.round((v - left) * 10) / 10 })); break
      case 'hanging': runCommand(setParagraphAttrs({ indentLeft: Math.max(0, v), indentFirstLine: Math.round((left + first - v) * 10) / 10 })); break
      case 'left': runCommand(setParagraphAttrs({ indentLeft: v })); break
      case 'right': runCommand(setParagraphAttrs({ indentRight: v })); break
      case 'marginL': case 'marginR': {
        const m = { ...geo.attrs.margins, [d.kind === 'marginL' ? 'left' : 'right']: Math.max(0, Math.min(geo.attrs.pageWidth / 2, v)) }
        runCommand(setSectionAttrs({ margins: m }, geo.secPos + 1))
        break
      }
      case 'tab': {
        const next = tabs.filter((_t, i) => i !== d.index)
        if (!d.off) next.push({ ...tabs[d.index!], pos: Math.max(0, v) })
        runCommand(setParagraphAttrs({ tabs: next.sort((a, b) => a.pos - b.pos) }))
        break
      }
    }
  }
  const addTab = (e: RPointerEvent) => {
    if (!geo || drag || e.button !== 0 || para === null) return
    const pt = snap(toPt(e.clientX) - textLeftPt, e)
    if (pt <= 0 || pt >= textWidthPt) return
    const st = useDoc.getState()
    setParagraphAttrs({ tabs: [...tabs, { pos: pt, align: 'left', leader: 'none' } as TabStop].sort((a, b) => a.pos - b.pos) })(st.state, st.dispatch)
    st.view?.focus()
  }

  const val = (k: Drag['kind'], v: number) => drag?.kind === k ? drag.current : v
  const m = geo?.attrs.margins
  const pageW = geo ? geo.attrs.pageWidth : 612
  const mL = val('marginL', m ? m.left + (m.gutter || 0) : 72), mR = val('marginR', m?.right ?? 72)
  const ticks: JSX.Element[] = []
  if (geo) {
    const unit = 72 / 8
    for (let i = 0, t = 0; t <= pageW; i++, t += unit) {
      const rel = t - mL
      const major = Math.abs(rel % 72) < 0.01 || Math.abs(Math.abs(rel % 72) - 72) < 0.01
      const half = !major && Math.abs(Math.abs(rel % 36)) < 0.01
      if (major) ticks.push(<span key={i} className="q-ruler-num" style={{ left: x(t) }}>{rel === 0 ? '' : Math.round(Math.abs(rel) / 72)}</span>)
      else ticks.push(<span key={i} className={`q-ruler-tick${half ? ' half' : ''}`} style={{ left: x(t) }} />)
    }
  }
  const textLeft = textLeftPt
  const guide = drag && geo ? (() => {
    const v = drag.current
    const pt = drag.kind === 'marginL' ? v : drag.kind === 'marginR' ? pageW - v : drag.kind === 'right' ? textLeft + textWidthPt - v : drag.kind === 'first' || drag.kind === 'hanging' || drag.kind === 'left' || drag.kind === 'tab' ? textLeft + v : 0
    return <div className="q-ruler-guide" style={{ left: x(pt) }} />
  })() : null
  const leftV = val('left', left), firstV = drag?.kind === 'first' ? drag.current : drag?.kind === 'left' ? drag.current + first : left + first
  const hangV = drag?.kind === 'hanging' ? drag.current : drag?.kind === 'left' ? drag.current : left
  return <div className="q-ruler q-ruler-h" ref={box} onPointerMove={move} onPointerUp={end} onPointerCancel={() => setDrag(null)}>
    {geo && <div className="q-ruler-track" style={{ left: x(0), width: pageW * PX * geo.scale }} onPointerDown={addTab}>
      <div className="q-ruler-margin" style={{ left: 0, width: mL * PX * geo.scale }} />
      <div className="q-ruler-margin" style={{ right: 0, width: mR * PX * geo.scale }} />
      <div className="q-ruler-margin-handle" style={{ left: mL * PX * geo.scale - 3 }} title="Left Margin" onPointerDown={e => start(e, 'marginL', mL)} />
      <div className="q-ruler-margin-handle" style={{ left: (pageW - mR) * PX * geo.scale - 3 }} title="Right Margin" onPointerDown={e => start(e, 'marginR', mR)} />
    </div>}
    {ticks}
    {geo && para !== null && <>
      <span className="q-ruler-marker q-first" title="First Line Indent" style={{ left: x(textLeft + firstV) }} onPointerDown={e => start(e, 'first', left + first)} />
      <span className="q-ruler-marker q-hanging" title="Hanging Indent" style={{ left: x(textLeft + hangV) }} onPointerDown={e => start(e, 'hanging', left)} />
      <span className="q-ruler-marker q-left" title="Left Indent" style={{ left: x(textLeft + leftV) }} onPointerDown={e => start(e, 'left', left)} />
      <span className="q-ruler-marker q-right" title="Right Indent" style={{ left: x(textLeft + textWidthPt - val('right', right)) }} onPointerDown={e => start(e, 'right', right)} />
      {tabs.map((t, i) => <span key={`${t.pos}-${i}`} className={`q-ruler-tab q-tab-${t.align}${drag?.kind === 'tab' && drag.index === i && drag.off ? ' removing' : ''}`} title={`${t.align} tab`} style={{ left: x(textLeft + (drag?.kind === 'tab' && drag.index === i ? drag.current : t.pos)) }} onPointerDown={e => start(e, 'tab', t.pos, i)} />)}
    </>}
    {guide}
  </div>
}

export function VerticalRuler({ scroller }: { scroller: HTMLElement | null }): JSX.Element {
  const box = useRef<HTMLDivElement>(null)
  useTick(scroller)
  useVerticalInputs()
  const { view, state } = useDoc.getState()
  let content: JSX.Element | null = null
  if (view && !view.isDestroyed && box.current && paginationKey.getState(state)?.pages.length) {
    const page = pageAt(state, state.selection.head)
    const zone = page ? view.dom.querySelector<HTMLElement>(`.q-zone-top[data-page="${page.index}"]`) : null
    const geo = page ? paginationKey.getState(state)!.geometry[page.section] : null
    if (page && zone && geo) {
      const zr = zone.getBoundingClientRect()
      const scale = zr.height / (page.topZone || 1)
      const top = zr.top - box.current.getBoundingClientRect().top
      const h = geo.height * scale
      const ticks: JSX.Element[] = []
      for (let t = 0, i = 0; t <= geo.height; t += 12, i++) {
        const rel = t - page.topZone
        const major = Math.abs(rel % 96) < 0.5
        ticks.push(major ? <span key={i} className="q-ruler-num" style={{ top: top + t * scale }}>{rel === 0 ? '' : Math.round(Math.abs(rel) / 96)}</span> : <span key={i} className={`q-ruler-tick${Math.abs(rel % 48) < 0.5 ? ' half' : ''}`} style={{ top: top + t * scale }} />)
      }
      content = <>
        <div className="q-ruler-track" style={{ top, height: h }}>
          <div className="q-ruler-margin" style={{ top: 0, height: page.topZone * scale }} />
          <div className="q-ruler-margin" style={{ bottom: 0, height: page.bottomZone * scale }} />
        </div>
        {ticks}
      </>
    }
  }
  return <div className="q-ruler q-ruler-v" ref={box}>{content}</div>
}
