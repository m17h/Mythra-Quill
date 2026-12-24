/**
 * User preferences persisted in localStorage (author name/initials for comments and tracked changes,
 * theme, Quick Access Toolbar). OWNED BY: chrome agent.
 */
import { create } from 'zustand'
import { DEFAULT_WRITING, readWriting, type WritingSettings } from './proofSettings'

export type Theme = 'light' | 'dark' | 'system'
export interface UserSettings extends WritingSettings {
  userName: string
  initials: string
  theme: Theme
  /** Command ids shown in the Quick Access Toolbar. */
  qat: string[]
  /** Measurement unit for dialogs. */
  unit: 'in' | 'cm' | 'mm' | 'pt'
  recentSymbols: string[]
  /** Turn off opening/closing animations (File › Options › Reduce animations). */
  reduceMotion: boolean
  /** Show the mini toolbar when text is selected with the mouse. */
  miniToolbar: boolean
  /** Show the "draft with Claude" hint on an empty line. */
  claudeHint: boolean
}

const KEY = 'quill.settings'
export const DEFAULT_QAT = ['file.save', 'edit.undo', 'edit.redo']

export function initialsOf(name: string): string {
  return name.trim().split(/\s+/).filter(Boolean).map(w => w[0]!.toUpperCase()).slice(0, 3).join('')
}

export function loadSettings(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): UserSettings {
  const defaults: UserSettings = { userName: '', initials: '', theme: 'light', qat: DEFAULT_QAT, unit: 'in', recentSymbols: [], reduceMotion: false, ...DEFAULT_WRITING,
    miniToolbar: true, claudeHint: true }
  try {
    const raw = storage?.getItem(KEY)
    if (!raw) return defaults
    const parsed = JSON.parse(raw) as Partial<UserSettings>
    return {
      ...defaults, ...parsed,
      qat: Array.isArray(parsed.qat) ? parsed.qat.filter(x => typeof x === 'string') : defaults.qat,
      recentSymbols: Array.isArray(parsed.recentSymbols) ? parsed.recentSymbols.slice(0, 20) : [],
      reduceMotion: typeof parsed.reduceMotion === 'boolean' ? parsed.reduceMotion : defaults.reduceMotion,
      ...readWriting(parsed),
      miniToolbar: parsed.miniToolbar !== false,
      claudeHint: parsed.claudeHint !== false
    }
  } catch { return defaults }
}

/** Mirror Reduce animations onto <html data-reduce-motion> (read by styles/motion.css and motion/presence.ts). */
export function applyReduceMotion(on: boolean): void {
  if (typeof document !== 'undefined') document.documentElement.toggleAttribute('data-reduce-motion', on)
}

export interface SettingsStore extends UserSettings { update(patch: Partial<UserSettings>): void }
export const useSettings = create<SettingsStore>(set => {
  const initial = loadSettings()
  applyReduceMotion(initial.reduceMotion)
  return {
    ...initial,
    update(patch) {
      set(patch)
      const { update: _u, ...rest } = { ...useSettings.getState(), ...patch }
      try { localStorage.setItem(KEY, JSON.stringify(rest)) } catch { /* storage full/unavailable */ }
      applyReduceMotion(rest.reduceMotion)
    }
  }
})

/** Author used for comments and tracked changes. */
export function authorName(): string {
  return useSettings.getState().userName.trim() || 'Author'
}
export function authorInitials(): string {
  const s = useSettings.getState()
  return s.initials.trim() || initialsOf(authorName())
}

/** Apply the theme to <html data-theme>. */
export function applyTheme(theme: Theme = useSettings.getState().theme): void {
  if (typeof document === 'undefined') return
  const dark = theme === 'dark' || (theme === 'system' && globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
}
