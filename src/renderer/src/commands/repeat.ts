/**
 * Repeat the last action (F4, Ctrl+Y with nothing to redo): a command with its argument, what a dialog applied,
 * or the text just typed. Toggles repeat their result: after Bold, repeating makes the next selection bold.
 */
import type { Command } from 'prosemirror-state'
import { insertText } from '@core/commands'
import { useDoc } from '@renderer/state/doc'
import { getCommand, isChecked, isEnabled, onCommand, run } from './registry'
import { exec, onExec, type Scope } from './focus'

type Action =
  | { kind: 'command'; id: string; arg?: unknown; checked?: boolean }
  | { kind: 'applied'; commands: { cmd: Command; scope: Scope }[] }
  | { kind: 'typing'; text: string }

let last: Action | null = null
let beforeLast: Action | null = null
/** Typing continues the same entry until the caret is moved or a command runs. */
let typing = false
let batch: ReturnType<typeof setTimeout> | null = null
let repeating = false

const NEVER = /^(edit\.(undo|redo|repeat|copy|cut|selectAll|copyFormat|formatPainter|pasteSpecial)|review\.(accept|reject|trackChanges)|references\.update)/
const canRepeat = (id: string): boolean => { const def = getCommand(id); return Boolean(def?.doc && def.repeatable !== false && !NEVER.test(id)) }
function remember(a: Action): void { beforeLast = last; last = a; typing = false }

export const lastAction = (): Action | null => last
export function resetRepeat(): void { last = beforeLast = null; typing = false }

/** Text typed into the document (one character, a composition or a paragraph break). */
export function typed(text: string): void {
  if (typing && last?.kind === 'typing') last = { kind: 'typing', text: (last.text + text).slice(-2000) }
  else { remember({ kind: 'typing', text }); typing = true }
}
export const endTyping = (): void => { typing = false }

export function repeatLast(): boolean {
  if (!last) return false
  const a = last
  repeating = true
  try {
    if (a.kind === 'typing') return exec(insertText(a.text), true, 'text')
    if (a.kind === 'applied') { let ok = false; for (const { cmd, scope } of a.commands) ok = exec(cmd, true, scope) || ok; return ok }
    if (a.checked !== undefined && isChecked(a.id) === a.checked) return true
    return run(a.id, a.arg)
  } finally { repeating = false }
}
export const canRepeatLast = (): boolean => Boolean(last && (last.kind !== 'command' || isEnabled(last.id, last.arg)))

export function installRepeat(): () => void {
  const offCommand = onCommand((id, arg) => {
    if (repeating) return
    // A command's own `exec` was noted just before this call: the command itself is the better record.
    if (canRepeat(id)) remember({ kind: 'command', id, arg, checked: arg === undefined && getCommand(id)?.checked ? isChecked(id) : undefined })
    else if (last?.kind === 'applied' && batch) { last = beforeLast }
    if (batch) { clearTimeout(batch); batch = null }
  })
  const offExec = onExec((cmd, scope, changed) => {
    if (repeating || !changed) return
    // Everything applied in one go (the Font dialog sets several properties) repeats together.
    if (batch && last?.kind === 'applied') { last.commands.push({ cmd, scope }); return }
    remember({ kind: 'applied', commands: [{ cmd, scope }] })
    batch = setTimeout(() => { batch = null }, 0)
  })
  const inEditor = (e: Event): boolean => Boolean((e.target as Element | null)?.closest?.('.ProseMirror'))
  const onPress = (e: KeyboardEvent): void => {
    if (!inEditor(e) || e.ctrlKey || e.metaKey) return
    if (e.key === 'Enter') { if (!e.shiftKey) typed('\n') } else if (e.key.length === 1) typed(e.key)
  }
  const onComposed = (e: CompositionEvent): void => { if (inEditor(e) && e.data) typed(e.data) }
  const onDown = (e: KeyboardEvent): void => {
    if (e.key === 'Backspace' && typing && last?.kind === 'typing' && last.text && inEditor(e)) last = { kind: 'typing', text: last.text.slice(0, -1) }
    else if (/^(Arrow|Home|End|Page|Delete|Escape|Tab)/.test(e.key)) endTyping()
  }
  window.addEventListener('keypress', onPress, true)
  window.addEventListener('compositionend', onComposed, true)
  window.addEventListener('keydown', onDown, true)
  window.addEventListener('mousedown', endTyping, true)
  // A new document starts with nothing to repeat from the old one's selection-specific edits.
  const offDoc = useDoc.subscribe((s, p) => { if (s.generation !== p.generation) resetRepeat() })
  return () => {
    offCommand(); offExec(); offDoc()
    window.removeEventListener('keypress', onPress, true); window.removeEventListener('compositionend', onComposed, true); window.removeEventListener('keydown', onDown, true); window.removeEventListener('mousedown', endTyping, true)
  }
}
