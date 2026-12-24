/**
 * Keyboard shortcuts in effect: the defaults (native-menu accelerators, SHORTCUTS) plus the user's changes,
 * which are saved on this computer and followed by the native menu, tooltips and every open window.
 *
 * Keys are written "Mod+Shift+K": modifiers Mod (Cmd on macOS, Ctrl elsewhere), Ctrl (macOS Control), Alt,
 * Shift, then one key name (see KEY_NAMES).
 */
import { create } from 'zustand'
import { isMac } from '@renderer/state/ui'
import { SHORTCUTS, type KeyLike, type Shortcut } from './keyboard'
import { getCommand } from './registry'

/** Punctuation and numpad keys by position (KeyboardEvent.code), so they work on any layout's base key. */
const CODES: Record<string, string> = {
  '=': 'Equal', '-': 'Minus', '[': 'BracketLeft', ']': 'BracketRight', ',': 'Comma', '.': 'Period', '/': 'Slash', '\\': 'Backslash', ';': 'Semicolon', "'": 'Quote', '`': 'Backquote',
  Space: 'Space', 'Num+': 'NumpadAdd', 'Num-': 'NumpadSubtract', 'Num*': 'NumpadMultiply', 'Num/': 'NumpadDivide'
}
const NAMED: Record<string, string> = { Up: 'ArrowUp', Down: 'ArrowDown', Left: 'ArrowLeft', Right: 'ArrowRight', Esc: 'Escape' }
const invert = (m: Record<string, string>): Record<string, string> => Object.fromEntries(Object.entries(m).map(([a, b]) => [b, a]))
const CODE_NAMES = invert(CODES), KEY_NAMES = invert(NAMED)

export interface KeyCombo { key: string; mod?: boolean; ctrl?: boolean; alt?: boolean; shift?: boolean }

const writeKeys = (c: { mod?: boolean; ctrl?: boolean; alt?: boolean; shift?: boolean }, name: string): string =>
  [c.mod && 'Mod', c.ctrl && 'Ctrl', c.alt && 'Alt', c.shift && 'Shift', name].filter(Boolean).join('+')

/** "Mod+Shift+K" for a SHORTCUTS entry. */
export function keysOf(s: KeyCombo): string {
  let name = s.key
  if (name.startsWith('code:')) { const code = name.slice(5); name = CODE_NAMES[code] ?? code.replace(/^(Digit|Key)/, '') }
  else if (name.length === 1) name = name.toUpperCase()
  return writeKeys(s, KEY_NAMES[name] ?? name)
}

export function parseKeys(keys: string): KeyCombo {
  const out: KeyCombo = { key: '' }
  // "Mod+Num+" and "Mod++" end in the key "+": split off the modifiers from the left only.
  let rest = keys
  for (let m; (m = /^(Mod|Ctrl|Alt|Shift)\+(?=.)/.exec(rest)); rest = rest.slice(m[0].length)) out[m[1].toLowerCase() as 'mod'] = true
  out.key = CODES[rest] ? `code:${CODES[rest]}` : /^\d$/.test(rest) ? `code:Digit${rest}` : rest.length === 1 ? rest.toLowerCase() : NAMED[rest] ?? rest
  return out
}

const CANONICAL_ORDER = (keys: string): string => { const c = parseKeys(keys); return keysOf(c) }

/** The combination being pressed, or null for a lone modifier or a plain typing key. */
export function keysFromEvent(e: KeyLike, mac: boolean): string | null {
  if (['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'Dead', 'Process', 'Unidentified'].includes(e.key) && !/^(Digit|Key)/.test(e.code)) return null
  const c = { mod: mac ? e.metaKey : e.ctrlKey, ctrl: mac && e.ctrlKey, alt: e.altKey, shift: e.shiftKey }
  const name = CODE_NAMES[e.code] ?? (/^(Digit|Key)/.test(e.code) ? e.code.replace(/^(Digit|Key)/, '') : KEY_NAMES[e.key] ?? e.key)
  if (e.code.startsWith('Key') && /^[a-z]$/i.test(e.key)) return writeKeys(c, e.key.toUpperCase())
  return writeKeys(c, name)
}

/** Can this combination be a shortcut? Plain typing keys and the ones the editor needs cannot. */
export function keysProblem(keys: string): string | null {
  const c = parseKeys(keys)
  const fn = /^F\d+$/.test(c.key)
  if (!c.mod && !c.ctrl && !c.alt && !fn) return 'Use Ctrl, Alt or a function key.'.replace('Ctrl', isMac() ? '⌘, ⌃' : 'Ctrl').replace('Alt', isMac() ? '⌥' : 'Alt')
  if (c.alt && !c.mod && !c.ctrl && !fn && c.key.replace('code:Digit', '').length === 1 && isMac()) return 'That combination types a character.'
  if (FIXED_KEYS.has(CANONICAL_ORDER(keys))) return 'That combination is always used for basic editing.'
  if (!isMac() && c.alt && !c.mod && (c.key === 'F4' || c.key === 'code:Space' || c.key === 'Tab')) return 'Windows uses that combination.'
  return null
}
/** Editing keys every app has; they stay the same so the clipboard and undo always work. */
export const FIXED_COMMANDS = new Set(['edit.undo', 'edit.redo', 'edit.cut', 'edit.copy', 'edit.paste', 'edit.selectAll'])
const FIXED_KEYS = new Set(['Mod+Z', 'Mod+Shift+Z', 'Mod+X', 'Mod+C', 'Mod+V', 'Mod+A'])

/** Electron accelerator ("CmdOrCtrl+Return") to our notation. */
export function fromAccelerator(a: string, mac: boolean): string {
  const parts = a.replace(/\+\+$/, '+Plus').split('+'), key = parts.pop()!, c = { mod: false, ctrl: false, alt: false, shift: false }
  for (const p of parts) {
    if (/^(CmdOrCtrl|CommandOrControl)$/i.test(p) || /^(Cmd|Command)$/i.test(p)) c.mod = true
    else if (/^(Ctrl|Control)$/i.test(p)) { if (mac) c.ctrl = true; else c.mod = true }
    else if (/^(Alt|Option)$/i.test(p)) c.alt = true
    else if (/^Shift$/i.test(p)) c.shift = true
  }
  const name = ({ Return: 'Enter', numadd: 'Num+', numsub: 'Num-', Escape: 'Esc' } as Record<string, string>)[key] ?? key
  if (name === 'Plus') return writeKeys({ ...c, shift: true }, '=')
  return writeKeys(c, name.length === 1 ? name.toUpperCase() : name)
}

export type Overrides = Record<string, string[]>
const STORE = 'quill.shortcuts'
export function loadOverrides(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): Overrides {
  try {
    const v: unknown = JSON.parse(storage?.getItem(STORE) ?? '{}')
    if (!v || typeof v !== 'object') return {}
    return Object.fromEntries(Object.entries(v).filter((e): e is [string, string[]] => Array.isArray(e[1]) && e[1].every(k => typeof k === 'string')))
  } catch { return {} }
}

interface ShortcutStore { overrides: Overrides; /** Default accelerators of the native menu (main process), in our notation. */ menu: Record<string, string> }
export const useShortcuts = create<ShortcutStore>(() => ({ overrides: loadOverrides(), menu: {} }))

/** "command" or "command#arg": what a shortcut runs. */
export const bindingId = (command: string, arg?: unknown): string => arg === undefined ? command : `${command}#${JSON.stringify(arg)}`
export function parseBinding(id: string): { command: string; arg?: unknown } {
  const at = id.indexOf('#')
  if (at < 0) return { command: id }
  try { return { command: id.slice(0, at), arg: JSON.parse(id.slice(at + 1)) } } catch { return { command: id.slice(0, at) } }
}
const onPlatform = (s: Shortcut, mac: boolean): boolean => !s.platform || (s.platform === 'mac') === mac

/** Default keys by binding id for this platform (menu accelerator first, then the extra ones). */
export function defaultKeys(mac = isMac(), menu = useShortcuts.getState().menu): Map<string, string[]> {
  const out = new Map<string, string[]>()
  const add = (id: string, keys: string) => { const cur = out.get(id); if (!cur) out.set(id, [keys]); else if (!cur.includes(keys)) cur.push(keys) }
  for (const [id, keys] of Object.entries(menu)) add(id, keys)
  for (const s of SHORTCUTS) if (onPlatform(s, mac)) add(bindingId(s.command, s.arg), keysOf(s))
  return out
}
/** Keys in effect for a binding. */
export function keysFor(id: string): string[] {
  return useShortcuts.getState().overrides[id] ?? defaultKeys().get(id) ?? []
}
/** The user took these default keys away and gave them to nothing. */
export function keysFreed(keys: string): boolean {
  const { overrides, menu } = useShortcuts.getState()
  return Object.entries(menu).some(([id, k]) => k === keys && overrides[id] !== undefined && !overrides[id].includes(keys))
}
let shownKeys: { store: ShortcutStore; map: Map<string, string[]> } | null = null
/** The shortcut to show beside a command (menus, tooltips, command search). */
export function shortcutFor(command: string, arg?: unknown): string | undefined {
  const store = useShortcuts.getState()
  if (shownKeys?.store !== store) shownKeys = { store, map: defaultKeys(isMac(), store.menu) }
  const id = bindingId(command, arg)
  if (store.overrides[id]) return store.overrides[id][0]
  return shownKeys.map.get(id)?.[0] ?? (arg === undefined ? getCommand(command)?.shortcut : undefined)
}

/** Which other binding uses these keys now. */
export function conflictOf(keys: string, except: string): string | null {
  const { overrides } = useShortcuts.getState(), wanted = CANONICAL_ORDER(keys)
  const defaults = defaultKeys()
  for (const id of new Set([...Object.keys(overrides), ...defaults.keys()])) {
    if (id === except) continue
    if ((overrides[id] ?? defaults.get(id) ?? []).some(k => CANONICAL_ORDER(k) === wanted)) return id
  }
  return null
}

function save(overrides: Overrides): void {
  useShortcuts.setState({ overrides })
  try { localStorage.setItem(STORE, JSON.stringify(overrides)) } catch { /* storage unavailable */ }
  window.api?.workspace?.setShortcuts(overrides)
}
const same = (a: string[], b: string[]): boolean => a.length === b.length && a.every((k, i) => k === b[i])
/** Set the keys of a binding; keys taken from another command are removed there. */
export function assignKeys(id: string, keys: string[]): void {
  const next = { ...useShortcuts.getState().overrides }, defaults = defaultKeys()
  for (const k of keys) {
    const other = conflictOf(k, id)
    if (other) next[other] = (next[other] ?? defaults.get(other) ?? []).filter(x => CANONICAL_ORDER(x) !== CANONICAL_ORDER(k))
  }
  if (same(keys, defaults.get(id) ?? [])) delete next[id]; else next[id] = keys
  save(next)
}
/** Back to the default keys; other commands give up those keys if they had taken them. */
export function resetKeys(id: string): void { assignKeys(id, defaultKeys().get(id) ?? []) }
export function resetAllKeys(): void { save({}) }

let active: { overrides: Overrides; mac: boolean; list: Shortcut[] } | null = null
/** Shortcuts the window listens for: the user's own first, then defaults that were not changed. */
export function currentShortcuts(mac: boolean): Shortcut[] {
  const { overrides } = useShortcuts.getState()
  if (active?.overrides === overrides && active.mac === mac) return active.list
  const list: Shortcut[] = []
  for (const [id, keys] of Object.entries(overrides)) {
    const { command, arg } = parseBinding(id)
    const base = SHORTCUTS.find(s => s.command === command && s.global)
    for (const k of keys) list.push({ ...parseKeys(k), command, arg, early: true, global: base?.global })
  }
  for (const s of SHORTCUTS) if (onPlatform(s, mac) && !overrides[bindingId(s.command, s.arg)]) list.push(s)
  active = { overrides, mac, list }
  return list
}

/** Load the native menu's defaults and follow changes made in other windows. */
export function installShortcuts(): () => void {
  void window.api?.workspace?.menuShortcuts().then(m => useShortcuts.setState({ menu: Object.fromEntries(Object.entries(m).map(([id, a]) => [id, fromAccelerator(a, isMac())])) }))
  const onStorage = (e: StorageEvent) => { if (e.key === STORE) useShortcuts.setState({ overrides: loadOverrides() }) }
  window.addEventListener('storage', onStorage)
  return () => window.removeEventListener('storage', onStorage)
}
