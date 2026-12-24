/** Command search state: open/closed, and the commands used most recently (this computer, all windows). */
import { create } from 'zustand'
import { onCommand } from '@renderer/commands/registry'
import { itemKey } from './items'

const KEY = 'quill.recentCommands'
const LIMIT = 30
/** Too frequent or too navigational to be useful as "recently used". */
const SKIP = /^(edit\.(undo|redo|cut|copy|paste|delete|selectAll|repeat|find)|nav\.|view\.zoom(In|Out)|app\.|help\.)/

export function loadRecent(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): string[] {
  try { const v: unknown = JSON.parse(storage?.getItem(KEY) ?? '[]'); return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, LIMIT) : [] } catch { return [] }
}
export function rememberCommand(id: string, arg?: unknown): void {
  if (SKIP.test(id) || (arg !== undefined && !['string', 'number'].includes(typeof arg))) return
  const key = itemKey(id, arg)
  if (key.length > 200) return
  const cur = useCommandSearch.getState().recent
  if (cur[0] === key) return
  const recent = [key, ...cur.filter(k => k !== key)].slice(0, LIMIT)
  useCommandSearch.setState({ recent })
  try { localStorage.setItem(KEY, JSON.stringify(recent)) } catch { /* storage unavailable */ }
}

interface CommandSearchState { open: boolean; query: string; recent: string[] }
export const useCommandSearch = create<CommandSearchState>(() => ({ open: false, query: '', recent: loadRecent() }))

export function openCommandSearch(query = ''): void { if (document.querySelector('.modal-backdrop:not(.modeless):not([inert])')) return; useCommandSearch.setState({ open: true, query, recent: loadRecent() }) }
export function closeCommandSearch(): void { useCommandSearch.setState({ open: false }) }

/** Starts recording used commands; returns the uninstaller. */
export function installRecentCommands(): () => void { return onCommand(rememberCommand) }
