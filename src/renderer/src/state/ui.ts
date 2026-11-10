/**
 * Transient UI state (panels, dialogs, menus, ribbon, view options). OWNED BY: chrome agent (extend freely).
 */
import { create } from 'zustand'

export type RibbonTab = 'home' | 'insert' | 'design' | 'layout' | 'references' | 'review' | 'view' | 'tableDesign' | 'tableLayout' | 'pictureFormat'
export type RightPane = 'comments' | 'styles' | 'reviewing' | 'spelling' | null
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
  | { type: 'borders' }
  | { type: 'tableProperties' }
  | { type: 'caption' }
  | { type: 'properties' }
  | { type: 'zoom' }
  | { type: 'settings' }
  | { type: 'chart'; pos?: number }
  | { type: 'shape' }
  | { type: 'image' }
  | { type: 'toc' }
  | { type: 'watermark' }
  | { type: 'message'; title: string; message: string; buttons?: string[]; onResult?: (button: string) => void }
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

export interface MenuState { x: number; y: number; items: MenuItem[]; minWidth?: number }

/** Custom popup (gallery, palette, grid picker) anchored under a ribbon control. */
export interface PopupState { x: number; y: number; id: string; render: () => unknown }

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
export function openMenu(x: number, y: number, items: MenuItem[], minWidth?: number): void {
  useUi.getState().set({ menu: { x, y, items, minWidth }, popup: null })
}
export function openMenuAt(el: Element, items: MenuItem[]): void {
  const r = el.getBoundingClientRect()
  openMenu(r.left, r.bottom + 2, items)
}
export function openPopupAt(el: Element, id: string, render: () => unknown): void {
  const r = el.getBoundingClientRect()
  const cur = useUi.getState().popup
  if (cur?.id === id) { useUi.getState().set({ popup: null }); return }
  useUi.getState().set({ popup: { x: r.left, y: r.bottom + 2, id, render }, menu: null })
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
