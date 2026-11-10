/** Edit commands: undo/redo, clipboard, select, find, format painter. */
import { redo, redoDepth, undo, undoDepth } from 'prosemirror-history'
import { deleteSelection } from 'prosemirror-commands'
import { AllSelection } from 'prosemirror-state'
import * as core from '@core/commands'
import { FORMAT_MARKS, PARAGRAPH_ATTRS } from '@core/model/schema'
import type { CommandDef } from '../registry'
import { can, editingState, exec, focusEditor, target } from '../focus'
import { docCmd, readOnly, uiCmd } from './common'
import { toast, useUi } from '@renderer/state/ui'

/** Native clipboard operation on the focused document editor. */
function clipboard(op: 'cut' | 'copy' | 'paste'): void {
  focusEditor()
  try {
    if (op === 'paste') {
      if (document.execCommand('paste')) return
      void navigator.clipboard.readText().then(t => { if (t) exec(core.insertText(t), true, 'text') }).catch(() => toast('Paste is blocked by the system clipboard. Use Ctrl+V.'))
      return
    }
    if (!document.execCommand(op)) toast(`${op === 'cut' ? 'Cut' : 'Copy'} did not complete.`)
  } catch { toast('Clipboard unavailable.') }
}

async function pasteText(): Promise<void> {
  try {
    const text = await navigator.clipboard.readText()
    if (text) exec(core.insertText(text), true, 'text')
  } catch { toast('Could not read the clipboard.') }
}

/** Format painter: copy the formatting at the selection (run marks + paragraph attrs). */
export function copyFormat(sticky = false): void {
  const state = editingState()
  const marks = core.marksAtSelection(state).filter(m => FORMAT_MARKS.includes(m.type.name)).map(m => ({ type: m.type.name, attrs: m.attrs }))
  const para = core.paragraphAt(state)?.node.attrs ?? null
  const paraCopy = para ? Object.fromEntries(PARAGRAPH_ATTRS.filter(k => k !== 'id').map(k => [k, para[k]])) : null
  useUi.getState().set({ painter: { run: marks, para: paraCopy, sticky } })
  toast(sticky ? 'Format Painter on — click Format Painter or press Esc to stop.' : 'Select text to apply the copied formatting.')
}
/** Apply copied formatting to the current selection (character formatting; whole paragraphs get paragraph formatting too). */
export function pasteFormat(): boolean {
  const p = useUi.getState().painter
  if (!p) return false
  const state = editingState()
  const { empty, $from, $to } = state.selection
  const wholeParagraph = empty || ($from.parentOffset === 0 && $to.parentOffset === $to.parent.content.size)
  if (!empty) {
    exec(core.clearFormatting(false), false, 'text')
    for (const m of p.run) exec(core.setFormat(m.type as string, m.attrs as Record<string, unknown>), false, 'text')
  }
  if (p.para && wholeParagraph) {
    const patch = { ...p.para }
    delete (patch as Record<string, unknown>).numId; delete (patch as Record<string, unknown>).numLevel
    exec(core.setParagraphAttrs(patch), false, 'text')
  }
  if (!p.sticky) useUi.getState().set({ painter: null })
  focusEditor()
  return true
}

export function editingCommands(): CommandDef[] {
  return [
    { id: 'edit.undo', label: 'Undo', shortcut: 'Mod+Z', doc: true, run: () => { exec(undo, true, 'text') }, enabled: () => undoDepth(editingState()) > 0 },
    { id: 'edit.redo', label: 'Redo', shortcut: 'Mod+Y', doc: true, run: () => { exec(redo, true, 'text') }, enabled: () => redoDepth(editingState()) > 0 },
    { id: 'edit.cut', label: 'Cut', shortcut: 'Mod+X', doc: true, run: () => clipboard('cut'), enabled: () => !readOnly() && !editingState().selection.empty },
    { id: 'edit.copy', label: 'Copy', shortcut: 'Mod+C', doc: true, run: () => clipboard('copy'), enabled: () => !editingState().selection.empty },
    { id: 'edit.paste', label: 'Paste', shortcut: 'Mod+V', doc: true, run: () => clipboard('paste'), enabled: () => !readOnly() },
    { id: 'edit.pasteText', label: 'Paste Text Only', doc: true, run: pasteText, enabled: () => !readOnly() },
    { id: 'edit.pasteSpecial', label: 'Paste Special…', doc: true, run: pasteText, enabled: () => !readOnly() },
    docCmd('edit.delete', 'Delete', () => deleteSelection),
    { id: 'edit.selectAll', label: 'Select All', shortcut: 'Mod+A', run: () => { const { state, dispatch } = target('text'); dispatch(state.tr.setSelection(new AllSelection(state.doc))); focusEditor() } },
    uiCmd('edit.find', 'Find', arg => { useUi.getState().set({ showNavigation: true, ...(typeof arg === 'string' ? { findQuery: arg } : {}) }); setTimeout(() => (document.querySelector('.nav-search input') as HTMLInputElement | null)?.select(), 30) }, { shortcut: 'Mod+F' }),
    uiCmd('edit.advancedFind', 'Advanced Find…', () => useUi.getState().openDialog({ type: 'find', tab: 'find' })),
    uiCmd('edit.replace', 'Replace…', () => useUi.getState().openDialog({ type: 'find', tab: 'replace' }), { shortcut: 'Mod+H' }),
    uiCmd('edit.goTo', 'Go To…', () => useUi.getState().openDialog({ type: 'find', tab: 'goTo' }), { shortcut: 'Mod+G' }),
    { id: 'edit.formatPainter', label: 'Format Painter', doc: true, checked: () => Boolean(useUi.getState().painter),
      run: arg => { if (useUi.getState().painter) useUi.getState().set({ painter: null }); else copyFormat(arg === 'sticky') } },
    { id: 'edit.copyFormat', label: 'Copy Formatting', doc: true, run: () => copyFormat(false) },
    { id: 'edit.pasteFormat', label: 'Paste Formatting', doc: true, run: () => { if (!pasteFormat()) toast('Copy formatting first (Ctrl+Shift+C).') }, enabled: () => !readOnly() && can(core.setParagraphAttrs({ align: null }), 'text') }
  ]
}
