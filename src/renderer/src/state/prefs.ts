/** View preferences of this computer: dark page, reading options, start screen, pinned files. Display only. */
import { create } from 'zustand'

export type ReadWidth = 'narrow' | 'normal' | 'wide'
export type ReadColor = 'white' | 'sepia' | 'dark'
export type ReadSpacing = 'normal' | 'wide' | 'veryWide'
export interface Prefs {
  /** Dark page while the app is in dark mode. */
  darkPage: boolean
  readWidth: ReadWidth
  readColor: ReadColor
  readSpacing: ReadSpacing
  startScreen: boolean
  pinned: string[]
}
const KEY = 'quill.prefs'
export const DEFAULT_PREFS: Prefs = { darkPage: false, readWidth: 'normal', readColor: 'white', readSpacing: 'normal', startScreen: true, pinned: [] }

export function loadPrefs(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): Prefs {
  try {
    const v = JSON.parse(storage?.getItem(KEY) ?? '{}') as Partial<Prefs>
    const oneOf = <T,>(x: unknown, all: readonly T[], fallback: T): T => all.includes(x as T) ? x as T : fallback
    return {
      darkPage: v.darkPage === true, startScreen: v.startScreen !== false,
      readWidth: oneOf(v.readWidth, ['narrow', 'normal', 'wide'] as const, 'normal'), readColor: oneOf(v.readColor, ['white', 'sepia', 'dark'] as const, 'white'), readSpacing: oneOf(v.readSpacing, ['normal', 'wide', 'veryWide'] as const, 'normal'),
      pinned: Array.isArray(v.pinned) ? v.pinned.filter(p => typeof p === 'string').slice(0, 50) : []
    }
  } catch { return DEFAULT_PREFS }
}
export const usePrefs = create<Prefs>(() => loadPrefs())
export function setPrefs(patch: Partial<Prefs>): void {
  usePrefs.setState(patch)
  try { localStorage.setItem(KEY, JSON.stringify(usePrefs.getState())) } catch { /* storage unavailable */ }
}
/** Mirrors the options onto <html> where views/views.css reads them, and follows other windows. */
export function installPrefs(): () => void {
  const apply = (p: Prefs): void => {
    const d = document.documentElement
    d.toggleAttribute('data-dark-page', p.darkPage)
    d.dataset.readWidth = p.readWidth; d.dataset.readColor = p.readColor; d.dataset.readSpacing = p.readSpacing
  }
  apply(usePrefs.getState())
  const off = usePrefs.subscribe(apply)
  const onStorage = (e: StorageEvent): void => { if (e.key === KEY) usePrefs.setState(loadPrefs()) }
  window.addEventListener('storage', onStorage)
  return () => { off(); window.removeEventListener('storage', onStorage) }
}
