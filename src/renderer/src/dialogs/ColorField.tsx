/** Colour button for dialogs: opens the theme palette, like the ribbon's colour buttons. */
import { useRef, useState, type JSX } from 'react'
import { ChevronDown } from 'lucide-react'
import { ColorPalette } from '@renderer/toolbar/controls'
import { FloatingLayer } from '@renderer/toolbar/FloatingLayer'

export function ColorField(props: { value: string | null; onChange: (c: string | null) => void; label: string; noneLabel?: string; disabled?: boolean }): JSX.Element {
  const ref = useRef<HTMLButtonElement>(null), [open, setOpen] = useState(false)
  return <>
    <button ref={ref} type="button" className="color-field" aria-label={props.label} title={props.label} aria-haspopup="dialog" aria-expanded={open} disabled={props.disabled} onClick={() => setOpen(o => !o)}><i className={props.value ? '' : 'none'} style={props.value ? { background: props.value } : undefined} /><ChevronDown size={11} /></button>
    {open && <FloatingLayer anchor={ref} onClose={() => setOpen(false)}><ColorPalette current={props.value} noneLabel={props.noneLabel ?? ''} hideNone={!props.noneLabel} onPick={c => { setOpen(false); props.onChange(c?.toLowerCase() ?? null) }} /></FloatingLayer>}
  </>
}
