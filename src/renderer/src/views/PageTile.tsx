/** One lazily drawn page: empty paper until it scrolls near the window, redrawn while visible when the layout changes. */
import { memo, useEffect, useRef, type JSX } from 'react'
import { useDoc } from '@renderer/state/doc'
import { clonePage, type PageBox } from './pageClone'

/** Typing repaints visible thumbnails only after a pause. */
const REDRAW_MS = 700

function Tile({ page, scale, current, label, onOpen, onContextMenu }: { page: PageBox; scale: number; current: boolean; label: string; onOpen: (e: React.MouseEvent | React.KeyboardEvent) => void; onContextMenu?: (e: React.MouseEvent) => void }): JSX.Element {
  const host = useRef<HTMLDivElement>(null), tile = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const el = host.current!
    let visible = false, timer: ReturnType<typeof setTimeout> | undefined, drawnFor: unknown = null, idle = 0
    const draw = (): void => {
      timer = undefined
      const { view, layout, state } = useDoc.getState()
      if (!visible || !view || view.isDestroyed || drawnFor === layout) return
      const clone = clonePage(view, page.index, scale)
      if (clone) { el.replaceChildren(clone); drawnFor = layout }
      void state
    }
    const later = (ms: number): void => { clearTimeout(timer); timer = setTimeout(() => { idle = requestAnimationFrame(draw) }, ms) }
    const io = new IntersectionObserver(entries => {
      visible = entries.at(-1)!.isIntersecting
      if (visible) later(0)
      // Far away again: give the memory back.
      else { clearTimeout(timer); el.replaceChildren(); drawnFor = null }
    }, { rootMargin: '300px 0px' })
    io.observe(el)
    const off = useDoc.subscribe((s, p) => { if (visible && (s.layout !== p.layout || s.version !== p.version)) { drawnFor = null; later(REDRAW_MS) } })
    return () => { io.disconnect(); off(); clearTimeout(timer); cancelAnimationFrame(idle) }
  }, [page.index, page.width, page.height, scale])
  useEffect(() => { if (current) tile.current?.scrollIntoView({ block: 'nearest' }) }, [current])
  return <button ref={tile} type="button" className={`page-tile ${current ? 'active' : ''}`} aria-label={label} aria-current={current ? 'page' : undefined} onClick={onOpen} onContextMenu={onContextMenu}>
    <div ref={host} className="page-tile-paper" style={{ width: page.width * scale, height: page.height * scale }} />
    <span className="page-tile-number">{page.index + 1}</span>
  </button>
}
/** Redrawn by its own subscription; props only change when the page itself does (callbacks depend on its number alone). */
export const PageTile = memo(Tile, (a, b) => a.page.index === b.page.index && a.page.width === b.page.width && a.page.height === b.page.height && a.scale === b.scale && a.current === b.current && a.label === b.label)
