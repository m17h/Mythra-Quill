/**
 * Routing for native-menu commands (IPC 'app:command') and ribbon 'quill:command' events.
 *
 * ARCHITECTURE "Keyboard routing": standard edit commands go to the focused text field (native
 * execCommand) OR to the document editor — never both. Document commands are ignored while focus is in
 * a text field outside the editor (dialog input, Claude composer) or a modal dialog is open. file.* ids
 * belong to the IO agent (files/useFileCommands.ts) and are skipped here.
 */
import { getCommand, run } from './registry'
import { isTextField } from './focus'

const NATIVE_TEXT: Record<string, string> = {
  'edit.undo': 'undo', 'edit.redo': 'redo', 'edit.cut': 'cut', 'edit.copy': 'copy', 'edit.paste': 'paste',
  'edit.pasteText': 'paste', 'edit.selectAll': 'selectAll', 'edit.delete': 'delete'
}
/** file.* commands that are dialogs owned by the chrome (the IO handler ignores them). */
const CHROME_FILE = new Set(['file.pageSetup', 'file.properties'])

export type RouteResult = 'native' | 'command' | 'ignored' | 'unknown'

export interface RouteEnv {
  active: Element | null
  /** A modal dialog is open. */
  modalOpen: boolean
  execNative(op: string): void
}

/** Decide and perform the routing of one command id. Pure apart from `env` and the registry. */
export function routeCommand(id: string, env: RouteEnv, arg?: unknown): RouteResult {
  if (id.startsWith('file.') && !CHROME_FILE.has(id)) return 'ignored'
  const native = NATIVE_TEXT[id]
  const inText = isTextField(env.active)
  // Clipboard commands act on the text of a form control; undo stays with the document.
  const inControl = Boolean(env.active?.closest?.('.q-control-field')) && id !== 'edit.undo' && id !== 'edit.redo'
  if (native && (inText || inControl)) { env.execNative(native); return 'native' }
  const def = getCommand(id)
  if (!def) return 'unknown'
  const inShape = inText && !!env.active?.closest?.('.q-shape-editing') // Bold, Center … format the shape's text
  if (def.doc && ((inText && !inShape) || env.modalOpen)) return 'ignored'
  run(id, arg)
  return 'command'
}

export function browserEnv(): RouteEnv {
  return {
    active: document.activeElement,
    modalOpen: Boolean(document.querySelector('.modal-backdrop:not(.modeless)')),
    execNative(op) {
      try {
        if (op === 'paste') { if (!document.execCommand('paste')) void navigator.clipboard.readText().then(t => document.execCommand('insertText', false, t)) }
        else document.execCommand(op)
      } catch { /* clipboard denied */ }
    }
  }
}
