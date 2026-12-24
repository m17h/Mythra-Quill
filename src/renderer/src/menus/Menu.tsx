/**
 * Renders the open menu (context menu and ribbon dropdowns) from ui.menu, and the open popup
 * (galleries, colour palettes, table grid) from ui.popup. Keyboard navigable (arrows, Enter, Esc).
 * Menus, submenus and popups pop in and out (styles/motion.css); each stays mounted, inert, while
 * it animates out.
 */
import { useEffect, useLayoutEffect, useRef, useState, type JSX, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronRight } from 'lucide-react'
import { placeFloating, shortcutLabel, useUi, type AnchorRect, type MenuItem } from '@renderer/state/ui'
import { getCommand, isChecked, isEnabled, run } from '@renderer/commands/registry'
import { focusEditor } from '@renderer/commands/focus'
import { shortcutFor } from '@renderer/commands/shortcuts'
import { useDoc } from '@renderer/state/doc'
import { MOTION, motionState, usePresentValue } from '@renderer/motion/presence'

const itemDisabled = (it: MenuItem) => Boolean(it.disabled || (it.command ? !isEnabled(it.command, it.arg) : false))

interface SubAt { x: number; y: number; flipX: number }

/**
 * A submenu slot under its parent item; keeps the submenu mounted while it animates out.
 * Portalled to <body>: the parent menu's open/close animation uses `transform`, which would
 * otherwise make it the containing block of the fixed-position submenu and shift it.
 * React events still bubble through the parent item as before. An open submenu also animates out
 * with its parent (portalled, it is not inside the parent's fading element).
 */
function Submenu({ items, at, onDone, depth, parentClosing }: { items: MenuItem[]; at: SubAt | null; onDone: () => void; depth: number; parentClosing: boolean }): JSX.Element | null {
  const { value, closing } = usePresentValue(at, MOTION.fast)
  if (!value) return null
  return createPortal(<MenuList items={items} x={value.x} y={value.y} flipX={value.flipX} onDone={onDone} depth={depth} closing={closing || parentClosing} />, document.body)
}

function MenuList({ items, x, y, flipX, onDone, depth, minWidth, anchor, closing = false }: { items: MenuItem[]; x: number; y: number; /** Right edge to use when a submenu flips to the left of its item. */ flipX?: number; onDone: () => void; depth: number; minWidth?: number; anchor?: AnchorRect; closing?: boolean }): JSX.Element {
  const ref = useRef<HTMLUListElement>(null)
  const [pos, setPos] = useState<{ x: number; y: number; maxHeight?: number; side?: 'top' | 'left' | 'right' }>({ x, y })
  const [placed, setPlaced] = useState(false)
  const [open, setOpen] = useState<number | null>(null)
  const [sub, setSub] = useState<SubAt | null>(null)
  const [focus, setFocus] = useState(-1)
  // Menus are position:fixed at the app root, so no overflow container can clip them. Place fully inside
  // the viewport (flip above the anchor when there is no room below) and focus WITHOUT scrolling anything.
  // While closing, keep the last position (the list animates out where it was).
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || closing) return
    const r = el.getBoundingClientRect()
    const vw = window.innerWidth, vh = window.innerHeight
    if (depth) {
      let nx = x
      let side: 'left' | 'right' = 'right'
      if (nx + r.width > vw - 4) { nx = Math.max(4, (flipX ?? x) - r.width); side = 'left' }
      const ny = y + r.height > vh - 4 ? Math.max(4, vh - r.height - 4) : y
      setPos({ x: nx, y: ny, maxHeight: vh - 8, side })
    } else {
      const p = placeFloating(x, y, r.width, r.height, vw, vh, anchor)
      // Flipped above its anchor (no room below): rise from the anchor instead of dropping.
      setPos({ ...p, side: anchor && p.y < anchor.top ? 'top' : undefined })
    }
    setPlaced(true)
  }, [x, y, flipX, depth, closing])
  // Take focus once visible: while still `visibility: hidden` (before placement) the list cannot be
  // focused, which left keys (Escape, arrows) going to the editor. Under Reduce animations every
  // property transitions for 1ms (styles/motion.css), visibility included, so retry next frame.
  useLayoutEffect(() => {
    const el = ref.current
    if (!placed || depth !== 0 || closing || !el) return
    el.focus({ preventScroll: true })
    if (document.activeElement === el) return
    const id = requestAnimationFrame(() => { if (!el.contains(document.activeElement)) el.focus({ preventScroll: true }) })
    return () => cancelAnimationFrame(id)
  }, [placed])
  const activate = (it: MenuItem, i: number, el?: HTMLElement) => {
    if (it.separator || it.heading || itemDisabled(it)) return
    if (it.submenu) {
      const r = (el ?? ref.current?.children[i] as HTMLElement | undefined)?.getBoundingClientRect()
      if (r) { setOpen(i); setSub({ x: r.right - 2, y: r.top - 4, flipX: r.left + 2 }) }
      return
    }
    onDone()
    if (it.action) it.action()
    else if (it.command) run(it.command, it.arg)
    if (!useUi.getState().dialog && !useUi.getState().backstage) focusEditor()
  }
  const selectable = items.map((it, i) => (it.separator || it.heading ? -1 : i)).filter(i => i >= 0)
  return <ul ref={ref} className="menu" role="menu" tabIndex={-1} data-motion="pop" data-state={motionState(closing)} data-placement={pos.side} inert={closing}
    style={{ left: pos.x, top: pos.y, minWidth, maxHeight: pos.maxHeight, visibility: placed ? undefined : 'hidden' }}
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
      const sc = it.shortcut ?? (it.command ? shortcutFor(it.command, it.arg) : undefined)
      const checked = it.checked ?? (it.command && it.arg === undefined && getCommand(it.command)?.checked ? isChecked(it.command) : false)
      return <li key={i} role={checked !== undefined && getCommand(it.command ?? '')?.checked ? 'menuitemcheckbox' : 'menuitem'} aria-checked={checked || undefined} aria-disabled={disabled} aria-haspopup={it.submenu ? 'menu' : undefined}
        className={`menu-item ${disabled ? 'disabled' : ''} ${focus === i ? 'focus' : ''}`}
        onMouseEnter={e => { setFocus(i); if (it.submenu) activate(it, i, e.currentTarget); else setOpen(null) }}
        onMouseDown={e => e.preventDefault()} onClick={e => { e.stopPropagation(); activate(it, i, e.currentTarget) }}>
        <span className="menu-check">{checked ? <Check size={13} /> : it.icon ? <span className="menu-icon" style={{ background: it.icon }} /> : null}</span>
        <span className="menu-label" style={it.style}>{it.label}</span>
        {sc && <span className="menu-shortcut">{shortcutLabel(sc)}</span>}
        {it.submenu && <ChevronRight size={13} className="menu-arrow" />}
        {it.submenu && <Submenu items={it.submenu} at={open === i ? sub : null} onDone={onDone} depth={depth + 1} parentClosing={closing} />}
      </li>
    })}
  </ul>
}

const surfaceIds = new WeakMap<object, number>()
let surfaceSeq = 0
/** Each opened menu/popup gets a fresh element (even one reopened at the same spot mid-exit). */
function surfaceId(o: object): number {
  let id = surfaceIds.get(o)
  if (id === undefined) surfaceIds.set(o, (id = ++surfaceSeq))
  return id
}

export function MenuHost(): JSX.Element | null {
  const menu = useUi(s => s.menu)
  // Keep the last menu on screen while it animates out (item click, Escape, outside click).
  const shown = usePresentValue(menu, MOTION.fast)
  useEffect(() => {
    if (!menu) return
    const close = (e: MouseEvent) => {
      if ((e.target as HTMLElement).closest?.('.menu')) return
      // A press on the button that opened the menu: its click toggles the menu closed (closing it here
      // would make that click reopen it and replay the opening animation).
      if (menu.opener?.contains(e.target as Node)) return
      useUi.getState().set({ menu: null })
    }
    const blur = () => useUi.getState().set({ menu: null })
    window.addEventListener('mousedown', close, true)
    window.addEventListener('blur', blur)
    window.addEventListener('resize', blur)
    return () => { window.removeEventListener('mousedown', close, true); window.removeEventListener('blur', blur); window.removeEventListener('resize', blur) }
  }, [menu])
  const m = shown.value
  if (!m) return null
  return <MenuList key={surfaceId(m)} items={m.items} x={m.x} y={m.y} minWidth={m.minWidth} anchor={m.anchor} depth={0} closing={shown.closing} onDone={() => useUi.getState().set({ menu: null })} />
}

type Popup = NonNullable<ReturnType<typeof useUi.getState>['popup']>

/** Popup host: galleries and pickers anchored under ribbon controls. */
export function PopupHost(): JSX.Element | null {
  const popup = useUi(s => s.popup)
  // Keep the last popup on screen while it animates out (pick, Escape, outside click).
  const shown = usePresentValue(popup, MOTION.fast)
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
  const p = shown.value
  if (!p) return null
  return <PopupView key={surfaceId(p)} popup={p} closing={shown.closing} />
}

function PopupView({ popup, closing }: { popup: Popup; closing: boolean }): JSX.Element {
  useDoc(s => s.tick)
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ x: number; y: number; maxHeight: number } | null>(null)
  // Fixed at the app root (never inside the ribbon's overflow box); re-placed whenever its content resizes.
  // While closing it keeps its last position.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || closing) return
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
  }, [popup, closing])
  // Flipped above its anchor (no room below): rise from the anchor instead of dropping.
  const top = !!(pos && popup.anchor && pos.y < popup.anchor.top)
  return <div ref={ref} className="popup" data-motion={pos ? 'pop' : undefined} data-state={motionState(closing)} data-placement={top ? 'top' : undefined} inert={closing}
    style={{ left: pos?.x ?? popup.x, top: pos?.y ?? popup.y, maxHeight: pos?.maxHeight, visibility: pos ? 'visible' : 'hidden' }}>{popup.render() as ReactNode}</div>
}
