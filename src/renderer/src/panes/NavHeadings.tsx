/** Navigation pane > Headings: jump, collapse, drag to reorder sections, right-click to promote, demote, select, delete. */
import { useEffect, useMemo, useRef, useState, type JSX } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import * as core from '@core/commands'
import type { OutlineEntry } from '@core/model/document'
import { useDoc } from '@renderer/state/doc'
import { useFind } from '@renderer/state/find'
import { toast, useUi, type MenuItem } from '@renderer/state/ui'
import { docState, exec, focusEditor } from '@renderer/commands/focus'
import { readOnly, selectRange } from '@renderer/commands/actions/common'
import { currentHeadingIndex, stableOutline, visibleOutline } from './outlineList'
import { VirtualList } from './VirtualList'

const ROW = 27
/** Headings keep their identity through edits; positions do not. */
const keyOf = (e: OutlineEntry): string => e.id ?? `@${e.pos}`

/** Moves the section at `pos` before the block at `before` (null = end); says why when it can't. */
export function moveHeading(pos: number, before: number | null): boolean {
  const ok = exec(core.moveOutlineSection(pos, before), false)
  if (!ok) toast('That section can’t be moved there because it runs across a section break.', 6000)
  return ok
}
/** Where a dragged heading lands when dropped at slot `slot` of the visible rows. undefined = no change. */
export function dropTarget(visible: { entry: OutlineEntry; index: number }[], from: number, slot: number, outline: OutlineEntry[]): number | null | undefined {
  const moving = visible[from].index
  let end = moving + 1
  while (end < outline.length && outline[end].level > outline[moving].level) end++
  const target = slot < visible.length ? visible[slot].index : outline.length
  if (target >= moving && target <= end) return undefined
  return target < outline.length ? outline[target].pos : null
}

export function NavHeadings(): JSX.Element {
  const outline = useDoc(s => stableOutline(s.state.doc))
  const current = useDoc(s => currentHeadingIndex(stableOutline(s.state.doc), s.state.selection.from))
  const matches = useFind(s => s.matches), searching = useFind(s => Boolean(s.query))
  const [folded, setFolded] = useState<Set<string>>(new Set())
  const [focus, setFocus] = useState<string | null>(null)
  const [drag, setDrag] = useState<{ from: number; slot: number } | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const press = useRef<{ row: number; y: number } | null>(null)
  const rows = useMemo(() => visibleOutline(outline, new Set(outline.filter(e => folded.has(keyOf(e))).map(e => e.pos))), [outline, folded])
  /** Headings whose own text or content has a search result. */
  const found = useMemo(() => {
    const out = new Set<number>()
    if (searching) { let h = -1; for (const m of matches) { if (m.story) break; while (h + 1 < outline.length && outline[h + 1].pos <= m.from) h++; if (h >= 0) out.add(h) } }
    return out
  }, [matches, outline, searching])
  // The heading of the caret, or the closest one above it that isn't hidden under a folded heading.
  const shown = rows.findLastIndex(r => r.index <= current)
  const focusRow = Math.max(0, focus === null ? shown : rows.findIndex(r => keyOf(r.entry) === focus))
  const go = (e: OutlineEntry): void => selectRange(e.pos + 1)
  const fold = (e: OutlineEntry, on = !folded.has(keyOf(e))): void => setFolded(f => { const n = new Set(f); if (on) n.add(keyOf(e)); else n.delete(keyOf(e)); return n })
  const focusOn = (i: number): void => { const r = rows[i]; if (!r) return; setFocus(keyOf(r.entry)); requestAnimationFrame(() => list.current?.querySelector<HTMLElement>(`[data-row="${i}"]`)?.focus()) }

  const showLevels = (level: number): void => setFolded(new Set(outline.filter((e, i) => e.level >= level && outline[i + 1]?.level > e.level).map(keyOf)))
  const menu = (e: OutlineEntry, x: number, y: number): void => {
    const locked = readOnly(), act = (cmd: Parameters<typeof exec>[0]) => () => { exec(cmd, false) }
    const items: MenuItem[] = [
      { label: 'Promote', disabled: locked || e.level <= 1, action: act(core.shiftOutlineLevel(e.pos, -1)) },
      { label: 'Demote', disabled: locked || e.level >= 9, action: act(core.shiftOutlineLevel(e.pos, 1)) },
      { separator: true },
      { label: 'Move Up', disabled: locked || !core.moveOutlineSectionBy(e.pos, -1)(docState()), action: act(core.moveOutlineSectionBy(e.pos, -1)) },
      { label: 'Move Down', disabled: locked || !core.moveOutlineSectionBy(e.pos, 1)(docState()), action: act(core.moveOutlineSectionBy(e.pos, 1)) },
      { separator: true },
      { label: 'Select Heading and Content', action: () => { const { state, dispatch } = useDoc.getState(), sel = core.outlineSelection(state.doc, e.pos); if (sel) { dispatch(state.tr.setSelection(sel).scrollIntoView()); focusEditor() } } },
      { label: 'Delete Heading and Content', disabled: locked, action: act(core.deleteOutlineSection(e.pos)) },
      { separator: true },
      { label: 'Expand All', action: () => setFolded(new Set()) },
      { label: 'Collapse All', action: () => showLevels(1) },
      { label: 'Show Heading Levels', submenu: [1, 2, 3, 4, 5].map(n => ({ label: n === 1 ? 'Show Heading 1' : `Show up to Heading ${n}`, action: () => showLevels(n) })) }
    ]
    useUi.getState().set({ menu: { x, y, items } })
  }

  // Dragging: a line shows where the section will land; the list scrolls near its edges.
  useEffect(() => {
    if (!drag) return
    const box = list.current!.querySelector<HTMLElement>('.nav-tree')!
    let y = 0, timer = 0
    const slotAt = (): number => Math.max(0, Math.min(rows.length, Math.round((y - box.getBoundingClientRect().top + box.scrollTop) / ROW)))
    const update = (): void => setDrag(d => { const slot = slotAt(); return d && d.slot !== slot ? { ...d, slot } : d })
    const move = (e: PointerEvent): void => { y = e.clientY; update() }
    const scroll = (): void => { const r = box.getBoundingClientRect(); if (y && y < r.top + 24) box.scrollTop -= 9; else if (y > r.bottom - 24) box.scrollTop += 9; else { timer = requestAnimationFrame(scroll); return } update(); timer = requestAnimationFrame(scroll) }
    const stop = (): void => setDrag(null)
    const up = (): void => {
      setDrag(null)
      if (!y) return
      const before = dropTarget(rows, drag.from, slotAt(), outline)
      if (before !== undefined) moveHeading(rows[drag.from].entry.pos, before)
    }
    const key = (e: KeyboardEvent): void => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); stop() } }
    timer = requestAnimationFrame(scroll)
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', stop); window.addEventListener('keydown', key, true)
    return () => { cancelAnimationFrame(timer); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', stop); window.removeEventListener('keydown', key, true) }
  }, [drag !== null, rows])

  if (!outline.length) return <div className="pane-body"><p className="pane-empty">Headings in your document show up here, so you can jump between them and move whole sections.<br /><br />To make one, click in a line and choose Heading 1 in Home, Styles.</p></div>
  const landing = drag && dropTarget(rows, drag.from, drag.slot, outline) !== undefined ? drag.slot : null
  return <div ref={list} className={`nav-list ${drag ? 'dragging' : ''}`}>
    <VirtualList className="pane-body nav-tree" role="tree" aria-label="Headings" count={rows.length} rowHeight={ROW} reveal={drag ? -1 : shown} row={i => {
      const { entry, index, hasChildren } = rows[i], isFolded = folded.has(keyOf(entry))
      return <div key={keyOf(entry)} data-row={i} role="treeitem" aria-level={entry.level} aria-selected={i === shown} aria-expanded={hasChildren ? !isFolded : undefined} tabIndex={i === focusRow ? 0 : -1}
        className={`nav-heading ${i === shown ? 'active' : ''} ${found.has(index) ? 'has-result' : ''} ${drag?.from === i ? 'moving' : ''}`} style={{ height: ROW, paddingLeft: 4 + (entry.level - 1) * 14 }} title={entry.text}
        onFocus={() => setFocus(keyOf(entry))}
        onPointerDown={e => { if (e.button === 0 && !readOnly()) press.current = { row: i, y: e.clientY } }}
        onPointerMove={e => { if (press.current && e.buttons === 1 && Math.abs(e.clientY - press.current.y) > 5) { setDrag({ from: press.current.row, slot: press.current.row }); press.current = null } }}
        onPointerUp={() => { if (press.current) { press.current = null } }}
        onClick={() => { if (!drag) go(entry) }}
        onContextMenu={e => { e.preventDefault(); e.stopPropagation(); setFocus(keyOf(entry)); menu(entry, e.clientX, e.clientY) }}
        onKeyDown={e => {
          const alt = e.altKey && e.shiftKey && e.key.startsWith('Arrow')
          if (alt) {
            e.preventDefault(); e.stopPropagation()
            if (readOnly()) return
            exec(e.key === 'ArrowUp' || e.key === 'ArrowDown' ? core.moveOutlineSectionBy(entry.pos, e.key === 'ArrowUp' ? -1 : 1) : core.shiftOutlineLevel(entry.pos, e.key === 'ArrowLeft' ? -1 : 1), false)
            setTimeout(() => list.current?.querySelector<HTMLElement>('.nav-heading[tabindex="0"]')?.focus(), 30)
            return
          }
          if (e.ctrlKey || e.metaKey || e.altKey) return
          const done = (f: () => void): void => { e.preventDefault(); f() }
          if (e.key === 'Enter' || e.key === ' ') done(() => go(entry))
          else if (e.key === 'ArrowDown') done(() => focusOn(Math.min(rows.length - 1, i + 1)))
          else if (e.key === 'ArrowUp') done(() => focusOn(Math.max(0, i - 1)))
          else if (e.key === 'ArrowRight' && hasChildren) done(() => isFolded ? fold(entry, false) : focusOn(i + 1))
          else if (e.key === 'ArrowLeft') done(() => { if (hasChildren && !isFolded) fold(entry, true); else { const up = rows.slice(0, i).findLastIndex(r => r.entry.level < entry.level); if (up >= 0) focusOn(up) } })
          else if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) done(() => { const r = e.currentTarget.getBoundingClientRect(); menu(entry, r.left + 30, r.bottom) })
        }}>
        {hasChildren ? <button type="button" tabIndex={-1} className="nav-toggle" aria-label={isFolded ? 'Expand' : 'Collapse'} onPointerDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); fold(entry) }}>{isFolded ? <ChevronRight size={12} /> : <ChevronDown size={12} />}</button> : <span className="nav-toggle" />}
        <span className="nav-text">{entry.text || <i className="muted">(empty heading)</i>}</span>
      </div>
    }} />
    {landing !== null && <DropLine list={list} slot={landing} />}
  </div>
}
function DropLine({ list, slot }: { list: React.RefObject<HTMLDivElement | null>; slot: number }): JSX.Element {
  const box = list.current?.querySelector<HTMLElement>('.nav-tree')
  return <div className="nav-drop" style={{ top: slot * ROW + 4 - (box?.scrollTop ?? 0) }} />
}
