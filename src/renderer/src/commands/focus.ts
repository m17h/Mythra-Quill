/**
 * Focus helpers and command targets shared by keyboard routing, ribbon and menus.
 *
 * Text-level commands (formatting, inline inserts, table/picture ops, undo/redo, clipboard) target the
 * active nested editor (header/footer/footnote) when one is open; document-level commands (page setup,
 * styles, comments, review, TOC, find) always target the main document.
 */
import type { Command, EditorState, Transaction } from 'prosemirror-state'
import { NodeSelection } from 'prosemirror-state'
import type { ShapeTextStyle } from '@core/model/schema'
import type { EditorView } from 'prosemirror-view'
import { useDoc } from '@renderer/state/doc'
import { activeNestedView } from '@renderer/util/editorBridge'
import * as core from '@core/commands'

export type Scope = 'text' | 'document'

/** True for focusable text-entry elements OUTSIDE the document editor. */
export function isTextField(el: Element | null | undefined): boolean {
  if (!el || typeof HTMLElement === 'undefined' || !(el instanceof HTMLElement)) return false
  if (el.closest('.q-shape-editing')) return true // text being typed in a shape
  if (el.closest('.ProseMirror')) return false
  if (el instanceof HTMLTextAreaElement) return true
  if (el instanceof HTMLInputElement) return !['checkbox', 'radio', 'button', 'submit', 'range', 'color', 'file', 'reset'].includes(el.type)
  return el.isContentEditable
}

/** The focused element is the document body editor (or a header/footer/footnote sub-editor). */
export function editorHasFocus(): boolean {
  if (typeof document === 'undefined') return false
  const a = document.activeElement
  return Boolean(a && (a as HTMLElement).closest?.('.ProseMirror'))
}

interface Target { state: EditorState; dispatch: (tr: Transaction) => void; view: EditorView | null }
export function target(scope: Scope = 'document'): Target {
  const nested = scope === 'text' ? activeNestedView() : null
  if (nested) return { state: nested.state, dispatch: tr => nested.dispatch(tr), view: nested }
  const { state, dispatch, view } = useDoc.getState()
  return { state, dispatch, view }
}

/** Focus the editor that text commands act on (nested editor when one is open, else the body). */
export function focusEditor(): void {
  const view = target('text').view
  if (view && !view.isDestroyed && !view.hasFocus()) view.focus()
}
/** Focus the editor after the current event finishes (menus, dialogs closing). */
export function focusEditorSoon(): void { setTimeout(focusEditor, 0) }

type ExecListener = (cmd: Command, scope: Scope, changed: boolean) => void
const execListeners = new Set<ExecListener>()
/** Observe commands applied through `exec` (Repeat remembers what a dialog did). */
export function onExec(l: ExecListener): () => void { execListeners.add(l); return () => { execListeners.delete(l) } }

/** Run a ProseMirror command on the live document (or the active nested editor for text scope). */
export function exec(cmd: Command, focus = true, scope: Scope = 'document'): boolean {
  const t = target(scope)
  const before = t.state.doc
  const ok = cmd(t.state, t.dispatch, t.view ?? undefined)
  for (const l of execListeners) l(cmd, scope, target(scope).state.doc !== before)
  if (focus) focusEditor()
  return ok
}
/** Would the command apply now? (dispatch-less dry run) */
export function can(cmd: Command, scope: Scope = 'document'): boolean {
  try { return cmd(target(scope).state) } catch { return false }
}
/** Main document state. */
export function docState(): EditorState { return useDoc.getState().state }
/** State whose selection formatting the ribbon reflects (nested editor while one is open). */
export function editingState(): EditorState { return target('text').state }
export function dispatchTr(tr: Transaction): void { useDoc.getState().dispatch(tr) }

/** A selected shape shows the formatting of its own text. */
function shapeFormatting(state: EditorState, f: core.Formatting): core.Formatting {
  const node = state.selection instanceof NodeSelection ? state.selection.node : null
  if (node?.type.name !== 'shape') return f
  const t = (node.attrs.textStyle ?? {}) as ShapeTextStyle, box = node.attrs.kind === 'textBox'
  return { ...f, ...(t.font ? { fontFamily: t.font } : {}), fontSize: t.size ?? f.fontSize, bold: !!t.bold, italic: !!t.italic, ...(t.color ? { color: t.color } : {}), underline: undefined, strike: false, align: t.align ?? (box ? 'left' : 'center') }
}

// Formatting at the selection is read by many ribbon controls and command `checked` callbacks for every
// transaction: compute it once per (immutable) EditorState.
const formattingCache = new WeakMap<EditorState, core.Formatting>()
/** core.formattingAt, memoised on the EditorState. Treat the result as read-only. */
export function formattingOf(state: EditorState): core.Formatting {
  let f = formattingCache.get(state)
  if (!f) { f = shapeFormatting(state, core.formattingAt(state)); formattingCache.set(state, f) }
  return f
}
