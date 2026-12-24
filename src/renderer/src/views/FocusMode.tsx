/** Focus Mode's only control: a way out that appears when the pointer reaches the top of the screen. */
import type { JSX } from 'react'
import { Minimize2 } from 'lucide-react'
import { setFocusMode, useViews } from './state'

export function FocusModeExit(): JSX.Element | null {
  if (!useViews(s => s.focus)) return null
  return <div className="focus-exit"><button type="button" onClick={() => setFocusMode(false)}><Minimize2 size={14} />Leave Focus Mode<kbd>Esc</kbd></button></div>
}
