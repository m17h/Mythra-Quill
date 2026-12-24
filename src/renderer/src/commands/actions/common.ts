/** Helpers for defining registry commands that wrap document Commands. */
import type { Command } from 'prosemirror-state'
import { NodeSelection, TextSelection } from 'prosemirror-state'
import type { Node as PMNode } from 'prosemirror-model'
import type { CommandDef } from '../registry'
import { can, exec, docState } from '../focus'
import { useDoc } from '@renderer/state/doc'
import { useUi, type DialogState } from '@renderer/state/ui'
import { useEditorView } from '@renderer/editor/viewState'
import type { Selection } from 'prosemirror-state'
import { activeRestriction, textLocked } from '@core/protection'

/** A document command: runs `make(arg)` on the live state; enabled when its dry run succeeds. */
export function docCmd(id: string, label: string, make: (arg?: unknown) => Command, extra: Partial<CommandDef> = {}): CommandDef {
  const def: CommandDef = {
    id, label, doc: true,
    run: arg => { exec(make(arg), true, def.scope) },
    enabled: arg => !readOnly() && can(make(arg), def.scope),
    ...extra
  }
  return def
}
/** A command that opens a dialog. */
export function dialogCmd(id: string, label: string, dialog: DialogState | ((arg?: unknown) => DialogState), extra: Partial<CommandDef> = {}): CommandDef {
  return { id, label, run: arg => useUi.getState().openDialog(typeof dialog === 'function' ? dialog(arg) : dialog), ...extra }
}
export function uiCmd(id: string, label: string, run: (arg?: unknown) => void, extra: Partial<CommandDef> = {}): CommandDef {
  return { id, label, run, ...extra }
}

/** Read mode is read-only (Word), and so is a document with editing restrictions. */
export function readOnly(): boolean {
  return useEditorView.getState().mode === 'read' || textLocked(docState())
}
/** Comments can still be added in a document restricted to comments. */
export function commentsReadOnly(): boolean {
  return readOnly() && !(useEditorView.getState().mode !== 'read' && activeRestriction(docState()) === 'comments')
}

/** Selected image/shape/chart node, if the selection is a node selection on one. */
export function selectedObject(state = docState()): { node: PMNode; pos: number } | null {
  const sel = state.selection
  if (sel instanceof NodeSelection && ['image', 'shape', 'chart', 'equation'].includes(sel.node.type.name)) return { node: sel.node, pos: sel.from }
  return null
}

/** Select a range in the document and scroll it into view (navigation, not a document change). */
export function selectRange(from: number, to = from, focus = true): void {
  const { state, dispatch, view } = useDoc.getState()
  const max = state.doc.content.size
  const a = Math.max(0, Math.min(from, max)), b = Math.max(0, Math.min(to, max))
  let sel: Selection
  try { const $a = state.doc.resolve(a), $b = state.doc.resolve(b); sel = $a.parent.inlineContent && $b.parent.inlineContent ? TextSelection.create(state.doc, a, b) : TextSelection.between($a, $b) } catch { sel = TextSelection.near(state.doc.resolve(a)) }
  dispatch(state.tr.setSelection(sel).scrollIntoView())
  if (focus) view?.focus()
}
/** Select a node (image, table, toc) by position. */
export function selectNodeAt(pos: number): void {
  const { state, dispatch, view } = useDoc.getState()
  try { dispatch(state.tr.setSelection(NodeSelection.create(state.doc, pos)).scrollIntoView()); view?.focus() } catch { selectRange(pos + 1) }
}

/** Range of the mark of `name` around the cursor (e.g. the whole link). */
export function markRangeAt(name: string, state = docState()): { from: number; to: number; attrs: Record<string, unknown> } | null {
  const $pos = state.selection.$from
  const type = state.schema.marks[name]
  if (!type) return null
  const parent = $pos.parent
  const start = $pos.start()
  let found: { from: number; to: number; attrs: Record<string, unknown> } | null = null
  const offset = $pos.parentOffset
  // Walk inline children, merging adjacent runs that carry an equal mark.
  let pos = 0, runFrom = -1, runAttrs: Record<string, unknown> | null = null
  parent.forEach(child => {
    const mark = type.isInSet(child.marks)
    const end = pos + child.nodeSize
    if (mark && (runFrom < 0 || JSON.stringify(mark.attrs) !== JSON.stringify(runAttrs))) { if (runFrom >= 0 && !found && offset >= runFrom && offset <= pos) found = { from: start + runFrom, to: start + pos, attrs: runAttrs! }; runFrom = pos; runAttrs = mark.attrs }
    else if (!mark && runFrom >= 0) { if (!found && offset >= runFrom && offset <= pos) found = { from: start + runFrom, to: start + pos, attrs: runAttrs! }; runFrom = -1; runAttrs = null }
    pos = end
  })
  if (!found && runFrom >= 0 && offset >= runFrom && offset <= pos) found = { from: start + runFrom, to: start + pos, attrs: runAttrs! }
  return found
}

/** Word boundaries around the cursor in its paragraph (for commenting/looking up the current word). */
export function wordRangeAt(state = docState()): { from: number; to: number } | null {
  const $p = state.selection.$from
  if (!$p.parent.isTextblock) return null
  const text = $p.parent.textBetween(0, $p.parent.content.size, undefined, '￼')
  let a = $p.parentOffset, b = $p.parentOffset
  const isWord = (c: string | undefined) => Boolean(c && /[\p{L}\p{N}_'’-]/u.test(c))
  while (a > 0 && isWord(text[a - 1])) a--
  while (b < text.length && isWord(text[b])) b++
  if (a === b) return null
  return { from: $p.start() + a, to: $p.start() + b }
}
