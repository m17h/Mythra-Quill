/**
 * Modal dialog shell (draggable title bar, Esc to close, Enter to submit, focus trap) and form helpers.
 */
import { createContext, useContext, useEffect, useRef, useState, type JSX, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { useUi } from '@renderer/state/ui'
import { focusEditorSoon } from '@renderer/commands/focus'
import { formatLength, parseLength, type Unit } from '@renderer/util/units'
import { motionState } from '@renderer/motion/presence'

/**
 * True while the rendered dialog is playing its closing animation (set by <Dialogs/>). The store
 * has already closed it: a closing dialog is inert, so it neither takes focus nor handles keys.
 */
export const DialogClosingContext = createContext(false)
export const useDialogClosing = (): boolean => useContext(DialogClosingContext)

export function closeDialog(): void {
  useUi.getState().closeDialog()
  focusEditorSoon()
}

export function Modal(props: {
  title: string; children: ReactNode; onOk?: () => void | boolean; okLabel?: string; okDisabled?: boolean
  onCancel?: () => void; cancelLabel?: string; width?: number; footer?: ReactNode; modeless?: boolean; className?: string
  /** Nested dialog (e.g. Page Setup > Line Numbers…): closes itself via onClose instead of the global dialog; portalled to <body>. */
  onClose?: () => void
}): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null)
  const closing = useDialogClosing()
  const close = props.onClose ?? closeDialog
  const cancel = () => { props.onCancel?.(); close() }
  const ok = () => {
    if (props.okDisabled) return
    if (!props.onOk) return close()
    if (props.onOk() !== false) close()
  }
  useEffect(() => {
    const el = ref.current
    const first = el?.querySelector<HTMLElement>('[autofocus], [data-autofocus], .modal-body input:not([type=checkbox]):not([type=radio]), .modal-body select, .modal-body textarea, button.primary') ?? el?.querySelector<HTMLElement>('.modal-footer button') // Without focus, Esc would not reach the dialog.
    first?.focus({ preventScroll: true })
    if (first instanceof HTMLInputElement) first.select()
  }, [])
  const tree = <div className={`modal-backdrop ${props.modeless ? 'modeless' : ''} ${props.onClose ? 'nested' : ''}`} data-motion="fade" data-state={motionState(closing)} inert={closing}
    onMouseDown={e => { if (e.target === e.currentTarget && !props.modeless && !closing) cancel() }}>
    <div ref={ref} className={`modal ${props.className ?? ''}`} role="dialog" tabIndex={-1}
      // A button that turns itself off (Assign, Reset) drops the focus, and Esc and Tab with it: keep it in the dialog.
      onClick={() => requestAnimationFrame(() => { if (document.activeElement === document.body && ref.current?.isConnected && !ref.current.closest('[inert]')) ref.current.focus({ preventScroll: true }) })}
      data-motion="dialog" data-state={motionState(closing)} aria-modal={!props.modeless} aria-label={props.title}
      // Drag offset via the independent `translate` property so it composes with the open/close
      // animation (which drives `transform`).
      style={{ width: props.width ?? 420, translate: `${offset.x}px ${offset.y}px` }}
      onKeyDown={e => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel() }
        else if (e.key === 'Enter' && !(e.target instanceof HTMLTextAreaElement) && !(e.target instanceof HTMLButtonElement) && !(e.target instanceof HTMLSelectElement) && !(e.target as HTMLElement).closest('.no-enter')) { e.preventDefault(); ok() }
        else if (e.key === 'Tab') {
          // Focus trap
          const f = [...(ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]') ?? [])]
          if (f.length) {
            const i = f.indexOf(document.activeElement as HTMLElement)
            if (e.shiftKey && i <= 0) { e.preventDefault(); f.at(-1)!.focus({ preventScroll: true }) }
            else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus({ preventScroll: true }) }
          }
        }
        e.stopPropagation()
      }}>
      <div className="modal-title"
        onPointerDown={e => { drag.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y }; (e.target as HTMLElement).setPointerCapture(e.pointerId) }}
        onPointerMove={e => { const d = drag.current; if (d) setOffset({ x: d.ox + e.clientX - d.x, y: d.oy + e.clientY - d.y }) }}
        onPointerUp={() => { drag.current = null }}>
        <span>{props.title}</span>
        <button type="button" className="icon-btn" aria-label="Close" onClick={cancel} onPointerDown={e => e.stopPropagation()}><X size={14} /></button>
      </div>
      <div className="modal-body">{props.children}</div>
      <div className="modal-footer">
        {props.footer}
        {props.onOk !== undefined && <button type="button" className="btn primary" disabled={props.okDisabled} onClick={ok}>{props.okLabel ?? 'OK'}</button>}
        <button type="button" className="btn" onClick={cancel}>{props.cancelLabel ?? (props.onOk ? 'Cancel' : 'Close')}</button>
      </div>
    </div>
  </div>
  return props.onClose ? createPortal(tree, document.body) : tree
}

export function Field(props: { label: string; children: ReactNode; inline?: boolean; className?: string }): JSX.Element {
  return <label className={`field ${props.inline ? 'inline' : ''} ${props.className ?? ''}`}><span className="field-label">{props.label}</span>{props.children}</label>
}

export function Tabs<T extends string>(props: { tabs: [T, string][]; value: T; onChange: (t: T) => void }): JSX.Element {
  return <div className="tabs-row" role="tablist">{props.tabs.map(([id, label]) => <button type="button" key={id} role="tab" aria-selected={props.value === id} className={`tab ${props.value === id ? 'active' : ''}`} onClick={() => props.onChange(id)}>{label}</button>)}</div>
}

/**
 * Length text input: shows `value` (points) in `unit`, accepts any unit ("2 cm", "12 pt", '1"').
 * `onChange(pt | null)` fires as the user types; invalid input shows an error state.
 */
export function LengthInput(props: { value: number | null; unit: Unit; onChange: (pt: number | null) => void; min?: number; max?: number; ariaLabel?: string; allowEmpty?: boolean; placeholder?: string; width?: number; digits?: number }): JSX.Element {
  const [text, setText] = useState(props.value === null ? '' : formatLength(props.value, props.unit, props.digits ?? 2))
  const [focused, setFocused] = useState(false)
  useEffect(() => { if (!focused) setText(props.value === null ? '' : formatLength(props.value, props.unit, props.digits ?? 2)) }, [props.value, props.unit, focused])
  const parsed = text.trim() === '' && props.allowEmpty ? null : parseLength(text, props.unit)
  const invalid = (text.trim() !== '' || !props.allowEmpty) && (parsed === null || (props.min !== undefined && parsed < props.min - 1e-6) || (props.max !== undefined && parsed > props.max + 1e-6))
  return <input className={`length-input ${invalid ? 'invalid' : ''}`} aria-label={props.ariaLabel} aria-invalid={invalid} value={text} placeholder={props.placeholder} style={props.width ? { width: props.width } : undefined}
    onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
    onChange={e => {
      setText(e.target.value)
      const v = e.target.value.trim() === '' && props.allowEmpty ? null : parseLength(e.target.value, props.unit)
      if (v === null && !(e.target.value.trim() === '' && props.allowEmpty)) return
      if (v !== null && ((props.min !== undefined && v < props.min - 1e-6) || (props.max !== undefined && v > props.max + 1e-6))) return
      props.onChange(v)
    }}
    onKeyDown={e => {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
      e.preventDefault()
      const step = props.unit === 'in' ? 7.2 : props.unit === 'cm' ? 72 / 25.4 : 1
      const base = parsed ?? props.value ?? 0
      const next = Math.max(props.min ?? -Infinity, Math.min(props.max ?? Infinity, base + (e.key === 'ArrowUp' ? step : -step)))
      setText(formatLength(next, props.unit, props.digits ?? 2)); props.onChange(next)
    }} />
}

export function ColorInput(props: { value: string | null; onChange: (c: string | null) => void; allowNone?: boolean; noneLabel?: string; ariaLabel?: string }): JSX.Element {
  return <span className="color-input">
    <input type="color" aria-label={props.ariaLabel} value={props.value && /^#[0-9a-f]{6}$/i.test(props.value) ? props.value : '#000000'} onChange={e => props.onChange(e.target.value)} />
    {props.allowNone && <label className="check"><input type="checkbox" checked={props.value === null} onChange={e => props.onChange(e.target.checked ? null : '#000000')} />{props.noneLabel ?? 'Automatic'}</label>}
  </span>
}
