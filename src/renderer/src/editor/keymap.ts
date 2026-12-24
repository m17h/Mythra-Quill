/**
 * Editing keymaps (Word-like); AutoCorrect and automatic lists are in autocorrect.ts. Formatting shortcuts (Mod-b, ...) are NOT bound here:
 * the native menu sends them as app:command to the chrome's handler (see ARCHITECTURE.md).
 */
import { keymap } from 'prosemirror-keymap'
import { baseKeymap, chainCommands } from 'prosemirror-commands'
import { redo, undo } from 'prosemirror-history'
import { TextSelection, type Command, type EditorState, type Plugin, type Transaction } from 'prosemirror-state'
import { addRowAfter, goToNextCell, isInTable } from 'prosemirror-tables'
import { changeListLevel, indent, insertLineBreak, insertPageBreak, insertTab, selectedParagraphs, splitParagraph } from '@core/commands'
import { docAttrs } from '@core/model/document'

const atParagraphStart = (state: EditorState): boolean => state.selection.empty && state.selection.$from.parentOffset === 0
const multiParagraph = (state: EditorState): boolean => selectedParagraphs(state).length > 1

export function tabCommand(dir: 1 | -1): Command {
  return (state, dispatch) => {
    if (isInTable(state)) {
      if (goToNextCell(dir)(state, dispatch)) return true
      if (dir === -1) return true
      // Tab in the last cell adds a row (Word).
      let added: Transaction | null = null
      if (!addRowAfter(state, tr => { added = tr })) return true
      if (!dispatch || !added) return true
      const tr = added as Transaction
      const next = state.apply(tr)
      let sel: TextSelection | null = null
      goToNextCell(1)(next, t2 => { sel = t2.selection as TextSelection })
      const target = sel as TextSelection | null
      if (target) { try { tr.setSelection(TextSelection.create(tr.doc, target.anchor, target.head)) } catch { tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(target.from, tr.doc.content.size)))) } }
      dispatch(tr.scrollIntoView())
      return true
    }
    const para = state.selection.$from.parent
    if (para.type.name === 'paragraph' && para.attrs.numId && (atParagraphStart(state) || multiParagraph(state) || dir === -1)) return changeListLevel(dir)(state, dispatch)
    if (multiParagraph(state)) return indent(dir)(state, dispatch)
    if (dir === 1) return insertTab()(state, dispatch)
    // Shift+Tab outside lists/tables: outdent; never move focus out of the document.
    if (atParagraphStart(state)) indent(-1)(state, dispatch)
    return true
  }
}

/** Backspace at the start of a list paragraph removes the label first (Word); then a first-line indent. */
export const backspaceListLabel: Command = (state, dispatch) => {
  if (!atParagraphStart(state)) return false
  const $from = state.selection.$from
  const para = $from.parent
  if (para.type.name !== 'paragraph') return false
  if (para.attrs.numId) {
    if (dispatch) {
      const def = docAttrs(state.doc).numbering.find(d => d.id === para.attrs.numId)
      const level = def?.levels[para.attrs.numLevel ?? 0]
      dispatch(state.tr.setNodeMarkup($from.before(), undefined, { ...para.attrs, numId: null, numLevel: 0, indentLeft: para.attrs.indentLeft ?? level?.indent ?? null, indentFirstLine: para.attrs.indentFirstLine ?? 0 }))
    }
    return true
  }
  if (typeof para.attrs.indentFirstLine === 'number' && para.attrs.indentFirstLine > 0) {
    if (dispatch) dispatch(state.tr.setNodeMarkup($from.before(), undefined, { ...para.attrs, indentFirstLine: 0 }))
    return true
  }
  return false
}

export function editingKeymaps(): Plugin[] {
  return [
    keymap({
      'Mod-z': undo, 'Mod-y': redo, 'Shift-Mod-z': redo,
      Enter: chainCommands(splitParagraph, baseKeymap.Enter),
      'Shift-Enter': insertLineBreak('line'),
      'Mod-Enter': insertPageBreak(),
      'Ctrl-Shift-Enter': insertLineBreak('column'),
      Tab: tabCommand(1),
      'Shift-Tab': tabCommand(-1),
      Backspace: backspaceListLabel
    }),
    keymap(baseKeymap)
  ]
}
