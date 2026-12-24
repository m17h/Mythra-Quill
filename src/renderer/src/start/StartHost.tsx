/** Shows the start screen when the main process says this window opened by itself and nothing is loaded yet. */
import { useEffect, useState, type JSX } from 'react'
import { usePrefs } from '@renderer/state/prefs'
import { useDoc } from '@renderer/state/doc'
import { lazyComponent } from '@renderer/util/lazyComponent'

const StartScreen = lazyComponent(() => import('./StartScreen'), m => m.StartScreen, {})

export function StartHost(): JSX.Element | null {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!usePrefs.getState().startScreen) return
    void window.api?.workspace?.startScreen().then(yes => { const s = useDoc.getState(); if (yes && !s.dirty && !s.filePath && s.generation === 0) setOpen(true) })
  }, [])
  return open ? <StartScreen onClose={() => setOpen(false)} /> : null
}
