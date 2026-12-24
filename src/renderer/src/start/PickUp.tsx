/** "Welcome back! Pick up where you left off": offered once when a file opens, gone after use, an edit or a while. */
import { useEffect, type JSX } from 'react'
import { Bookmark, X } from 'lucide-react'
import { selectRange } from '@renderer/commands/actions/common'
import { usePickUp } from '@renderer/state/lastPlace'
import { friendlyDate } from './dates'
import './start.css'

export function PickUpNote(): JSX.Element | null {
  const offer = usePickUp(s => s.offer)
  const close = (): void => usePickUp.setState({ offer: null })
  useEffect(() => { if (!offer) return; const t = setTimeout(close, 20000); return () => clearTimeout(t) }, [offer])
  if (!offer) return null
  return <div className="pick-up" role="status">
    <button type="button" className="pick-up-go" onClick={() => { close(); selectRange(offer.pos) }}><Bookmark size={16} />
      <span><strong>Pick up where you left off</strong><small>{offer.label}</small><small>{friendlyDate(offer.at)}</small></span></button>
    <button type="button" className="icon-btn" aria-label="Dismiss" onClick={close}><X size={13} /></button>
  </div>
}
