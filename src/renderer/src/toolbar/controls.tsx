/**
 * Ribbon building blocks: buttons, split buttons, dropdowns, colour pickers, comboboxes, spinners,
 * groups with dialog launchers. Same design language as Cellar's toolbar/controls.tsx.
 */
import { useEffect, useLayoutEffect, useRef, useState, type ComponentType, type CSSProperties, type JSX, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown } from 'lucide-react'
import { getCommand, isChecked, isEnabled, run } from '@renderer/commands/registry'
import { useCommandEnabled, useCommandState, useLive } from './commandState'
import { focusEditor } from '@renderer/commands/focus'
import { shortcutFor } from '@renderer/commands/shortcuts'
import { commandDescription } from '@renderer/commands/commandInfo'
import { closePopup, openMenuAt, openPopupAt, shortcutLabel, useUi, type MenuItem } from '@renderer/state/ui'
import { motionState, usePresence } from '@renderer/motion/presence'

export type Icon = ComponentType<{ size?: number; strokeWidth?: number; color?: string; className?: string }>

export function tip(label: string, command?: string, extra?: string): string {
  const sc = command ? shortcutFor(command) : undefined, more = extra ?? (command ? commandDescription(command) : undefined)
  return `${label}${sc ? ` (${shortcutLabel(sc)})` : ''}${more ? `\n${more}` : ''}`
}
/** Marks a control with what it runs, for its right-click menu (Add to Quick Access Toolbar). */
export const commandAttrs = (command?: string, arg?: unknown): { 'data-command'?: string; 'data-arg'?: string } =>
  command ? { 'data-command': command, 'data-arg': arg === undefined ? undefined : JSON.stringify(arg) } : {}
const keepFocus = (e: { preventDefault(): void }) => e.preventDefault()

export function RButton(props: {
  icon?: Icon; label: string; command?: string; arg?: unknown; onClick?: () => void; active?: boolean
  large?: boolean; showLabel?: boolean; disabled?: boolean; title?: string; children?: ReactNode; className?: string
}): JSX.Element {
  const { icon: I, label, command, arg, onClick, large, showLabel } = props
  // Subscribes to this command's enabled/pressed state only (not to document revisions).
  const state = useCommandState(command, arg)
  const disabled = props.disabled ?? (command ? !state.enabled : false)
  const active = props.active ?? (command && arg === undefined ? state.checked : false)
  return <button type="button" className={`rb-btn ${large ? 'rb-large' : ''} ${active ? 'active' : ''} ${props.className ?? ''}`} {...commandAttrs(command, arg)}
    aria-label={label} aria-pressed={props.active !== undefined || (command && getCommand(command)?.checked) ? Boolean(active) : undefined}
    title={props.title ?? tip(label, command)} disabled={disabled} onMouseDown={keepFocus}
    onClick={() => { if (onClick) onClick(); else if (command) { run(command, arg); if (!useUi.getState().dialog) focusEditor() } }}>
    {I && <I size={large ? 22 : 16} strokeWidth={1.75} />}
    {props.children}
    {(showLabel || large) && <span className="rb-label">{label}</span>}
  </button>
}

/**
 * Button opening a menu (items) or a custom popup (popup). `enabled` is evaluated live (subscribed like
 * a command's state); `disabled` is a static override.
 */
export function RDropdown(props: { icon?: Icon; label: string; items?: () => MenuItem[]; popup?: () => ReactNode; large?: boolean; showLabel?: boolean; title?: string; disabled?: boolean; enabled?: () => boolean; children?: ReactNode; className?: string }): JSX.Element {
  const ref = useRef<HTMLButtonElement>(null)
  const I = props.icon
  const enabled = useLive(() => props.enabled ? props.enabled() : true)
  return <button ref={ref} type="button" className={`rb-btn rb-dropdown ${props.large ? 'rb-large' : ''} ${props.className ?? ''}`} aria-label={props.label} aria-haspopup="menu"
    title={props.title ?? props.label} disabled={props.disabled || !enabled} onMouseDown={keepFocus}
    onClick={() => { if (props.popup) openPopupAt(ref.current!, props.label, props.popup); else if (props.items) openMenuAt(ref.current!, props.items()) }}>
    {I && <I size={props.large ? 22 : 16} strokeWidth={1.75} />}
    {props.children}
    {(props.showLabel || props.large) && <span className="rb-label">{props.label}</span>}
    <ChevronDown size={10} className="rb-caret" />
  </button>
}

/** Split button: main part runs the default action, the arrow opens a menu or popup. */
export function RSplit(props: { icon: Icon; label: string; command?: string; arg?: unknown; onClick?: () => void; items?: () => MenuItem[]; popup?: () => ReactNode; large?: boolean; showLabel?: boolean; indicator?: string | null; active?: boolean; disabled?: boolean; /** What the main part runs, when it is run through onClick. */ runs?: { command: string; arg?: unknown } }): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const I = props.icon
  const state = useCommandState(props.command, props.arg)
  const disabled = props.disabled ?? (props.command ? !state.enabled : false)
  const active = props.active ?? (props.command && props.arg === undefined ? state.checked : false)
  return <div className={`rb-split ${props.large ? 'rb-large' : ''} ${active ? 'active' : ''} ${disabled ? 'disabled' : ''}`} ref={ref} {...(props.runs ? commandAttrs(props.runs.command, props.runs.arg) : commandAttrs(props.command, props.arg))}>
    <button type="button" className="rb-split-main" aria-label={props.label} aria-pressed={active || undefined} title={tip(props.label, props.command ?? props.runs?.command)} disabled={disabled} onMouseDown={keepFocus}
      onClick={() => { if (props.onClick) props.onClick(); else if (props.command) run(props.command, props.arg); if (!useUi.getState().dialog) focusEditor() }}>
      <span className="rb-icon-wrap"><I size={props.large ? 22 : 16} strokeWidth={1.75} />{props.indicator !== undefined && <span className="rb-color-bar" style={{ background: props.indicator ?? 'transparent', outline: props.indicator ? 'none' : '1px solid var(--border-strong)' }} />}</span>
      {(props.showLabel || props.large) && <span className="rb-label">{props.label}</span>}
    </button>
    <button type="button" className="rb-split-arrow" aria-label={`${props.label} options`} aria-haspopup="menu" disabled={disabled && !props.items && !props.popup} onMouseDown={keepFocus}
      onClick={() => { if (props.popup) openPopupAt(ref.current!, props.label, props.popup); else if (props.items) openMenuAt(ref.current!, props.items()) }}>
      <ChevronDown size={10} />
    </button>
  </div>
}

// Ribbon groups (with dialog launchers) live in AdaptiveRibbon.tsx: tabs import `AdaptiveGroup as RGroup`.
export const RStack = (props: { children: ReactNode; className?: string }): JSX.Element => <div className={`rb-stack ${props.className ?? ''}`}>{props.children}</div>
export const RRow = (props: { children: ReactNode }): JSX.Element => <div className="rb-row">{props.children}</div>
export const RSep = (): JSX.Element => <span className="rb-sep" aria-hidden="true" />

/** Checkbox in the ribbon (Ruler, Header Row, …) bound to a command's checked state. */
export function RCheck(props: { label: string; command: string; arg?: unknown; checked?: boolean }): JSX.Element {
  const bits = useLive(() => (isEnabled(props.command, props.arg) ? 1 : 0) | (isChecked(props.command) ? 2 : 0))
  const checked = props.checked ?? (bits & 2) !== 0
  return <label className="rb-check" {...commandAttrs(props.command, props.arg)} title={tip(props.label, props.command)} onMouseDown={keepFocus}>
    <input type="checkbox" checked={checked} disabled={(bits & 1) === 0} onChange={() => { run(props.command, props.arg); focusEditor() }} />{props.label}
  </label>
}

/** Editable combobox (font name / size). `options` may include headings via `group` objects. */
export function RCombo(props: { value: string; options: string[]; width: number; label: string; onCommit: (v: string) => void; fontPreview?: boolean; disabled?: boolean; recent?: string[] }): JSX.Element {
  const [text, setText] = useState(props.value)
  const [open, setOpen] = useState(false)
  // The list pops in/out; it stays mounted (at its last position, inert) while it animates out.
  const presence = usePresence(open)
  const [focused, setFocused] = useState(false)
  const [hi, setHi] = useState(-1)
  const ref = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  useEffect(() => { if (!focused) setText(props.value) }, [props.value, focused])
  const [pos, setPos] = useState<CSSProperties | null>(null)
  // The list is portalled to <body> with fixed positioning so the ribbon (overflow: hidden/auto) neither
  // clips it nor scrolls to reveal it. Reposition on open, resize and any scroll; close if the anchor leaves view.
  useLayoutEffect(() => {
    if (!open) { if (!presence.mounted) setPos(null); return }
    const place = () => {
      const r = ref.current?.getBoundingClientRect()
      if (!r || r.width === 0) { setOpen(false); return }
      // Anchor scrolled out of the (horizontally scrolling) ribbon: close rather than float detached.
      const clip = ref.current?.closest('.ribbon-body')?.getBoundingClientRect()
      if (clip && clip.width > 0 && (r.right < clip.left + 4 || r.left > clip.right - 4)) { setOpen(false); return }
      const below = window.innerHeight - r.bottom - 8, above = r.top - 8
      const up = below < 200 && above > below
      const maxHeight = Math.max(80, Math.min(360, up ? above : below))
      const left = Math.max(4, Math.min(r.left, window.innerWidth - Math.max(r.width, 180) - 4))
      const maxWidth = window.innerWidth - left - 4
      setPos(up ? { left, bottom: window.innerHeight - r.top + 2, minWidth: r.width, maxHeight, maxWidth } : { left, top: r.bottom + 2, minWidth: r.width, maxHeight, maxWidth })
    }
    place()
    const h = (e: MouseEvent) => { const t = e.target as Node; if (!ref.current?.contains(t) && !listRef.current?.contains(t)) setOpen(false) }
    const onScroll = (e: Event) => { if (!listRef.current?.contains(e.target as Node)) place() }
    window.addEventListener('mousedown', h)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', onScroll, true)
    return () => { window.removeEventListener('mousedown', h); window.removeEventListener('resize', place); window.removeEventListener('scroll', onScroll, true) }
  }, [open, presence.mounted])
  // Centre the current value inside the list only (never scrollIntoView: it also scrolls the ribbon/page).
  useEffect(() => {
    if (!open || !pos) return
    const list = listRef.current; if (!list) return
    const item = list.querySelector<HTMLElement>('li.active')
    if (item) list.scrollTop = Math.max(0, item.offsetTop - (list.clientHeight - item.offsetHeight) / 2)
  }, [open, pos !== null])
  useEffect(() => {
    if (!open || hi < 0) return
    const list = listRef.current, item = list?.querySelector<HTMLElement>('li.hi')
    if (!list || !item) return
    if (item.offsetTop < list.scrollTop) list.scrollTop = item.offsetTop
    else if (item.offsetTop + item.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = item.offsetTop + item.offsetHeight - list.clientHeight
  }, [hi, open])
  const filtered = focused && text && text !== props.value ? props.options.filter(o => o.toLowerCase().startsWith(text.toLowerCase())) : props.options
  const commit = (v: string) => { setOpen(false); if (v.trim()) props.onCommit(v.trim()); focusEditor() }
  return <div className={`rb-combo ${props.disabled ? 'disabled' : ''}`} style={{ width: props.width }} ref={ref}>
    <input aria-label={props.label} title={props.label} role="combobox" aria-expanded={open} disabled={props.disabled} spellCheck={false}
      value={focused ? text : props.value}
      onFocus={e => { setFocused(true); setText(props.value); e.currentTarget.select() }}
      onBlur={() => setFocused(false)}
      onChange={e => { setText(e.target.value); setOpen(true); setHi(0) }}
      onKeyDown={e => {
        if (e.key === 'Enter') { e.preventDefault(); commit(open && hi >= 0 && filtered[hi] ? filtered[hi] : text); e.currentTarget.blur() }
        else if (e.key === 'Escape') { e.preventDefault(); setOpen(false); e.currentTarget.blur(); focusEditor() }
        else if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setHi(h => Math.min(filtered.length - 1, h + 1)) }
        else if (e.key === 'ArrowUp') { e.preventDefault(); setHi(h => Math.max(0, h - 1)) }
      }} />
    <button type="button" className="rb-combo-arrow" tabIndex={-1} aria-label={`${props.label} list`} disabled={props.disabled} onMouseDown={keepFocus} onClick={() => setOpen(o => !o)}><ChevronDown size={10} /></button>
    {presence.mounted && pos && createPortal(<ul className="rb-combo-list" role="listbox" ref={listRef} style={pos} onMouseDown={keepFocus}
      data-motion="pop" data-state={motionState(presence.closing)} data-placement={pos.bottom !== undefined ? 'top' : undefined} inert={presence.closing}>
      {props.recent?.length && !(focused && text !== props.value) ? <><li className="rb-combo-heading" aria-hidden="true">Recently Used</li>{props.recent.map(o => <li key={`r-${o}`} role="option" aria-selected={false} style={props.fontPreview ? { fontFamily: `"${o}"` } : undefined} onMouseDown={e => { e.preventDefault(); commit(o) }}>{o}</li>)}<li className="rb-combo-heading" aria-hidden="true">All Fonts</li></> : null}
      {filtered.map((o, i) => <li key={o} role="option" aria-selected={o === props.value} className={`${o === props.value ? 'active' : ''} ${i === hi ? 'hi' : ''}`} style={props.fontPreview ? { fontFamily: `"${o}"` } : undefined} onMouseEnter={() => setHi(i)} onMouseDown={e => { e.preventDefault(); commit(o) }}>{o}</li>)}
      {!filtered.length && <li className="rb-combo-heading">No matches — press Enter to use "{text}"</li>}
    </ul>, document.body)}
  </div>
}

/** Numeric spinner with units (Layout > Indent / Spacing). Value in points; display via `format`. */
export function RSpin(props: { label: string; icon?: Icon; value: number; step: number; min?: number; max?: number; format: (pt: number) => string; parse: (s: string) => number | null; onCommit: (pt: number) => void; width?: number; disabled?: boolean }): JSX.Element {
  const [text, setText] = useState(props.format(props.value))
  const [focused, setFocused] = useState(false)
  useEffect(() => { if (!focused) setText(props.format(props.value)) }, [props.value, focused])
  const clamp = (v: number) => Math.max(props.min ?? -Infinity, Math.min(props.max ?? Infinity, v))
  const commit = (v: number | null) => { if (v === null) { setText(props.format(props.value)); return } props.onCommit(clamp(v)) }
  const I = props.icon
  return <div className="rb-spin" title={props.label}>
    {I && <I size={14} strokeWidth={1.6} />}<span className="rb-spin-label">{props.label}</span>
    <div className={`rb-spin-box ${props.disabled ? 'disabled' : ''}`} style={{ width: props.width ?? 72 }}>
      <input aria-label={props.label} value={text} disabled={props.disabled} onFocus={e => { setFocused(true); e.currentTarget.select() }} onBlur={() => { setFocused(false); commit(props.parse(text)) }}
        onChange={e => setText(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter') { e.preventDefault(); commit(props.parse(text)); focusEditor() }
          else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); const v = clamp((props.parse(text) ?? props.value) + (e.key === 'ArrowUp' ? props.step : -props.step)); setText(props.format(v)); props.onCommit(v) }
          else if (e.key === 'Escape') { e.preventDefault(); setText(props.format(props.value)); focusEditor() }
        }} />
      <div className="rb-spin-arrows">
        <button type="button" tabIndex={-1} aria-label={`Increase ${props.label}`} disabled={props.disabled} onMouseDown={keepFocus} onClick={() => props.onCommit(clamp(props.value + props.step))}><ChevronDown size={9} style={{ transform: 'rotate(180deg)' }} /></button>
        <button type="button" tabIndex={-1} aria-label={`Decrease ${props.label}`} disabled={props.disabled} onMouseDown={keepFocus} onClick={() => props.onCommit(clamp(props.value - props.step))}><ChevronDown size={9} /></button>
      </div>
    </div>
  </div>
}

// ---------------------------------------------------------------------------
// colours
// ---------------------------------------------------------------------------
export const THEME_COLORS = ['#FFFFFF', '#000000', '#E8E8E8', '#0E2841', '#156082', '#E97132', '#196B24', '#0F9ED5', '#A02B93', '#4EA72E']
export const STANDARD_COLORS = ['#C00000', '#FF0000', '#FFC000', '#FFFF00', '#92D050', '#00B050', '#00B0F0', '#0070C0', '#002060', '#7030A0']
/** Word's fixed highlighter palette. */
export const HIGHLIGHT_COLORS = ['#FFFF00', '#00FF00', '#00FFFF', '#FF00FF', '#0000FF', '#FF0000', '#000080', '#008080', '#008000', '#800080', '#800000', '#808000', '#808080', '#C0C0C0', '#000000']

export function tint(hex: string, t: number): string {
  const n = parseInt(hex.slice(1), 16)
  const ch = (v: number) => Math.round(t >= 0 ? v + (255 - v) * t : v * (1 + t))
  const r = ch((n >> 16) & 255), g = ch((n >> 8) & 255), b = ch(n & 255)
  return '#' + [r, g, b].map(x => x.toString(16).padStart(2, '0')).join('').toUpperCase()
}
const TINTS = [0, 0.8, 0.6, 0.4, -0.25, -0.5]

export function ColorPalette(props: { onPick: (c: string | undefined) => void; noneLabel: string; current?: string | null; palette?: 'theme' | 'highlight' }): JSX.Element {
  const picker = useRef<HTMLInputElement>(null)
  const swatch = (c: string, key: string) => <button type="button" key={key} className={`cp-swatch ${props.current?.toUpperCase() === c ? 'active' : ''}`} style={{ background: c }} title={c} aria-label={c} onMouseDown={keepFocus} onClick={() => props.onPick(c)} />
  return <div className="color-palette" role="dialog" aria-label="Colors">
    <button type="button" className="cp-none" onMouseDown={keepFocus} onClick={() => props.onPick(undefined)}>{props.noneLabel}</button>
    {props.palette === 'highlight'
      ? <div className="cp-grid cp-grid-5">{HIGHLIGHT_COLORS.map(c => swatch(c, c))}</div>
      : <>
        <div className="cp-title">Theme Colors</div>
        <div className="cp-grid">{TINTS.map((t, row) => THEME_COLORS.map(c => swatch(row === 0 ? c : tint(c, t), `${row}-${c}`)))}</div>
        <div className="cp-title">Standard Colors</div>
        <div className="cp-grid">{STANDARD_COLORS.map(c => swatch(c, c))}</div>
        <button type="button" className="cp-more" onMouseDown={keepFocus} onClick={() => picker.current?.click()}>More Colors…</button>
        <input ref={picker} type="color" className="cp-native" onChange={e => props.onPick(e.target.value.toUpperCase())} />
      </>}
  </div>
}

/** Split colour button: click applies the last colour; arrow shows the palette. */
export function RColor(props: { icon: Icon; label: string; command: string; initial: string | undefined; noneLabel: string; palette?: 'theme' | 'highlight'; disabled?: boolean }): JSX.Element {
  const [color, setColor] = useState<string | undefined>(props.initial)
  const pick = (c: string | undefined) => { setColor(c); closePopup(); run(props.command, c); focusEditor() }
  const enabled = useCommandEnabled(props.command, color)
  return <RSplit icon={props.icon} label={props.label} indicator={color ?? null} disabled={props.disabled ?? !enabled} runs={{ command: props.command, arg: color }}
    onClick={() => run(props.command, color)} popup={() => <ColorPalette noneLabel={props.noneLabel} palette={props.palette} onPick={pick} />} />
}

/** Text glyph used as a ribbon icon (e.g. "A", "Aa", x²). */
export function textIcon(text: ReactNode, className = ''): Icon {
  const C = (p: { size?: number }) => <span className={`rb-text-icon ${className}`} style={{ fontSize: (p.size ?? 16) * 0.82 }}>{text}</span>
  return C
}
