/**
 * Renders the open menu (context menu and ribbon dropdowns) from ui.menu, and the open popup
 * (galleries, colour palettes, table grid) from ui.popup. Keyboard navigable (arrows, Enter, Esc).
 */
import { useEffect, useLayoutEffect, useRef, useState, type JSX, type ReactNode } from 'react'
import { Check, ChevronRight } from 'lucide-react'
import { placeFloating, shortcutLabel, useUi, type AnchorRect, type MenuItem } from '@renderer/state/ui'
import { getCommand, isChecked, isEnabled, run } from '@renderer/commands/registry'
import { focusEditor } from '@renderer/commands/focus'
import { useDoc } from '@renderer/state/doc'

const itemDisabled = (it: MenuItem) => Boolean(it.disabled || (it.command ? !isEnabled(it.command, it.arg) : false))

function MenuList({ items, x, y, onDone, depth, minWidth, anchor }: { items: MenuItem[]; x: number; y: number; onDone: () => void; depth: number; minWidth?: number; anchor?: AnchorRect }): JSX.Element {
  const ref = useRef<HTMLUListElement>(null)
  const [pos, setPos] = useState<{ x: number; y: number; maxHeight?: number }>({ x, y })
  const [placed, setPlaced] = useState(false)
  const [open, setOpen] = useState<number | null>(null)
  const [sub, setSub] = useState<{ x: number; y: number } | null>(null)
  const [focus, setFocus] = useState(-1)
  // Menus are position:fixed at the app root, so no overflow container can clip them. Place fully inside
  // the viewport (flip above the anchor when there is no room below) and focus WITHOUT scrolling anything.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const vw = window.innerWidth, vh = window.innerHeight
    if (depth) {
      let nx = x
      if (nx + r.width > vw - 4) nx = Math.max(4, x - r.width - (el.parentElement?.offsetWidth ?? 0) + 4)
      const ny = y + r.height > vh - 4 ? Math.max(4, vh - r.height - 4) : y
      setPos({ x: nx, y: ny, maxHeight: vh - 8 })
    } else setPos(placeFloating(x, y, r.width, r.height, vw, vh, anchor))
    setPlaced(true)
    if (depth === 0) el.focus({ preventScroll: true })
  }, [x, y, depth])
  const activate = (it: MenuItem, i: number, el?: HTMLElement) => {
    if (it.separator || it.heading || itemDisabled(it)) return
    if (it.submenu) {
      const r = (el ?? ref.current?.children[i] as HTMLElement | undefined)?.getBoundingClientRect()
      if (r) { setOpen(i); setSub({ x: r.right - 2, y: r.top - 4 }) }
      return
    }
    onDone()
    if (it.action) it.action()
    else if (it.command) run(it.command, it.arg)
    if (!useUi.getState().dialog && !useUi.getState().backstage) focusEditor()
  }
  const selectable = items.map((it, i) => (it.separator || it.heading ? -1 : i)).filter(i => i >= 0)
  return <ul ref={ref} className="menu" role="menu" tabIndex={-1} style={{ left: pos.x, top: pos.y, minWidth, maxHeight: pos.maxHeight, visibility: placed ? undefined : 'hidden' }}
    onKeyDown={e => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); e.stopPropagation()
        const cur = selectable.indexOf(focus)
        setFocus(e.key === 'ArrowDown' ? selectable[(cur + 1) % selectable.length] : selectable[(cur - 1 + selectable.length) % selectable.length])
      } else if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight') {
        e.preventDefault(); e.stopPropagation()
        if (focus >= 0) activate(items[focus], focus)
      } else if (e.key === 'Escape' || (e.key === 'ArrowLeft' && depth > 0)) {
        e.preventDefault(); e.stopPropagation()
        onDone(); focusEditor()
      } else if (e.key.length === 1 && /\w/.test(e.key)) {
        const start = selectable.indexOf(focus)
        const order = [...selectable.slice(start + 1), ...selectable.slice(0, start + 1)]
        const hit = order.find(i => items[i].label?.toLowerCase().startsWith(e.key.toLowerCase()))
        if (hit !== undefined) setFocus(hit)
      }
    }}>
    {items.map((it, i) => {
      if (it.separator) return <li key={i} className="menu-sep" role="separator" />
      if (it.heading) return <li key={i} className="menu-heading" role="presentation">{it.label}</li>
      const disabled = itemDisabled(it)
      const sc = it.shortcut ?? (it.command && it.arg === undefined ? getCommand(it.command)?.shortcut : undefined)
      const checked = it.checked ?? (it.command && it.arg === undefined && getCommand(it.command)?.checked ? isChecked(it.command) : false)
      return <li key={i} role={checked !== undefined && getCommand(it.command ?? '')?.checked ? 'menuitemcheckbox' : 'menuitem'} aria-checked={checked || undefined} aria-disabled={disabled} aria-haspopup={it.submenu ? 'menu' : undefined}
        className={`menu-item ${disabled ? 'disabled' : ''} ${focus === i ? 'focus' : ''}`}
        onMouseEnter={e => { setFocus(i); if (it.submenu) activate(it, i, e.currentTarget); else setOpen(null) }}
        onMouseDown={e => e.preventDefault()} onClick={e => { e.stopPropagation(); activate(it, i, e.currentTarget) }}>
        <span className="menu-check">{checked ? <Check size={13} /> : it.icon ? <span className="menu-icon" style={{ background: it.icon }} /> : null}</span>
        <span className="menu-label" style={it.style}>{it.label}</span>
        {sc && <span className="menu-shortcut">{shortcutLabel(sc)}</span>}
        {it.submenu && <ChevronRight size={13} className="menu-arrow" />}
        {it.submenu && open === i && sub && <MenuList items={it.submenu} x={sub.x} y={sub.y} onDone={onDone} depth={depth + 1} />}
      </li>
    })}
  </ul>
}

export function MenuHost(): JSX.Element | null {
  const menu = useUi(s => s.menu)
  useEffect(() => {
    if (!menu) return
    const close = (e: MouseEvent) => { if ((e.target as HTMLElement).closest?.('.menu')) return; useUi.getState().set({ menu: null }) }
    const blur = () => useUi.getState().set({ menu: null })
    window.addEventListener('mousedown', close, true)
    window.addEventListener('blur', blur)
    window.addEventListener('resize', blur)
    return () => { window.removeEventListener('mousedown', close, true); window.removeEventListener('blur', blur); window.removeEventListener('resize', blur) }
  }, [menu])
  if (!menu) return null
  return <MenuList key={`${menu.x},${menu.y}`} items={menu.items} x={menu.x} y={menu.y} minWidth={menu.minWidth} anchor={menu.anchor} depth={0} onDone={() => useUi.getState().set({ menu: null })} />
}

/** Popup host: galleries and pickers anchored under ribbon controls. */
export function PopupHost(): JSX.Element | null {
  const popup = useUi(s => s.popup)
  useDoc(s => s.tick)
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ x: number; y: number; maxHeight: number } | null>(null)
  // Fixed at the app root (never inside the ribbon's overflow box); re-placed whenever its content resizes.
  useLayoutEffect(() => {
    const el = ref.current
    if (!popup || !el) { setPos(null); return }
    const place = () => {
      const inner = el.firstElementChild as HTMLElement | null
      const w = inner?.offsetWidth ?? el.offsetWidth, h = inner?.scrollHeight ?? el.scrollHeight
      const next = placeFloating(popup.x, popup.y, w, h, window.innerWidth, window.innerHeight, popup.anchor)
      setPos(p => (p && p.x === next.x && p.y === next.y && p.maxHeight === next.maxHeight ? p : next))
    }
    place()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(place) : null
    if (ro && el.firstElementChild) ro.observe(el.firstElementChild)
    return () => ro?.disconnect()
  }, [popup])
  useEffect(() => {
    if (!popup) return
    const close = (e: MouseEvent) => {
      const t = e.target as HTMLElement
      if (t.closest?.('.popup') || t.closest?.('.menu')) return
      // Clicking the same anchor toggles via openPopupAt; let that handler run.
      if (t.closest?.('.rb-split-arrow, .rb-dropdown, .rb-gallery-more')) return
      useUi.getState().set({ popup: null })
    }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { useUi.getState().set({ popup: null }); focusEditor() } }
    const blur = () => useUi.getState().set({ popup: null })
    window.addEventListener('mousedown', close, true)
    window.addEventListener('keydown', key, true)
    window.addEventListener('resize', blur)
    return () => { window.removeEventListener('mousedown', close, true); window.removeEventListener('keydown', key, true); window.removeEventListener('resize', blur) }
  }, [popup])
  if (!popup) return null
  return <div ref={ref} className="popup" style={{ left: pos?.x ?? popup.x, top: pos?.y ?? popup.y, maxHeight: pos?.maxHeight, visibility: pos ? 'visible' : 'hidden' }}>{popup.render() as ReactNode}</div>
}
