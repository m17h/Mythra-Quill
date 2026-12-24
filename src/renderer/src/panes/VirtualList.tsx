/** A long list of equal-height rows that only builds the ones in view (headings and results of long documents). */
import { useEffect, useLayoutEffect, useRef, useState, type HTMLAttributes, type JSX, type ReactNode } from 'react'

export function rowsInView(scrollTop: number, height: number, rowHeight: number, count: number, extra = 8): { first: number; last: number } {
  const first = Math.max(0, Math.min(count, Math.floor(scrollTop / rowHeight) - extra))
  return { first, last: Math.min(count, Math.ceil((scrollTop + height) / rowHeight) + extra) }
}

export function VirtualList({ count, rowHeight, reveal, row, ...rest }: { count: number; rowHeight: number; /** Row to keep in view when it changes. */ reveal: number; row: (index: number) => ReactNode } & HTMLAttributes<HTMLDivElement>): JSX.Element {
  const box = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState({ top: 0, height: 800 })
  useLayoutEffect(() => {
    const el = box.current!, ro = new ResizeObserver(() => setAt({ top: el.scrollTop, height: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  useEffect(() => {
    const el = box.current!
    if (reveal < 0) return
    const y = reveal * rowHeight
    if (y < el.scrollTop) el.scrollTop = y - rowHeight; else if (y + rowHeight > el.scrollTop + el.clientHeight) el.scrollTop = y + rowHeight * 2 - el.clientHeight
  }, [reveal])
  const { first, last } = rowsInView(at.top, at.height, rowHeight, count)
  return <div ref={box} {...rest} onScroll={e => setAt({ top: e.currentTarget.scrollTop, height: e.currentTarget.clientHeight })}>
    <div role="presentation" style={{ height: count * rowHeight, position: 'relative' }}><div role="presentation" style={{ position: 'absolute', left: 0, right: 0, top: first * rowHeight }}>{Array.from({ length: Math.max(0, last - first) }, (_, i) => row(first + i))}</div></div>
  </div>
}
