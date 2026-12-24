/** Word's mini toolbar: basic formatting and Claude, above text just selected with the mouse. */
import { useEffect, useLayoutEffect, useRef, useState, type JSX } from 'react'
import { AArrowDown, AArrowUp, Baseline, Bold, Highlighter, Italic, List, ListOrdered, MessageSquarePlus, Underline } from 'lucide-react'
import { readPassage } from '@core/commands'
import { TextSelection } from 'prosemirror-state'
import { RButton, RColor } from '@renderer/toolbar/controls'
import { useDoc } from '@renderer/state/doc'
import { useSettings } from '@renderer/state/settings'
import { shortcutLabel, useUi } from '@renderer/state/ui'
import { ClaudeLogo } from '../ClaudeLogo'
import { prewarmQuick } from './client'
import { canWrite, openQuick, useQuick, WRITE_SHORTCUT } from './session'
import './quick.css'

const OWN = '.q-mini-toolbar, .popup, .menu, .floating-layer, .rb-combo-list'
export function MiniToolbar(): JSX.Element | null {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null)
  const on = useSettings(s => s.miniToolbar), card = useQuick(s => s.card !== null)
  const blocked = useUi(s => Boolean(s.dialog || s.backstage || s.painter)), ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!on) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const hide = (): void => { if (timer) clearTimeout(timer); timer = undefined; setAt(null) }
    const down = (e: MouseEvent): void => { if (!(e.target as Element).closest?.(OWN)) hide() }
    const up = (e: MouseEvent): void => {
      const view = useDoc.getState().view
      if (e.button !== 0 || !view || !view.dom.contains(e.target as Node) || (e.target as Element).closest('.q-hf-overlay')) return
      timer = setTimeout(() => {
        const { state } = useDoc.getState(), sel = state.selection, ui = useUi.getState()
        if (!(sel instanceof TextSelection) || sel.empty || !canWrite() || ui.menu || ui.popup || !readPassage(state.doc, sel.from, Math.min(sel.to, sel.from + 5000)).text.trim()) return
        let top = e.clientY
        try { const c = view.coordsAtPos(sel.from, 1); top = c.top > e.clientY - 120 ? c.top : e.clientY - 12 } catch { /* the pointer is good enough */ }
        setAt({ x: e.clientX, y: top })
      }, 180)
    }
    const key = (e: KeyboardEvent): void => { if (!['Shift', 'Control', 'Meta', 'Alt'].includes(e.key)) hide() }
    const scroll = (e: Event): void => { if (!(e.target as Element).closest?.(OWN)) hide() }
    const off = useDoc.subscribe((s, prev) => { if (s.generation !== prev.generation || s.state.selection.empty) hide() })
    addEventListener('mousedown', down, true); addEventListener('mouseup', up); addEventListener('keydown', key, true); addEventListener('scroll', scroll, true); addEventListener('resize', hide)
    return () => { hide(); off(); removeEventListener('mousedown', down, true); removeEventListener('mouseup', up); removeEventListener('keydown', key, true); removeEventListener('scroll', scroll, true); removeEventListener('resize', hide) }
  }, [on])
  useLayoutEffect(() => {
    const el = ref.current; if (!el || !at) return
    const w = el.offsetWidth, h = el.offsetHeight, above = at.y - h - 8
    el.style.left = `${Math.max(6, Math.min(at.x - 24, innerWidth - w - 6))}px`; el.style.top = `${above > 60 ? above : at.y + 34}px`
  }, [at, card, blocked])
  if (!at || card || blocked) return null
  return <div ref={ref} className="q-mini-toolbar" role="toolbar" aria-label="Formatting for the selection" onMouseDown={e => e.preventDefault()}>
    <button type="button" className="q-mini-claude" title={`Write with Claude (${shortcutLabel(WRITE_SHORTCUT)})`} onMouseEnter={prewarmQuick} onClick={() => { setAt(null); openQuick() }}><ClaudeLogo size={15} />Claude</button>
    <span className="q-mini-sep" />
    <RButton icon={Bold} label="Bold" command="format.bold" /><RButton icon={Italic} label="Italic" command="format.italic" /><RButton icon={Underline} label="Underline" command="format.underline" />
    <RColor icon={Highlighter} label="Text Highlight Color" command="format.highlight" initial="#FFFF00" noneLabel="No Color" palette="highlight" />
    <RColor icon={Baseline} label="Font Color" command="format.fontColor" initial="#C00000" noneLabel="Automatic" />
    <RButton icon={AArrowUp} label="Increase Font Size" command="format.growFont" /><RButton icon={AArrowDown} label="Decrease Font Size" command="format.shrinkFont" />
    <span className="q-mini-sep" />
    <RButton icon={List} label="Bullets" command="format.bullets" /><RButton icon={ListOrdered} label="Numbering" command="format.numbering" />
    <RButton icon={MessageSquarePlus} label="New Comment" command="insert.comment" />
  </div>
}
