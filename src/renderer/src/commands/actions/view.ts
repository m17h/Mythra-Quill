/** View tab, zoom, panes, Claude and app commands. */
import type { CommandDef } from '../registry'
import { uiCmd, dialogCmd } from './common'
import { useEditorView, type LayoutMode } from '@renderer/editor/viewState'
import { useUi } from '@renderer/state/ui'
import { useOutlineView } from '@renderer/editor/outlineView'
import { setSplitView, splitViewAvailable } from '@renderer/util/editorBridge'

const isSplit = (): boolean => Boolean((useEditorView.getState() as unknown as { split?: boolean }).split)

export const ZOOM_STEPS = [0.1, 0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5]
export function stepZoom(zoom: number, dir: 1 | -1): number {
  if (dir > 0) return ZOOM_STEPS.find(z => z > zoom + 0.001) ?? 5
  return [...ZOOM_STEPS].reverse().find(z => z < zoom - 0.001) ?? 0.1
}

/** Fit zoom (owned by the editor, which knows the page size and viewport). */
export { fitZoom } from '@renderer/editor/viewState'
import { fitZoom } from '@renderer/editor/viewState'

/** Any of the plain views also leaves Outline view (which is Web Layout with its own tools). */
const setMode = (mode: LayoutMode) => () => { useOutlineView.setState({ on: false }); if (useUi.getState().ribbonTab === 'outlining') useUi.getState().set({ ribbonTab: 'view' }); useEditorView.getState().set({ mode }) }
const zoom = () => useEditorView.getState().zoom
const setZoom = (z: number) => useEditorView.getState().set({ zoom: z })

export function claudeOpen(kind: 'newChat' | 'focus'): void {
  useUi.getState().set({ showClaude: true })
  // The panel mounts lazily; give it a frame before sending the command.
  setTimeout(() => window.dispatchEvent(new CustomEvent('quill:claude', { detail: { kind } })), 60)
}

export function viewCommands(): CommandDef[] {
  return [
    uiCmd('view.printLayout', 'Print Layout', setMode('print'), { checked: () => useEditorView.getState().mode === 'print' }),
    uiCmd('view.webLayout', 'Web Layout', setMode('web'), { checked: () => useEditorView.getState().mode === 'web' && !useOutlineView.getState().on }),
    uiCmd('view.readMode', 'Read Mode', () => useEditorView.getState().set({ mode: useEditorView.getState().mode === 'read' ? 'print' : 'read' }), { checked: () => useEditorView.getState().mode === 'read' }),
    uiCmd('view.toggleRuler', 'Ruler', () => useEditorView.getState().set({ showRuler: !useEditorView.getState().showRuler }), { checked: () => useEditorView.getState().showRuler }),
    uiCmd('view.toggleNavigation', 'Navigation Pane', () => useUi.getState().set({ showNavigation: !useUi.getState().showNavigation }), { checked: () => useUi.getState().showNavigation }),
    uiCmd('view.toggleFormattingMarks', 'Show Formatting Marks', () => useEditorView.getState().set({ showMarks: !useEditorView.getState().showMarks }), { shortcut: 'Mod+Shift+8', checked: () => useEditorView.getState().showMarks }),
    uiCmd('view.toggleClaude', 'Claude Panel', () => { const open = !useUi.getState().showClaude; if (open) claudeOpen('focus'); else useUi.getState().set({ showClaude: false }) }, { shortcut: 'Mod+Shift+L', checked: () => useUi.getState().showClaude }),
    uiCmd('view.zoomIn', 'Zoom In', () => setZoom(stepZoom(zoom(), 1)), { shortcut: 'Mod+Alt+=', enabled: () => zoom() < 5 }),
    uiCmd('view.zoomOut', 'Zoom Out', () => setZoom(stepZoom(zoom(), -1)), { shortcut: 'Mod+-', enabled: () => zoom() > 0.1 }),
    uiCmd('view.zoomReset', '100%', () => setZoom(1), { shortcut: 'Mod+0' }),
    uiCmd('view.zoomTo', 'Zoom', arg => { const z = Number(arg); if (z > 0) setZoom(z) }),
    uiCmd('view.onePage', 'One Page', () => setZoom(fitZoom('page'))),
    uiCmd('view.pageWidth', 'Page Width', () => setZoom(fitZoom('width'))),
    dialogCmd('view.zoom', 'Zoom…', { type: 'zoom' }),
    uiCmd('view.split', 'Split', () => setSplitView(!isSplit()), { enabled: splitViewAvailable, checked: isSplit }),
    uiCmd('view.toggleRibbon', 'Collapse the Ribbon', () => useUi.getState().set({ ribbonCollapsed: !useUi.getState().ribbonCollapsed }), { shortcut: 'Mod+F1', checked: () => useUi.getState().ribbonCollapsed }),
    uiCmd('claude.newChat', 'New Claude Chat', () => claudeOpen('newChat')),
    uiCmd('claude.focus', 'Ask Claude', () => claudeOpen('focus')),
    uiCmd('app.settings', 'Settings…', () => useUi.getState().set({ backstage: 'settings' }), { shortcut: 'Mod+,' }),
    uiCmd('app.backstage', 'File', arg => useUi.getState().set({ backstage: (typeof arg === 'string' ? arg : 'info') as 'info', menu: null, popup: null }))
  ]
}
