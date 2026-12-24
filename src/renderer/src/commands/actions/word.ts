/** Word's keyboard editing and navigation, files, search, and window commands. */
import { chainCommands, joinTextblockBackward, joinTextblockForward, selectNodeBackward, selectNodeForward } from 'prosemirror-commands'
import { Selection, TextSelection } from 'prosemirror-state'
import { cellAround, findCell, isInTable, TableMap } from 'prosemirror-tables'
import * as core from '@core/commands'
import type { CommandDef } from '../registry'
import { FILE_COMMANDS } from '../commandInfo'
import { docState, editingState, focusEditor, target } from '../focus'
import { docCmd, readOnly, selectNodeAt, selectRange, uiCmd } from './common'
import { fieldContext } from './layout'
import { canRepeatLast, repeatLast } from '../repeat'
import { extendSelection, shrinkSelection } from '../extend'
import { cyclePane } from '../panes'
import { backspaceListLabel } from '@renderer/editor/keymap'
import { editLocations } from '@renderer/editor/editLocations'
import { useOutlineView } from '@renderer/editor/outlineView'
import { posOfPage } from '@renderer/state/pages'
import { findNext } from '@renderer/state/find'
import { useDoc } from '@renderer/state/doc'
import { openMenuAt, toast, useUi } from '@renderer/state/ui'
import { fileCommand } from '@renderer/util/native'
import { openCommandSearch } from '@renderer/search/store'
import { startKeyTips } from '@renderer/keytips/store'

function moveTo(pos: number, extend = false): void {
  const { state, dispatch } = target('text')
  const $p = state.doc.resolve(Math.max(0, Math.min(pos, state.doc.content.size)))
  const sel = extend ? TextSelection.between(state.selection.$anchor, $p) : TextSelection.near($p)
  dispatch(state.tr.setSelection(sel).scrollIntoView())
  focusEditor()
}
const byParagraph = (dir: 1 | -1, extend: boolean) => (): void => {
  const s = editingState()
  // Selecting downwards ends after the paragraph mark; at the last paragraph, at its end.
  moveTo(core.paragraphMove(s, dir), extend)
}
function byPage(dir: 1 | -1): void {
  const { layout, state } = useDoc.getState(), n = (layout?.currentPage ?? 1) + dir
  if (n < 1) { moveTo(Selection.atStart(state.doc).from); return }
  if (n > (layout?.pageCount ?? 1)) { moveTo(Selection.atEnd(state.doc).to); return }
  const pos = posOfPage(n)
  if (pos !== null) { selectRange(pos); scrollPageToTop(pos) }
}
/** Word puts the page it goes to at the top of the window. */
function scrollPageToTop(pos: number): void {
  const view = useDoc.getState().view, scroller = view?.dom.closest('.editor-scroll')
  if (!view || !scroller) return
  requestAnimationFrame(() => { try { scroller.scrollTop += view.coordsAtPos(pos).top - scroller.getBoundingClientRect().top - 60 } catch { /* view replaced */ } })
}
function windowEdge(edge: 'top' | 'bottom'): void {
  const view = target('text').view, box = view?.dom.closest('.editor-scroll')?.getBoundingClientRect(), text = view?.dom.getBoundingClientRect()
  if (!view || !box || !text) return
  const x = view.coordsAtPos(view.state.selection.head).left
  // Step inwards until there is text (page margins and gaps have none).
  for (let d = 12; d < box.height; d += 12) {
    const y = edge === 'top' ? box.top + d : box.bottom - d
    if (y < text.top || y > text.bottom) continue
    const at = view.posAtCoords({ left: Math.max(text.left + 1, Math.min(x, text.right - 1)), top: y })
    if (!at) continue
    const c = view.coordsAtPos(at.pos)
    if (c.top >= box.top - 1 && c.bottom <= box.bottom + 1) { moveTo(at.pos); return }
  }
}
let lastEditIndex = 0
/** Shift+F5: each press goes to the edit before, then around to where you started. */
function goToLastEdit(): void {
  const state = docState(), places = editLocations(state)
  if (!places.length) { toast('There are no edits to go back to yet.'); return }
  const here = state.selection.head
  const current = places.findIndex(p => p === here)
  lastEditIndex = current >= 0 ? (current + 1) % places.length : 0
  selectRange(places[lastEditIndex])
}
function cellMove(where: 'rowStart' | 'rowEnd' | 'colTop' | 'colBottom'): void {
  const state = editingState(), $cell = cellAround(state.selection.$from)
  if (!$cell) return
  const rect = findCell($cell), table = $cell.node(-1), map = TableMap.get(table), start = $cell.start(-1)
  const row = where === 'colTop' ? 0 : where === 'colBottom' ? map.height - 1 : rect.top
  const col = where === 'rowStart' ? 0 : where === 'rowEnd' ? map.width - 1 : rect.left
  moveTo(start + map.map[row * map.width + col] + 1)
}
const inTable = (): boolean => isInTable(editingState())
const heading = (): boolean => { const s = docState(), $f = s.selection.$from; return core.selectedParagraphs(s).some(p => core.outlineOf(s.doc).some(e => e.pos === p.pos)) && $f.depth > 0 }
/** Alt+Shift+Left/Right: heading level; other paragraphs indent (or change list level) outside Outline view. */
const levelCommand = (delta: 1 | -1) => () => useOutlineView.getState().on || heading() ? core.promoteSelection(delta) : core.indent(delta === 1 ? 1 : -1)

async function switchWindow(): Promise<void> {
  const list = await window.api?.workspace?.windows() ?? []
  const at = document.querySelector('[data-command="window.switch"]') ?? document.querySelector('.titlebar-name')
  if (at) openMenuAt(at, list.map(w => ({ label: w.title, checked: w.current, action: () => window.api.workspace.focusWindow(w.id) })))
}
const hasWindows = (): boolean => Boolean(window.api?.workspace)

export function wordCommands(): CommandDef[] {
  const nav = (id: string, label: string, run: () => void, extra: Partial<CommandDef> = {}): CommandDef => ({ id, label, run, scope: 'text', ...extra })
  return [
    // Files are carried out by files/useFileCommands.ts; registered here so they behave like every other command.
    ...FILE_COMMANDS.map(f => uiCmd(f.id, f.title, arg => fileCommand(f.id, arg), { shortcut: f.shortcut, keywords: f.keywords, description: f.description })),
    { id: 'edit.repeat', label: 'Repeat', run: () => { if (!repeatLast()) toast('There is nothing to repeat.') }, enabled: () => !readOnly() && canRepeatLast(), description: 'Do the last action again at the selection.', keywords: 'again redo F4', scope: 'text' },
    docCmd('edit.deleteWordBackward', 'Delete Word Before', () => chainCommands(core.deleteWord(-1), backspaceListLabel, joinTextblockBackward, selectNodeBackward), { scope: 'text', description: 'Delete from the cursor to the start of the word.' }),
    docCmd('edit.deleteWordForward', 'Delete Word After', () => chainCommands(core.deleteWord(1), joinTextblockForward, selectNodeForward), { scope: 'text', description: 'Delete from the cursor to the end of the word.' }),
    docCmd('edit.moveParagraphUp', 'Move Paragraph Up', () => core.moveParagraphs(-1), { scope: 'text', keywords: 'row reorder', description: 'Move the paragraph or table row above the one before it.' }),
    docCmd('edit.moveParagraphDown', 'Move Paragraph Down', () => core.moveParagraphs(1), { scope: 'text', keywords: 'row reorder', description: 'Move the paragraph or table row below the next one.' }),
    { id: 'edit.extendSelection', label: 'Extend Selection', run: extendSelection, scope: 'text', description: 'Select with the arrow keys or by typing a character; press again for the word, sentence, paragraph and document.', keywords: 'F8 select mode' },
    { id: 'edit.shrinkSelection', label: 'Shrink Selection', run: shrinkSelection, scope: 'text', description: 'Undo the last step of Extend Selection.' },
    uiCmd('edit.findNext', 'Find Next', () => { findNext(1) }, { keywords: 'search again', description: 'Go to the next result of the last search.' }),
    uiCmd('edit.findPrevious', 'Find Previous', () => { findNext(-1) }, { keywords: 'search back', description: 'Go to the previous result of the last search.' }),
    docCmd('format.resetParagraph', 'Reset Paragraph', () => core.resetParagraph, { scope: 'text', keywords: 'remove indents spacing direct formatting', description: 'Remove indents, spacing and other paragraph formatting that is not part of the style.' }),
    docCmd('insert.tab', 'Tab Character', () => core.insertTab(), { scope: 'text', description: 'Insert a tab, also inside a table cell.' }),
    docCmd('insert.dateField', 'Date Field', () => core.insertField('DATE'), { scope: 'text', keywords: 'today', description: 'Insert today’s date; it updates when the document opens or prints.' }),
    docCmd('insert.timeField', 'Time Field', () => core.insertField('TIME'), { scope: 'text', keywords: 'now clock', description: 'Insert the current time as a field.' }),
    docCmd('insert.pageField', 'Page Field', () => core.insertField('PAGE'), { scope: 'text', keywords: 'page number', description: 'Insert the number of this page.' }),
    docCmd('references.unlinkFields', 'Convert Fields to Text', () => core.unlinkFields(() => fieldContext()), { scope: 'text', keywords: 'unlink field code', description: 'Turn the selected fields into the text they show now.' }),
    docCmd('outline.promote', 'Promote Heading', levelCommand(-1), { scope: 'document', keywords: 'outline level up', description: 'Raise the heading one level.' }),
    docCmd('outline.demote', 'Demote Heading', levelCommand(1), { scope: 'document', keywords: 'outline level down', description: 'Lower the heading one level.' }),
    nav('nav.paragraphUp', 'Previous Paragraph', byParagraph(-1, false)),
    nav('nav.paragraphDown', 'Next Paragraph', byParagraph(1, false)),
    nav('nav.selectParagraphUp', 'Select to Previous Paragraph', byParagraph(-1, true)),
    nav('nav.selectParagraphDown', 'Select to Next Paragraph', byParagraph(1, true)),
    nav('nav.previousPage', 'Previous Page', () => byPage(-1)),
    nav('nav.nextPage', 'Next Page', () => byPage(1)),
    nav('nav.windowTop', 'Top of Window', () => windowEdge('top')),
    nav('nav.windowBottom', 'Bottom of Window', () => windowEdge('bottom')),
    nav('nav.documentStart', 'Start of Document', () => moveTo(Selection.atStart(editingState().doc).from)),
    nav('nav.documentEnd', 'End of Document', () => moveTo(Selection.atEnd(editingState().doc).to)),
    nav('nav.rowStart', 'First Cell in Row', () => cellMove('rowStart'), { enabled: inTable }),
    nav('nav.rowEnd', 'Last Cell in Row', () => cellMove('rowEnd'), { enabled: inTable }),
    nav('nav.columnTop', 'First Cell in Column', () => cellMove('colTop'), { enabled: inTable }),
    nav('nav.columnBottom', 'Last Cell in Column', () => cellMove('colBottom'), { enabled: inTable }),
    nav('nav.lastEdit', 'Go to Last Edit', goToLastEdit, { scope: 'document', keywords: 'back where I was previous location', description: 'Go back to the last places you edited.' }),
    nav('nav.nextField', 'Next Field', () => { const p = core.fieldNear(docState(), 1); if (p === null) toast('There are no fields in this document.'); else selectNodeAt(p) }, { scope: 'document' }),
    nav('nav.previousField', 'Previous Field', () => { const p = core.fieldNear(docState(), -1); if (p === null) toast('There are no fields in this document.'); else selectNodeAt(p) }, { scope: 'document' }),
    uiCmd('nav.nextPane', 'Next Pane', () => cyclePane(1), { description: 'Move the focus to the status bar, ribbon and open panes in turn.', keywords: 'focus F6' }),
    uiCmd('nav.previousPane', 'Previous Pane', () => cyclePane(-1), { keywords: 'focus' }),
    uiCmd('app.search', 'Search Commands', arg => openCommandSearch(typeof arg === 'string' ? arg : ''), { keywords: 'tell me what you want to do', description: 'Find any command, style or text by typing.' }),
    uiCmd('app.keyTips', 'Show KeyTips', () => startKeyTips(), { internal: true }),
    uiCmd('app.menuBar', 'Open the Menu Bar', () => window.api?.workspace?.menuBar(), { enabled: hasWindows, keywords: 'file edit view menus keyboard' }),
    uiCmd('app.customizeKeyboard', 'Customize Keyboard Shortcuts…', () => useUi.getState().openDialog({ type: 'customize', tab: 'keyboard' }), { keywords: 'keys hotkeys rebind assign', description: 'See, search and change keyboard shortcuts.' }),
    uiCmd('app.customizeToolbar', 'Customize Quick Access Toolbar…', () => useUi.getState().openDialog({ type: 'customize', tab: 'toolbar' }), { keywords: 'QAT title bar buttons', description: 'Choose the buttons in the title bar.' }),
    uiCmd('window.new', 'New Window', () => { void window.api?.app?.newWindow() }, { enabled: hasWindows, keywords: 'another document' }),
    uiCmd('window.next', 'Next Window', () => window.api?.workspace?.nextWindow(), { enabled: hasWindows }),
    uiCmd('window.switch', 'Switch Windows', () => { void switchWindow() }, { enabled: hasWindows, description: 'Go to another open document.' }),
    uiCmd('window.arrangeAll', 'Arrange All', () => window.api?.workspace?.arrangeAll(), { enabled: hasWindows, keywords: 'tile', description: 'Show all open documents next to each other.' })
  ]
}
