/** Starts the parts of the interface that listen for the whole life of the window (App mounts this once). */
import { useDoc } from '@renderer/state/doc'
import { isMac, useUi } from '@renderer/state/ui'
import { installRecentCommands } from '@renderer/search/store'
import { endKeyTips, installKeyTips, useKeyTips } from '@renderer/keytips/store'
import { installPrefs } from '@renderer/state/prefs'
import { installLastPlace } from '@renderer/state/lastPlace'
import { installViews, setFocusMode, setPagesView, useViews } from '@renderer/views/state'
import { installSideBySide, useSideBySide } from '@renderer/windows/sideBySide'
import { useEditorView } from '@renderer/editor/viewState'
import { useOutlineView } from '@renderer/editor/outlineView'
import { usePrefs } from '@renderer/state/prefs'
import { installShortcuts, useShortcuts } from './shortcuts'
import { installRepeat } from './repeat'
import { extendKey, useExtend } from './extend'
import { handleEarlyKeydown } from './keyboard'
import { commandStateChanged } from './signal'
import { installRibbonMenu } from '@renderer/toolbar/ribbonMenu'

export function installInterface(): () => void {
  const mac = isMac()
  // Keys taken before the editor sees them: F8 mode, Word's movement keys, the user's own shortcuts.
  let transient = false
  const onEarly = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') { const ui = useUi.getState(); transient = Boolean(ui.menu || ui.popup || ui.dialog || ui.backstage || ui.painter || useKeyTips.getState().level) }
    if (extendKey(e)) { e.preventDefault(); e.stopImmediatePropagation(); return }
    if (handleEarlyKeydown(e, mac)) e.stopImmediatePropagation()
  }
  // Esc leaves Focus Mode, then Multiple Pages and Read Mode, when nothing else wanted it.
  const onEscape = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape' || transient) return
    // The editor marks every Esc in the text as handled; elsewhere that means something used it.
    if (e.defaultPrevented && !(e.target instanceof Element && e.target.closest('.ProseMirror') === useDoc.getState().view?.dom)) return
    if (useViews.getState().focus) { e.preventDefault(); setFocusMode(false) }
    else if (useViews.getState().pages) { e.preventDefault(); setPagesView(false) }
    else if (useEditorView.getState().mode === 'read') { e.preventDefault(); useEditorView.getState().set({ mode: 'print' }) }
  }
  const offKeyTips = installKeyTips(mac, () => window.api?.workspace?.menuBar())
  window.addEventListener('keydown', onEarly, true)
  // After App's own Escape handling (menus, Format Painter).
  window.addEventListener('keydown', onEscape)
  const offs = [
    offKeyTips, installRecentCommands(), installShortcuts(), installRepeat(), installPrefs(), installViews(), installLastPlace(), installSideBySide(), installRibbonMenu(),
    // Another view chosen from Outline view ends it.
    useEditorView.subscribe((s, p) => { if (s.mode !== p.mode && s.mode !== 'web' && useOutlineView.getState().on) { useOutlineView.setState({ on: false }); if (useUi.getState().ribbonTab === 'outlining') useUi.getState().set({ ribbonTab: 'view' }) } }),
    ...[useViews, useOutlineView, usePrefs, useSideBySide, useShortcuts, useExtend].map(store => store.subscribe(commandStateChanged)),
    useUi.subscribe((s, p) => { if (s.dialog && !p.dialog) endKeyTips() })
  ]
  return () => { window.removeEventListener('keydown', onEarly, true); window.removeEventListener('keydown', onEscape); offs.forEach(off => off()) }
}
