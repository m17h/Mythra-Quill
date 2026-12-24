/**
 * Application layout: title bar (QAT, title, Claude toggle), ribbon, workspace (Navigation pane, editor,
 * task pane), Claude dock, status bar; plus menus, popups, dialogs and the File backstage.
 * OWNED BY: chrome agent.
 */
import { useEffect, useRef, useState, type JSX } from 'react'
import { Editor } from '@renderer/editor/Editor'
import { useFileCommands } from '@renderer/files/useFileCommands'
import { useUi, isMac, toast } from '@renderer/state/ui'
import { applyTheme, authorName, useSettings } from '@renderer/state/settings'
import { registerAllCommands } from '@renderer/commands/actions'
import { setErrorReporter } from '@renderer/commands/registry'
import { browserEnv, routeCommand } from '@renderer/commands/router'
import { handleKeydown } from '@renderer/commands/keyboard'
import { focusEditor } from '@renderer/commands/focus'
import { setTrackChangesAuthor } from '@core/commands'
import { pasteFormat } from '@renderer/commands/actions/editing'
import { installEditorContextMenu } from '@renderer/menus/editorMenu'
import { startSpelling } from '@renderer/spelling/client'
import { installProofing } from '@renderer/proofing/checker'
import { useReadAloud } from '@renderer/readaloud/readAloud'
import { MenuHost, PopupHost } from '@renderer/menus/Menu'
import { TitleBar } from '@renderer/titlebar/TitleBar'
import { Ribbon } from '@renderer/toolbar/Ribbon'
import { StatusBar } from '@renderer/statusbar/StatusBar'
import { keepPageRoom } from '@renderer/panes/room'
import { NavigationPane } from '@renderer/panes/NavigationPane'
import { RightPaneHost } from '@renderer/panes/RightPanes'
import { CommentBalloons } from '@renderer/panes/CommentBalloons'
import { QuickHost } from '@renderer/claude/quick/QuickHost'
import { installAccessibilityChecker } from '@renderer/accessibility/checker'
import { receiveResultInfo } from '@renderer/compare/client'
import { Dialogs } from '@renderer/dialogs/Dialogs'
import { MOTION, motionState, usePresence } from '@renderer/motion/presence'
import { useClosingSurface } from '@renderer/motion/surface'
import { lazyComponent } from '@renderer/util/lazyComponent'
import { ProtectionBar } from '@renderer/panes/RestrictPane'
import { MailingsHost } from '@renderer/mailings/MailingsHost'
import { installInterface } from '@renderer/commands/install'
import { CommandSearch } from '@renderer/search/CommandSearch'
import { KeyTips } from '@renderer/keytips/KeyTips'
import { PagesView } from '@renderer/views/PagesView'
import { ReadingBar } from '@renderer/views/ReadingBar'
import { FocusModeExit } from '@renderer/views/FocusMode'
import { StartHost } from '@renderer/start/StartHost'
import { PickUpNote } from '@renderer/start/PickUp'
import '@renderer/views/views.css'

// Not needed for the first paint or typing: separate chunks loaded on first use (see Dialogs.tsx too).
const ClaudePanel = lazyComponent(() => import('@renderer/claude/ClaudePanel'), m => m.ClaudePanel, {
  fallback: () => <div role="status" className="panel-loading">Loading Claude…</div>,
  onError: () => toast('The Claude panel could not be loaded. Please try again.', 6000)
})
const Backstage = lazyComponent(() => import('@renderer/backstage/Backstage'), m => m.Backstage, {
  onError: () => { useUi.getState().set({ backstage: null }); toast('The File tab could not be opened. Please try again.', 6000) }
})
const ReadAloudBar = lazyComponent(() => import('@renderer/readaloud/ReadAloudBar'), m => m.ReadAloudBar, { onError: () => toast('Read Aloud could not be opened. Please try again.') })

registerAllCommands()

function FileCommands(): null { useFileCommands(); return null }

/**
 * Mounted the first time the user opens Claude, then kept mounted while hidden so closing the panel
 * never drops the chat, a reply that is still streaming, or tool calls in flight.
 */
function ClaudeDock({ open }: { open: boolean }): JSX.Element {
  const width = useUi(s => s.claudeWidth)
  const drag = useRef<{ x: number; w: number } | null>(null)
  // Slides in from the right; stays visible while it slides out, then hides (still mounted).
  const { mounted, closing } = usePresence(open, MOTION.base)
  // Closing returns focus from the panel to where it was before (else the document), and the panel goes inert.
  const surface = useClosingSurface<HTMLElement>(open, closing, focusEditor)
  return <>
    <div hidden={!mounted} className="dock-resizer" role="separator" aria-orientation="vertical" aria-label="Resize Claude panel" title="Drag to resize · double-click to collapse"
      onPointerDown={e => { drag.current = { x: e.clientX, w: width }; (e.target as HTMLElement).setPointerCapture(e.pointerId) }}
      onPointerMove={e => { const d = drag.current; if (!d) return; useUi.getState().set({ claudeWidth: Math.round(Math.max(260, Math.min(window.innerWidth * 0.7, d.w + d.x - e.clientX))) }) }}
      onPointerUp={() => { drag.current = null; localStorage.setItem('quill.claudeWidth', String(useUi.getState().claudeWidth)) }}
      onDoubleClick={() => useUi.getState().set({ showClaude: false })} />
    <aside {...surface} className="claude-dock" hidden={!mounted} data-motion="slide-right" data-state={motionState(closing)} style={{ width, ...(mounted ? {} : { display: 'none' }) }} aria-label="Claude">
      <ClaudePanel />
    </aside>
  </>
}

/** The File tab view: loaded the first time it opens, then kept mounted so it can animate in and out. */
function BackstageHost(): JSX.Element | null {
  const open = useUi(s => !!s.backstage)
  const [wanted, setWanted] = useState(open)
  // A chunk that failed to load is retried the next time the File tab opens.
  useEffect(() => { if (open) setWanted(true); else if (!Backstage.loaded()) setWanted(false) }, [open])
  return wanted || open ? <Backstage /> : null
}

/** Route one command id from the native menu or a 'quill:command' event. */
export function handleAppCommand(id: string, arg?: unknown): void {
  const result = routeCommand(id, browserEnv(), arg)
  if (result === 'unknown') console.warn(`Unhandled command: ${id}`)
}

export function App(): JSX.Element {
  const showClaude = useUi(s => s.showClaude)
  const showNavigation = useUi(s => s.showNavigation)
  const theme = useSettings(s => s.theme)
  const [claudeMounted, setClaudeMounted] = useState(showClaude)
  // Launch animation: chrome drops in and the document rises into place once, when the window opens.
  const [intro, setIntro] = useState(true)
  useEffect(() => { const t = setTimeout(() => setIntro(false), 1200); return () => clearTimeout(t) }, [])
  useEffect(() => { if (showClaude) setClaudeMounted(true) }, [showClaude])
  useEffect(() => { applyTheme(theme) }, [theme])
  useEffect(() => {
    const w = Number(localStorage.getItem('quill.claudeWidth')); if (w > 0) useUi.getState().set({ claudeWidth: w })
    setErrorReporter((_id, message) => toast(message, 6000))
    setTrackChangesAuthor(authorName())
    const warm = setTimeout(() => { void startSpelling() }, 4000)
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)')
    const onScheme = () => applyTheme()
    mq?.addEventListener?.('change', onScheme)
    return () => { clearTimeout(warm); mq?.removeEventListener?.('change', onScheme) }
  }, [])

  // Native menu commands + ribbon/component 'quill:command' events (file.* belong to useFileCommands).
  useEffect(() => {
    const off = window.api?.app?.onCommand?.(c => handleAppCommand(c))
    const custom = (e: Event) => {
      const d = (e as CustomEvent<string | { id: string; arg?: unknown }>).detail
      const id = typeof d === 'string' ? d : d?.id
      if (typeof id === 'string' && !id.startsWith('file.')) handleAppCommand(id, typeof d === 'string' ? undefined : d.arg)
      else if (id === 'file.pageSetup' || id === 'file.properties') handleAppCommand(id)
    }
    window.addEventListener('quill:command', custom)
    return () => { off?.(); window.removeEventListener('quill:command', custom) }
  }, [])

  // Keyboard: Word shortcuts that are not menu accelerators; Esc closes transient UI.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (handleKeydown(e, isMac())) return
      if (e.key === 'Escape' && !e.defaultPrevented) {
        const ui = useUi.getState()
        if (ui.menu || ui.popup) { ui.set({ menu: null, popup: null }); focusEditor() }
        else if (ui.painter) { ui.set({ painter: null }); toast('Format Painter off.') }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Format painter: apply on the next mouse-up in the document.
  useEffect(() => {
    const onUp = (e: MouseEvent) => {
      if (!useUi.getState().painter || e.button !== 0) return
      if (!(e.target as HTMLElement).closest?.('.ProseMirror')) return
      setTimeout(() => pasteFormat(), 0)
    }
    window.addEventListener('mouseup', onUp)
    return () => window.removeEventListener('mouseup', onUp)
  }, [])

  useEffect(() => installEditorContextMenu(), [])
  useEffect(() => installProofing(), [])
  const reading = useReadAloud(s => s.open)
  useEffect(() => installInterface(), [])
  useEffect(() => keepPageRoom(), [])
  useEffect(() => installAccessibilityChecker(), [])
  useEffect(() => { void receiveResultInfo().catch(() => {}) }, [])
  const painter = useUi(s => s.painter)

  return <div className={`app ${intro ? 'app-intro' : ''} ${painter ? 'painting' : ''}`}>
    <FileCommands />
    <MailingsHost />
    <TitleBar />
    <Ribbon />
    <ProtectionBar />
    <div className="main">
      {showNavigation && <NavigationPane />}
      <div className="workspace"><ReadingBar /><div className="workspace-row"><Editor /><CommentBalloons /></div><PagesView /><PickUpNote />{reading && <ReadAloudBar />}</div>
      <RightPaneHost />
      {claudeMounted && <ClaudeDock open={showClaude} />}
    </div>
    <StatusBar />
    <MenuHost />
    <PopupHost />
    <QuickHost />
    <Dialogs />
    <BackstageHost />
    <CommandSearch />
    <KeyTips />
    <FocusModeExit />
    <StartHost />
  </div>
}
