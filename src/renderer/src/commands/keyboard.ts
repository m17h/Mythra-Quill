/**
 * Word shortcuts that are NOT native-menu accelerators (menu accelerators arrive as app:command).
 * The window keydown handler runs after ProseMirror's keymaps, so editor keys (Enter, Tab, arrows,
 * Mod-z on Windows) never get here twice. "Mod" = Cmd on macOS, Ctrl elsewhere.
 */
import { getCommand, run } from './registry'
import { currentShortcuts, keysFreed } from './shortcuts'
import { WORD_SHORTCUTS } from './wordShortcuts'
import { isTextField } from './focus'

export interface Shortcut {
  /** KeyboardEvent.key (lower-case for letters) or KeyboardEvent.code prefixed with "code:". */
  key: string
  mod?: boolean
  shift?: boolean
  alt?: boolean
  command: string
  arg?: unknown
  /** Platform restriction. */
  platform?: 'mac' | 'win'
  /** Also runs while focus is in a non-editor text field (e.g. Esc, Ctrl+F1). */
  global?: boolean
  /** The Control key on macOS (Ctrl on Windows is `mod`). */
  ctrl?: boolean
  /** Taken before the editor's own keymaps (keys ProseMirror or the browser would handle). */
  early?: boolean
}

export const SHORTCUTS: Shortcut[] = [
  { key: 'code:Digit1', mod: true, alt: true, command: 'format.heading1' },
  { key: 'code:Digit2', mod: true, alt: true, command: 'format.heading2' },
  { key: 'code:Digit3', mod: true, alt: true, command: 'format.heading3' },
  { key: 'n', mod: true, shift: true, command: 'format.normal' },
  { key: 'code:Digit1', mod: true, command: 'format.lineSpacing', arg: 1 },
  { key: 'code:Digit2', mod: true, command: 'format.lineSpacing', arg: 2 },
  { key: 'code:Digit5', mod: true, command: 'format.lineSpacing', arg: 1.5 },
  { key: 'code:Digit0', mod: true, shift: true, command: 'format.spaceBefore' },
  { key: 't', mod: true, command: 'format.hangingIndent' },
  { key: 't', mod: true, shift: true, command: 'format.removeHangingIndent' },
  { key: 'c', mod: true, shift: true, command: 'edit.copyFormat' },
  { key: 'v', mod: true, shift: true, command: 'edit.pasteFormat' },
  { key: 'a', mod: true, shift: true, command: 'format.caps' },
  { key: 'k', mod: true, shift: true, command: 'format.smallCaps' },
  { key: 'd', mod: true, shift: true, command: 'format.underline', arg: 'double' },
  { key: 'w', mod: true, shift: true, command: 'format.underline', arg: 'words' },
  { key: 'code:Period', mod: true, shift: true, command: 'format.growFont' },
  { key: 'code:Comma', mod: true, shift: true, command: 'format.shrinkFont' },
  { key: 'f', mod: true, shift: true, command: 'format.font', platform: 'win' },
  { key: 'p', mod: true, shift: true, command: 'format.font', platform: 'win' },
  { key: 'F3', shift: true, command: 'format.changeCase', arg: 'toggle' },
  { key: 'code:Space', mod: true, shift: true, command: 'insert.symbol', arg: ' ' },
  { key: 'code:Minus', mod: true, shift: true, command: 'insert.symbol', arg: '‑' },
  { key: 'c', mod: true, alt: true, command: 'insert.symbol', arg: '©', platform: 'win' },
  { key: 'r', mod: true, alt: true, command: 'insert.symbol', arg: '®', platform: 'win' },
  { key: 't', mod: true, alt: true, command: 'insert.symbol', arg: '™', platform: 'win' },
  { key: 'Enter', mod: true, shift: true, command: 'insert.columnBreak' },
  { key: 'F3', command: 'insert.autoText' },
  { key: 'F3', alt: true, command: 'insert.saveQuickPart' },
  { key: 'F7', alt: true, command: 'review.nextIssue' },
  { key: 'F5', command: 'edit.goTo' },
  { key: 'F9', command: 'references.updateFields' },
  { key: 'F1', mod: true, command: 'view.toggleRibbon', global: true },
  { key: 'r', mod: true, alt: true, command: 'view.toggleRibbon', platform: 'mac', global: true },
  { key: 'm', mod: true, command: 'format.increaseIndent', platform: 'mac' },
  { key: 'm', mod: true, shift: true, command: 'format.decreaseIndent', platform: 'mac' },
  ...WORD_SHORTCUTS
]

export interface KeyLike { key: string; code: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }

export function matches(s: Shortcut, e: KeyLike, mac: boolean): boolean {
  if (s.platform && (s.platform === 'mac') !== mac) return false
  const mod = mac ? e.metaKey : e.ctrlKey
  if (Boolean(s.mod) !== mod || Boolean(s.ctrl) !== (mac && e.ctrlKey) || (!mac && e.metaKey)) return false
  if (Boolean(s.shift) !== e.shiftKey) return false
  if (Boolean(s.alt) !== e.altKey) return false
  if (s.key.startsWith('code:')) return e.code === s.key.slice(5)
  if (e.key.length === 1) return e.key.toLowerCase() === s.key || (s.key.length === 1 && e.code === `Key${s.key.toUpperCase()}`)
  return e.key === s.key
}

export function findShortcut(e: KeyLike, mac: boolean): Shortcut | undefined {
  return currentShortcuts(mac).find(s => matches(s, e, mac))
}

/**
 * Capture-phase handler: `early` shortcuts pressed in the document, before ProseMirror and the browser act on
 * them (preventDefault makes the editor skip the event).
 */
export function handleEarlyKeydown(e: KeyboardEvent, mac: boolean): boolean {
  const target = e.target as Element | null
  if (e.defaultPrevented || e.isComposing || !target?.closest?.('.ProseMirror')) return false
  // AltGr types a character (it can report Ctrl+Alt): never a shortcut.
  if (e.getModifierState?.('AltGraph') && e.key.length === 1) return false
  const s = findShortcut(e, mac)
  if (!s) {
    // The browser would underline by itself when Ctrl+U was given to nothing.
    if ((mac ? e.metaKey : e.ctrlKey) && !e.shiftKey && !e.altKey && e.key === 'u' && currentShortcuts(mac).length && keysFreed('Mod+U')) e.preventDefault()
    return false
  }
  if (!s.early || !getCommand(s.command)) return false
  e.preventDefault()
  run(s.command, s.arg)
  return true
}

/** Window keydown handler. Returns true when a shortcut ran. */
export function handleKeydown(e: KeyboardEvent, mac: boolean): boolean {
  if (e.defaultPrevented || e.isComposing) return false
  if (e.getModifierState?.('AltGraph') && e.key.length === 1) return false
  const s = findShortcut(e, mac)
  if (!s) return false
  const target = e.target as Element | null
  const inField = isTextField(target) || target instanceof HTMLSelectElement
  const inModal = Boolean(target?.closest?.('.modal, .claude-dock'))
  if (!s.global && (inField || inModal)) return false
  const def = getCommand(s.command)
  if (!def) return false
  e.preventDefault()
  run(s.command, s.arg)
  return true
}
