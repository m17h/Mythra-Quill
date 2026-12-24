/**
 * Transient UI state (panels, dialogs, menus, ribbon, view options). OWNED BY: chrome agent (extend freely).
 */
import { create } from 'zustand'

export type RibbonTab = 'home' | 'insert' | 'design' | 'layout' | 'references' | 'mailings' | 'review' | 'view' | 'tableDesign' | 'tableLayout' | 'pictureFormat' | 'outlining'
export type RightPane = 'comments' | 'styles' | 'reviewing' | 'spelling' | 'thesaurus' | 'restrict' | 'accessibility' | null
export type BackstagePage = 'info' | 'new' | 'open' | 'save' | 'export' | 'print' | 'settings'

export type DialogState =
  | { type: 'font' }
  | { type: 'paragraph'; tab?: 'indents' | 'breaks' }
  | { type: 'tabs' }
  | { type: 'pageSetup'; tab?: 'margins' | 'paper' | 'layout' }
  | { type: 'find'; tab: 'find' | 'replace' | 'goTo' }
  | { type: 'insertTable' }
  | { type: 'textToTable' }
  | { type: 'link' }
  | { type: 'bookmark' }
  | { type: 'symbol' }
  | { type: 'equation' }
  | { type: 'dateTime' }
  | { type: 'field' }
  | { type: 'wordCount' }
  | { type: 'style'; mode: 'new' | 'modify'; styleId?: string; fromSelection?: boolean }
  | { type: 'numbering'; kind: 'bullet' | 'ordered' }
  | { type: 'columns' }
  | { type: 'lineNumbers' }
  | { type: 'sort' }
  | { type: 'pasteSpecial' }
  | { type: 'pictureLayout' }
  | { type: 'crossReference' }
  | { type: 'borders' }
  | { type: 'tableProperties' }
  | { type: 'caption' }
  | { type: 'properties' }
  | { type: 'zoom' }
  | { type: 'settings' }
  | { type: 'chart'; pos?: number }
  | { type: 'shape' }
  | { type: 'image' }
  | import('@renderer/dialogs/references/state').ReferenceDialogState
  | { type: 'watermark' }
  | { type: 'autoCorrect'; tab?: 'autocorrect' | 'autoformat' | 'exceptions' | 'proofing' }
  | { type: 'language' }
  | { type: 'saveQuickPart' }
  | { type: 'quickParts' }
  | { type: 'openPassword'; name: string; wrong: boolean; onPassword: (password: string | null) => void }
  | { type: 'encrypt' }
  | { type: 'exportPdf' }
  | { type: 'inspect' }
  | { type: 'saveTemplate' }
  | { type: 'versionHistory' }
  | { type: 'recipients'; mode: 'new' | 'edit' }
  | { type: 'mergeField' }
  | { type: 'addressBlock' }
  | { type: 'greetingLine' }
  | { type: 'matchFields' }
  | { type: 'mergeRule'; rule: 'if' | 'skip' }
  | { type: 'mergeFinish'; to: 'document' | 'files' | 'printer' }
  | { type: 'mergeProgress' }
  | { type: 'envelopes'; merge?: boolean }
  | { type: 'labels'; merge?: boolean }
  | { type: 'controlProperties'; pos: number }
  | { type: 'startProtection'; mode: 'readOnly' | 'comments' | 'forms' | 'trackedChanges' }
  | { type: 'stopProtection' }
  | { type: 'themeColors' }
  | { type: 'themeFonts' }
  | { type: 'pageBorders' }
  | { type: 'icons'; pos?: number }
  | { type: 'diagram'; pos?: number }
  | { type: 'compress'; pos?: number }
  | { type: 'formatObject'; tab?: string }
  | { type: 'customize'; tab: 'keyboard' | 'toolbar'; command?: string }
  | { type: 'help'; topic?: string; query?: string; page?: 'topics' | 'shortcuts' | 'new' }
  | { type: 'message'; title: string; message: string; buttons?: string[]; onResult?: (button: string) => void }
  | { type: 'altText'; pos: number }
  | { type: 'compare'; mode: 'compare' | 'combine' }
  | { type: 'prompt'; title: string; label: string; value?: string; onOk: (value: string) => void }

export interface MenuItem {
  label?: string
  command?: string
  arg?: unknown
  shortcut?: string
  disabled?: boolean
  checked?: boolean
  separator?: boolean
  /** Small heading row (not selectable). */
  heading?: boolean
  submenu?: MenuItem[]
  action?: () => void
  /** Optional inline style for the label (e.g. font previews). */
  style?: Record<string, string | number>
  icon?: string
}

/** Viewport rect of the control a menu/popup belongs to (used to flip above it when there is no room below). */
export interface AnchorRect { left: number; top: number; right: number; bottom: number }
export interface MenuState { x: number; y: number; items: MenuItem[]; minWidth?: number; anchor?: AnchorRect; /** The button that opened it (ribbon/QAT dropdowns): clicking it again closes the menu. */ opener?: Element }

/** Custom popup (gallery, palette, grid picker) anchored under a ribbon control. */
export interface PopupState { x: number; y: number; id: string; render: () => unknown; anchor?: AnchorRect }

export interface FormatPainter { run: Record<string, unknown>[]; para: Record<string, unknown> | null; sticky: boolean }

export interface UiState {
  showClaude: boolean
  claudeWidth: number
  ribbonTab: RibbonTab
  ribbonCollapsed: boolean
  backstage: BackstagePage | null
  dialog: DialogState | null
  menu: MenuState | null
  popup: PopupState | null
  showNavigation: boolean
  rightPane: RightPane
  paneWidth: number
  /** Format painter state (copied formatting) — null when inactive. */
  painter: FormatPainter | null
  /** Find state shared by the navigation pane and Find & Replace dialog. */
  findQuery: string
  findOptions: { caseSensitive: boolean; wholeWord: boolean; regex: boolean }
  findIndex: number
  /** The Comments pane shows a composer for a new comment on the selection. */
  composingComment: boolean
  /** Comment highlighted in the Comments pane. */
  activeComment: string | null
  /** Show comment balloons beside the page (Print Layout, All Markup). */
  commentBalloons: boolean
  /** Transient toast message in the status bar. */
  toast: string | null
  set(patch: Partial<Omit<UiState, 'set' | 'openDialog' | 'closeDialog'>>): void
  openDialog(d: DialogState): void
  closeDialog(): void
}

export const useUi = create<UiState>(set => ({
  showClaude: false,
  claudeWidth: 380,
  ribbonTab: 'home',
  ribbonCollapsed: false,
  backstage: null,
  dialog: null,
  menu: null,
  popup: null,
  showNavigation: false,
  rightPane: null,
  paneWidth: 300,
  painter: null,
  findQuery: '',
  findOptions: { caseSensitive: false, wholeWord: false, regex: false },
  findIndex: 0,
  composingComment: false,
  activeComment: null,
  commentBalloons: typeof localStorage === 'undefined' || localStorage.getItem('quill.commentBalloons') !== '0',
  toast: null,
  set: patch => set(patch),
  openDialog: dialog => set({ dialog, menu: null, popup: null }),
  closeDialog: () => set({ dialog: null })
}))

let toastTimer: ReturnType<typeof setTimeout> | undefined
/** Show a short message in the status bar. */
export function toast(message: string, ms = 3500): void {
  useUi.getState().set({ toast: message })
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => useUi.getState().set({ toast: null }), ms)
}

/** Open a menu below an element (ribbon dropdowns). */
export function openMenu(x: number, y: number, items: MenuItem[], minWidth?: number, anchor?: AnchorRect, opener?: Element): void {
  if (opener && useUi.getState().menu?.opener === opener) { useUi.getState().set({ menu: null }); return }
  useUi.getState().set({ menu: { x, y, items, minWidth, anchor, opener }, popup: null })
}
const rectOf = (el: Element): AnchorRect => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom } }
export function openMenuAt(el: Element, items: MenuItem[]): void {
  const r = rectOf(el)
  openMenu(r.left, r.bottom + 2, items, undefined, r, el)
}
export function openPopupAt(el: Element, id: string, render: () => unknown): void {
  const r = rectOf(el)
  const cur = useUi.getState().popup
  if (cur?.id === id) { useUi.getState().set({ popup: null }); return }
  useUi.getState().set({ popup: { x: r.left, y: r.bottom + 2, id, render, anchor: r }, menu: null })
}

/**
 * Place a floating box (w×h CSS px) requested at (x, y) fully inside a vw×vh viewport: below the anchor when
 * it fits, else above it when there is more room there, else clamped with a max-height so the box scrolls
 * internally. Never covers the window chrome by moving it. Pure; exported for tests.
 */
export function placeFloating(x: number, y: number, w: number, h: number, vw: number, vh: number, anchor?: AnchorRect, margin = 4): { x: number; y: number; maxHeight: number } {
  const nx = Math.max(margin, Math.min(x, vw - w - margin))
  if (y + h <= vh - margin) return { x: nx, y, maxHeight: Math.max(60, vh - margin - y) }
  if (anchor) {
    const below = vh - margin - (anchor.bottom + 2), above = anchor.top - 2 - margin
    if (above > below) { const hh = Math.min(h, above); return { x: nx, y: Math.max(margin, anchor.top - 2 - hh), maxHeight: Math.max(60, above) } }
    return { x: nx, y: anchor.bottom + 2, maxHeight: Math.max(60, below) }
  }
  const ny = Math.max(margin, vh - h - margin)
  return { x: nx, y: ny, maxHeight: Math.max(60, vh - margin - ny) }
}
export const closePopup = (): void => useUi.getState().set({ popup: null })

export const isMac = (): boolean => {
  const w = globalThis as unknown as { api?: { platform?: string }; navigator?: { platform?: string } }
  return w.api?.platform === 'darwin' || (!w.api && /Mac/i.test(w.navigator?.platform ?? ''))
}
/** Primary modifier: Cmd on macOS, Ctrl elsewhere. */
export const modKey = (e: { metaKey: boolean; ctrlKey: boolean }): boolean => (isMac() ? e.metaKey : e.ctrlKey)
/** Human label for a shortcut, e.g. "Ctrl+B" / "⌘B". */
export function shortcutLabel(s: string): string {
  if (!isMac()) return s.replace(/Mod/g, 'Ctrl')
  return s.replace(/Mod\+/g, '⌘').replace(/Shift\+/g, '⇧').replace(/Alt\+/g, '⌥').replace(/Ctrl\+/g, '⌃')
}
