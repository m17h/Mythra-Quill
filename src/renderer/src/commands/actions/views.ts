/** Views, outline tools, window comparison and help commands. */
import * as core from '@core/commands'
import type { CommandDef } from '../registry'
import { docState, focusEditor } from '../focus'
import { docCmd, uiCmd } from './common'
import { useEditorView } from '@renderer/editor/viewState'
import { foldsForLevel, foldsOf, setFolds, toggleFold, useOutlineView } from '@renderer/editor/outlineView'
import { setFocusMode, setPagesView, useViews } from '@renderer/views/state'
import { setPrefs, usePrefs } from '@renderer/state/prefs'
import { useSideBySide } from '@renderer/windows/sideBySide'
import { useSettings } from '@renderer/state/settings'
import { useDoc } from '@renderer/state/doc'
import { openNavigation } from '@renderer/panes/navState'
import { openMenuAt, toast, useUi } from '@renderer/state/ui'

const darkTheme = (): boolean => { const t = useSettings.getState().theme; return t === 'dark' || (t === 'system' && Boolean(globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches)) }
export const outlineOn = (): boolean => useOutlineView.getState().on && useEditorView.getState().mode === 'web'
export function setOutlineView(on: boolean): void {
  useOutlineView.setState({ on, level: 0 })
  useEditorView.getState().set({ mode: on ? 'web' : 'print' })
  const ui = useUi.getState()
  if (on) ui.set({ ribbonTab: 'outlining' }); else if (ui.ribbonTab === 'outlining') ui.set({ ribbonTab: 'view' })
  focusEditor()
}
const headingHere = (): core.OutlineSection | null => { const s = docState(); return core.outlineSectionAt(s.doc, s.selection.from) }
/** The heading the caret is on (not merely under). */
const onHeading = (): core.OutlineSection | null => { const s = docState(), sec = headingHere(); return sec && core.selectedParagraphs(s).some(p => p.pos === sec.entry.pos) ? sec : null }

/** Current outline level of the selected paragraph: 1-9, or 0 for body text. */
export const currentLevel = (): number => onHeading()?.entry.level ?? 0
export function showLevel(level: number): void {
  const view = useDoc.getState().view
  if (!view) return
  useOutlineView.setState({ level })
  setFolds(view, foldsForLevel(core.outlineOf(view.state.doc), level))
}
function fold(collapse: boolean): void {
  const view = useDoc.getState().view, sec = headingHere()
  if (view && sec) toggleFold(view, sec.entry.pos, collapse)
}
/** In a collapsed section, or with the heading itself selected, moving takes the content along; otherwise only the paragraphs. */
const moveCmd = (dir: 1 | -1) => () => { const sec = onHeading(); return sec ? core.moveOutlineSectionBy(sec.entry.pos, dir) : core.moveParagraphs(dir) }

export function viewModeCommands(): CommandDef[] {
  const ws = (): typeof window.api.workspace | undefined => window.api?.workspace
  return [
    uiCmd('view.outline', 'Outline', () => setOutlineView(!outlineOn()), { checked: outlineOn, description: 'See the document as headings and text, collapse sections and drag them to a new place.', keywords: 'structure headings collapse' }),
    uiCmd('view.focusMode', 'Focus Mode', () => setFocusMode(!useViews.getState().focus), { checked: () => useViews.getState().focus, description: 'Full screen with only the page. Press Esc to leave.', keywords: 'distraction free full screen' }),
    uiCmd('view.multiplePages', 'Multiple Pages', () => setPagesView(!useViews.getState().pages), { checked: () => useViews.getState().pages, description: 'Look over whole pages side by side.', keywords: 'thumbnails side by side overview grid' }),
    uiCmd('app.theme', 'App Theme', arg => { if (arg === 'light' || arg === 'dark' || arg === 'system') useSettings.getState().update({ theme: arg }) }, { needsArg: true, choices: () => [{ label: 'Light', arg: 'light', keywords: 'light mode' }, { label: 'Dark', arg: 'dark', keywords: 'dark mode night' }, { label: 'Same as Computer', arg: 'system', keywords: 'automatic' }] }),
    uiCmd('view.darkPage', 'Dark Page', () => setPrefs({ darkPage: !usePrefs.getState().darkPage }), { checked: () => usePrefs.getState().darkPage, enabled: darkTheme, description: 'Show pages dark while the app is in dark mode. Printing and files are not affected.', keywords: 'night black background switch modes' }),
    uiCmd('nav.showHeadings', 'Navigation Pane: Headings', () => openNavigation('headings')),
    uiCmd('nav.showPages', 'Navigation Pane: Pages', () => openNavigation('pages'), { keywords: 'thumbnails' }),
    uiCmd('outline.expand', 'Expand', () => fold(false), { searchLabel: 'Expand Heading', enabled: () => outlineOn() && Boolean(headingHere() && foldsOf(docState()).has(headingHere()!.entry.pos)), description: 'Show what is under the heading.' }),
    uiCmd('outline.collapse', 'Collapse', () => fold(true), { searchLabel: 'Collapse Heading', enabled: () => outlineOn() && Boolean(headingHere()), description: 'Hide what is under the heading.' }),
    uiCmd('outline.showLevel', 'Show Level', arg => { if (!outlineOn()) setOutlineView(true); showLevel(Number(arg) || 0) }, { needsArg: true, choices: () => [...[1, 2, 3, 4].map(n => ({ label: `Level ${n}`, arg: n as unknown })), { label: 'All Levels', arg: 0 }], keywords: 'outline headings only' }),
    uiCmd('outline.firstLine', 'First Line Only', () => useOutlineView.setState(s => ({ firstLine: !s.firstLine })), { checked: () => useOutlineView.getState().firstLine, enabled: outlineOn }),
    uiCmd('outline.formatting', 'Show Text Formatting', () => useOutlineView.setState(s => ({ plain: !s.plain })), { checked: () => !useOutlineView.getState().plain, enabled: outlineOn }),
    docCmd('outline.moveUp', 'Move Up', moveCmd(-1), { scope: 'document', searchLabel: 'Move Section Up', description: 'Move the heading and its content above the previous section.' }),
    docCmd('outline.moveDown', 'Move Down', moveCmd(1), { scope: 'document', searchLabel: 'Move Section Down', description: 'Move the heading and its content below the next section.' }),
    docCmd('outline.toHeading1', 'Promote to Heading 1', () => core.setOutlineLevel(1), { scope: 'document' }),
    docCmd('outline.toBody', 'Demote to Body Text', () => core.setOutlineLevel(0), { scope: 'document', description: 'Turn the heading into normal text.' }),
    docCmd('outline.setLevel', 'Outline Level', arg => core.setOutlineLevel(Number(arg)), { scope: 'document', needsArg: true, choices: () => [{ label: 'Body Text', arg: 0 }, ...Array.from({ length: 9 }, (_, i) => ({ label: `Level ${i + 1}`, arg: i + 1 }))] }),
    docCmd('outline.deleteSection', 'Delete Heading and Content', () => { const h = headingHere(); return h ? core.deleteOutlineSection(h.entry.pos) : () => false }, { scope: 'document' }),
    uiCmd('outline.selectSection', 'Select Heading and Content', () => { const { state, dispatch } = useDoc.getState(), h = headingHere(), sel = h && core.outlineSelection(state.doc, h.entry.pos); if (sel) { dispatch(state.tr.setSelection(sel)); focusEditor() } }, { enabled: () => Boolean(headingHere()) }),
    uiCmd('window.sideBySide', 'View Side by Side', () => { void sideBySide() }, { checked: () => useSideBySide.getState().active, enabled: () => Boolean(ws()), description: 'Show two open documents next to each other.', keywords: 'compare two windows' }),
    uiCmd('window.syncScroll', 'Synchronous Scrolling', () => ws()?.setSync(!useSideBySide.getState().sync), { checked: () => useSideBySide.getState().active && useSideBySide.getState().sync, enabled: () => useSideBySide.getState().active, description: 'Scroll both documents together.' }),
    uiCmd('help.open', 'Help', arg => useUi.getState().openDialog({ type: 'help', topic: typeof arg === 'string' ? arg : undefined }), { keywords: 'how do I support manual guide', description: 'Search Mythra Quill’s help.' }),
    uiCmd('help.shortcuts', 'Keyboard Shortcuts', () => useUi.getState().openDialog({ type: 'help', page: 'shortcuts' }), { keywords: 'keys hotkeys list', description: 'All keyboard shortcuts in one list.' }),
    uiCmd('help.whatsNew', 'What’s New', () => useUi.getState().openDialog({ type: 'help', page: 'new' }), { keywords: 'whats new version release changes' })
  ]
}

/** With more than two documents open, ask which one to compare with. */
async function sideBySide(): Promise<void> {
  const ws = window.api?.workspace
  if (!ws) return
  if (useSideBySide.getState().active) { ws.sideBySide(); return }
  const others = (await ws.windows()).filter(w => !w.current)
  if (!others.length) { toast('Open another document first: File, Open or New Window.', 6000); return }
  if (others.length === 1) { ws.sideBySide(others[0].id); return }
  const at = document.querySelector('[data-command="window.sideBySide"]') ?? document.querySelector('.titlebar-name')
  if (at) openMenuAt(at, [{ label: 'Compare with', heading: true }, ...others.map(w => ({ label: w.title, action: () => ws.sideBySide(w.id) }))])
}
