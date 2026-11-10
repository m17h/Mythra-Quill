/**
 * User preferences persisted in localStorage (author name/initials for comments and tracked changes,
 * theme, Quick Access Toolbar). OWNED BY: chrome agent.
 */
import { create } from 'zustand'

export type Theme = 'light' | 'dark' | 'system'
export interface UserSettings {
  userName: string
  initials: string
  theme: Theme
  /** Command ids shown in the Quick Access Toolbar. */
  qat: string[]
  /** Measurement unit for dialogs. */
  unit: 'in' | 'cm' | 'mm' | 'pt'
  recentSymbols: string[]
}

const KEY = 'quill.settings'
export const DEFAULT_QAT = ['file.save', 'edit.undo', 'edit.redo']

export function initialsOf(name: string): string {
  return name.trim().split(/\s+/).filter(Boolean).map(w => w[0]!.toUpperCase()).slice(0, 3).join('')
}

export function loadSettings(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): UserSettings {
  const defaults: UserSettings = { userName: '', initials: '', theme: 'light', qat: DEFAULT_QAT, unit: 'in', recentSymbols: [] }
  try {
    const raw = storage?.getItem(KEY)
    if (!raw) return defaults
    const parsed = JSON.parse(raw) as Partial<UserSettings>
    return {
      ...defaults, ...parsed,
      qat: Array.isArray(parsed.qat) ? parsed.qat.filter(x => typeof x === 'string') : defaults.qat,
      recentSymbols: Array.isArray(parsed.recentSymbols) ? parsed.recentSymbols.slice(0, 20) : []
    }
  } catch { return defaults }
}

export interface SettingsStore extends UserSettings { update(patch: Partial<UserSettings>): void }
export const useSettings = create<SettingsStore>(set => ({
  ...loadSettings(),
  update(patch) {
    set(patch)
    const { update: _u, ...rest } = { ...useSettings.getState(), ...patch }
    try { localStorage.setItem(KEY, JSON.stringify(rest)) } catch { /* storage full/unavailable */ }
  }
}))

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
