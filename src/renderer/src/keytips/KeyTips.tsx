/** Draws the letters over the ribbon. They are hints for the eyes: screen readers use the controls themselves. */
import type { JSX } from 'react'
import { createPortal } from 'react-dom'
import { useKeyTips, type Tip } from './store'
import './keytips.css'

function place(t: Tip): { left: number; top: number } {
  const el = t.el.matches('input[type="checkbox"]') ? t.el.closest('label') ?? t.el : t.el
  const r = el.getBoundingClientRect()
  const small = r.height < 34 && r.width > 60 && !t.el.matches('.ribbon-tab, .ribbon-file')
  return { left: Math.max(12, Math.min(window.innerWidth - 12, small ? r.left + 12 : r.left + r.width / 2)), top: Math.max(10, Math.min(window.innerHeight - 10, small ? r.top + r.height / 2 + 5 : r.bottom - 5)) }
}

export function KeyTips(): JSX.Element | null {
  const { level, typed, tips } = useKeyTips()
  if (!level) return null
  return createPortal(<div className="keytips" aria-hidden="true">
    {tips.filter(t => t.code.startsWith(typed)).map(t => <span key={t.code} className={`keytip ${t.disabled ? 'disabled' : ''}`} style={place(t)}>{typed && <i>{typed}</i>}{t.code.slice(typed.length)}</span>)}
  </div>, document.body)
}
