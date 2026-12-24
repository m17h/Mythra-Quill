/**
 * Comment balloons in a markup column to the right of the page (Print Layout, All Markup), each aligned
 * with its anchor (view.coordsAtPos on the main EditorView) and stacked to avoid overlaps — the active
 * comment sits exactly at its anchor and the others make room above/below it, like Word. The column is a
 * flex sibling of the editor (never inside the editor's scroller); it follows the editor's scrolling.
 * The Comments list pane remains available (Review > Show Comments) and hides the balloons while open.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type JSX } from 'react'
import { Check, Reply, RotateCcw, Trash2 } from 'lucide-react'
import * as core from '@core/commands'
import { useDoc } from '@renderer/state/doc'
import { useUi } from '@renderer/state/ui'
import { useEditorView } from '@renderer/editor/viewState'
import { authorName } from '@renderer/state/settings'
import { exec } from '@renderer/commands/focus'
import { commentsReadOnly, selectRange } from '@renderer/commands/actions/common'
import { CommentBody, Composer } from './RightPanes'
import { commentThreads, threadAt } from './commentThreads'
import { AskClaudeButton, ClaudeThreadStatus, commentPosted } from '@renderer/claude/quick/comments'

export interface BalloonInput { id: string; anchor: number; height: number }
/**
 * Vertical positions (px, column coordinates) for balloons sorted by anchor. Non-overlapping with `gap`;
 * the active balloon is placed at its anchor and earlier ones are pushed up (never above `top`).
 */
export function stackBalloons(items: BalloonInput[], activeId: string | null, gap = 8, top = 4): Map<string, number> {
  const sorted = [...items].sort((a, b) => a.anchor - b.anchor)
  const out = new Map<string, number>()
  const ai = activeId ? sorted.findIndex(b => b.id === activeId) : -1
  if (ai < 0) {
    let y = top
    for (const b of sorted) { const p = Math.max(b.anchor, y); out.set(b.id, p); y = p + b.height + gap }
    return out
  }
  const ys: number[] = new Array(sorted.length)
  ys[ai] = Math.max(top, sorted[ai].anchor)
  // Below the active one: push down.
  for (let i = ai + 1; i < sorted.length; i++) ys[i] = Math.max(sorted[i].anchor, ys[i - 1] + sorted[i - 1].height + gap)
  // Above it: push up so each ends before the next starts.
  for (let i = ai - 1; i >= 0; i--) ys[i] = Math.min(sorted[i].anchor, ys[i + 1] - gap - sorted[i].height)
  // If that pushed past the top, cascade down again from the top.
  if (ys[0] < top) {
    ys[0] = top
    for (let i = 1; i < sorted.length; i++) ys[i] = Math.max(ys[i], ys[i - 1] + sorted[i - 1].height + gap)
  }
  sorted.forEach((b, i) => out.set(b.id, ys[i]))
  return out
}

/** Show the balloon column? (Print Layout, All Markup, comments present, list pane closed, balloons on.) */
export function balloonsVisible(mode: string, markup: string, count: number, rightPane: string | null, enabled: boolean): boolean {
  return enabled && mode === 'print' && markup === 'all' && count > 0 && rightPane !== 'comments'
}

export function CommentBalloons(): JSX.Element | null {
  // Thread list and the thread under the cursor, both stable across keystrokes that don't affect them.
  const allThreads = useDoc(s => commentThreads(s.state.doc))
  const cursorThread = useDoc(s => threadAt(commentThreads(s.state.doc), s.state.selection.from, t => !t.def.resolved))
  const view = useDoc(s => s.view)
  const layout = useDoc(s => s.layout)
  const mode = useEditorView(s => s.mode)
  const markup = useEditorView(s => s.markup ?? 'all')
  const zoom = useEditorView(s => s.zoom)
  const rightPane = useUi(s => s.rightPane)
  const enabled = useUi(s => s.commentBalloons)
  const activeId = useUi(s => s.activeComment)
  const threads = useMemo(() => allThreads.filter(t => !t.def.resolved || t.def.id === activeId), [allThreads, activeId])
  const [roomy, setRoomy] = useState(true)
  // Give the page the space on narrow workspaces (e.g. with the Claude panel open).
  useEffect(() => {
    const row = document.querySelector('.workspace-row')
    if (!row || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => setRoomy(row.getBoundingClientRect().width >= 640))
    ro.observe(row)
    return () => ro.disconnect()
  }, [])
  const show = roomy && balloonsVisible(mode, markup, threads.length, rightPane, enabled)
  const col = useRef<HTMLDivElement>(null)
  const [anchors, setAnchors] = useState<Map<string, number>>(new Map())
  const [heights, setHeights] = useState<Map<string, number>>(new Map())
  const [replyTo, setReplyTo] = useState<string | null>(null)
  const active = activeId ?? cursorThread

  // Anchor tops (column coordinates) from the live view; recomputed on scroll, resize, zoom, edits, relayout.
  useEffect(() => {
    if (!show || !view) return
    let raf = 0
    const measure = () => {
      raf = 0
      const c = col.current
      if (!c || view.isDestroyed) return
      const top = c.getBoundingClientRect().top
      const next = new Map<string, number>()
      for (const t of threads) {
        try { next.set(t.def.id, view.coordsAtPos(Math.min(t.from + 1, t.to)).top - top) } catch { /* position not rendered */ }
      }
      setAnchors(prev => (prev.size === next.size && [...next].every(([k, v]) => Math.abs((prev.get(k) ?? -1e9) - v) < 0.5) ? prev : next))
    }
    const schedule = () => { if (!raf) raf = requestAnimationFrame(measure) }
    measure()
    window.addEventListener('scroll', schedule, true)
    window.addEventListener('resize', schedule)
    // Edits can move anchors without changing any thread (e.g. a larger font earlier on the page): re-measure
    // after each document change; setAnchors keeps the old map (no render) when nothing moved.
    const unsubscribe = useDoc.subscribe((st, prev) => { if (st.state.doc !== prev.state.doc) schedule() })
    return () => { unsubscribe(); window.removeEventListener('scroll', schedule, true); window.removeEventListener('resize', schedule); if (raf) cancelAnimationFrame(raf) }
  }, [show, view, threads, layout, zoom])

  // Balloon heights for stacking.
  useLayoutEffect(() => {
    if (!show) return
    const c = col.current
    if (!c) return
    const read = () => {
      const next = new Map<string, number>()
      c.querySelectorAll<HTMLElement>('[data-balloon]').forEach(el => next.set(el.dataset.balloon!, el.offsetHeight))
      setHeights(prev => (prev.size === next.size && [...next].every(([k, v]) => prev.get(k) === v) ? prev : next))
    }
    read()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(read) : null
    c.querySelectorAll('[data-balloon]').forEach(el => ro?.observe(el))
    return () => ro?.disconnect()
  })

  if (!show) return null
  const ys = stackBalloons(threads.filter(t => anchors.has(t.def.id)).map(t => ({ id: t.def.id, anchor: anchors.get(t.def.id)!, height: heights.get(t.def.id) ?? 64 })), active)
  const ro = commentsReadOnly()
  const select = (id: string, from: number, to: number) => { useUi.getState().set({ activeComment: id }); useEditorView.getState().set({ activeCommentId: id }); selectRange(from, to, false) }
  return <aside className="comment-balloons" ref={col} aria-label="Comments">
    {threads.map(t => {
      const y = ys.get(t.def.id)
      const anchor = anchors.get(t.def.id)
      const isActive = t.def.id === active
      return <article key={t.def.id} data-balloon={t.def.id} className={`balloon ${isActive ? 'active' : ''} ${t.def.resolved ? 'resolved' : ''}`} aria-label={`Comment by ${t.def.author}`}
        style={{ transform: `translateY(${y ?? -10000}px)`, visibility: y === undefined ? 'hidden' : undefined }}
        onClick={() => select(t.def.id, t.from, t.to)}>
        {anchor !== undefined && y !== undefined && <span className="balloon-link" aria-hidden="true" style={{ top: Math.max(0, Math.min(anchor - y, 2000)) + 10 }} />}
        <CommentBody c={t.def} threadId={t.def.id} />
        {isActive && t.replies.map(r => <div key={r.id} className="comment-reply"><CommentBody c={r} threadId={t.def.id} /></div>)}
        {!isActive && t.replies.length > 0 && <div className="muted small">{t.replies.length} {t.replies.length === 1 ? 'reply' : 'replies'}</div>}
        <ClaudeThreadStatus id={t.def.id} />
        {isActive && !ro && <div className="comment-actions" onClick={e => e.stopPropagation()}>
          {replyTo === t.def.id
            ? <Composer placeholder="Reply, or mention @Claude" autoFocus onPost={text => { exec(core.replyToComment(t.def.id, text, authorName()), false); commentPosted(t.def.id, text); setReplyTo(null) }} onCancel={() => setReplyTo(null)} />
            : <>
              <button type="button" className="btn small-btn" onClick={() => setReplyTo(t.def.id)}><Reply size={12} /> Reply</button>
              <button type="button" className="btn small-btn" onClick={() => exec(core.resolveComment(t.def.id, !t.def.resolved), false)}>{t.def.resolved ? <><RotateCcw size={12} /> Reopen</> : <><Check size={12} /> Resolve</>}</button>
              {!t.def.resolved && <AskClaudeButton id={t.def.id} />}
              <button type="button" className="btn small-btn" aria-label="Delete thread" title="Delete" onClick={() => { exec(core.deleteComment(t.def.id), false); useUi.getState().set({ activeComment: null }) }}><Trash2 size={12} /></button>
            </>}
        </div>}
      </article>
    })}
  </aside>
}
