/**
 * Window-level features the renderer asks for: shortcut changes for the native menu, focus mode, switching and
 * arranging windows, View Side by Side with synchronous scrolling, and which window shows the start screen.
 */
import { app, BrowserWindow, ipcMain, Menu, screen, type IpcMainEvent, type IpcMainInvokeEvent, type Rectangle } from 'electron'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import { getRecentFiles, removeRecentFile } from '../io/session'

export interface WindowInfo { id: number; title: string; current: boolean }
export interface SideBySideState { active: boolean; sync: boolean }
export interface RecentDetail { path: string; /** Last change (ms), or null when the file is gone. */ modified: number | null }

function owner(event: IpcMainInvokeEvent | IpcMainEvent): BrowserWindow {
  const win = BrowserWindow.fromWebContents(event.sender)
  if (!win || event.senderFrame !== event.sender.mainFrame) throw new Error('Untrusted IPC sender')
  return win
}

// ----- shortcuts of the native menu -----
/** Command id -> keys in the renderer's notation ("Mod+Shift+K"); [] = no shortcut. */
let shortcutOverrides: Record<string, string[]> = {}
const shortcutPath = (): string => join(app.getPath('userData'), 'shortcuts.json')
const validOverrides = (v: unknown): Record<string, string[]> => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {}
  return Object.fromEntries(Object.entries(v).slice(0, 1000).filter((e): e is [string, string[]] => Array.isArray(e[1]) && e[1].length <= 10 && e[1].every(k => typeof k === 'string' && k.length <= 40)))
}
export function loadShortcutOverrides(): void {
  try { shortcutOverrides = validOverrides(JSON.parse(readFileSync(shortcutPath(), 'utf8'))) } catch { shortcutOverrides = {} }
}
/** "Mod+Shift+K" as an Electron accelerator, or undefined when Electron has no name for the key. */
export function toAccelerator(keys: string): string | undefined {
  const m = /^((?:(?:Mod|Ctrl|Alt|Shift)\+)*)(.+)$/.exec(keys)
  if (!m) return undefined
  const names: Record<string, string> = { Enter: 'Return', 'Num+': 'numadd', 'Num-': 'numsub', 'Num*': 'nummult', 'Num/': 'numdiv' }
  const key = names[m[2]] ?? m[2]
  if (!/^([A-Z0-9]|F\d{1,2}|[=\-[\],./\\;'`]|Return|Space|Tab|Up|Down|Left|Right|Home|End|PageUp|PageDown|Insert|Delete|Backspace|Esc|num\w+)$/.test(key)) return undefined
  return m[1].replace('Mod', 'CmdOrCtrl') + key
}
/** The accelerator to show in the menu for a command: the user's choice, else the default. */
export function menuAccelerator(command: string, fallback: string | undefined): string | undefined {
  const own = shortcutOverrides[command]
  return own ? (own[0] ? toAccelerator(own[0]) : undefined) : fallback
}

// ----- side by side -----
interface Pair { ids: [number, number]; sync: boolean; before: Map<number, { bounds: Rectangle; maximized: boolean }> }
let pair: Pair | null = null
const alive = (id: number): BrowserWindow | null => { const w = BrowserWindow.fromId(id); return w && !w.isDestroyed() ? w : null }
const documentWindows = (): BrowserWindow[] => BrowserWindow.getAllWindows().filter(w => !w.isDestroyed()).sort((a, b) => a.id - b.id)
const MIN: [number, number] = [900, 600]
function announce(ids: readonly number[]): void {
  for (const id of ids) alive(id)?.webContents.send('workspace:side-by-side', { active: Boolean(pair?.ids.includes(id)), sync: Boolean(pair?.sync) } satisfies SideBySideState)
}
function tile(windows: BrowserWindow[], area: Rectangle, columns: number): void {
  const rows = Math.ceil(windows.length / columns)
  windows.forEach((w, i) => {
    if (w.isFullScreen()) w.setFullScreen(false)
    if (w.isMaximized()) w.unmaximize()
    if (w.isMinimized()) w.restore()
    const row = Math.floor(i / columns), inRow = Math.min(columns, windows.length - row * columns)
    const width = Math.floor(area.width / inRow), height = Math.floor(area.height / rows)
    w.setMinimumSize(Math.min(MIN[0], width), Math.min(MIN[1], height))
    w.setBounds({ x: area.x + (i % columns) * width, y: area.y + row * height, width, height })
    w.moveTop()
  })
}
function stopSideBySide(restore = true): void {
  if (!pair) return
  const { ids, before } = pair
  pair = null
  for (const id of ids) {
    const w = alive(id), was = before.get(id)
    if (!w) continue
    w.setMinimumSize(...MIN)
    if (restore && was) { w.setBounds(was.bounds); if (was.maximized) w.maximize() }
  }
  announce(ids)
}
function startSideBySide(win: BrowserWindow, other: BrowserWindow): void {
  stopSideBySide()
  const before = new Map([win, other].map(w => [w.id, { bounds: w.getNormalBounds(), maximized: w.isMaximized() }]))
  pair = { ids: [win.id, other.id], sync: true, before }
  tile([win, other], screen.getDisplayMatching(win.getBounds()).workArea, 2)
  for (const w of [win, other]) w.once('closed', () => { if (pair?.ids.includes(w.id) || (pair && pair.ids.some(id => !alive(id)))) stopSideBySide() })
  win.focus()
  announce(pair.ids)
}

// ----- start screen -----
const startWindows = new Set<number>()
/** This window opened without a document: it may show the start screen. */
export function showsStartScreen(win: BrowserWindow): void { startWindows.add(win.id); win.once('closed', () => startWindows.delete(win.id)) }

export function registerWorkspaceIpc(refreshMenu: () => void, defaults: () => Record<string, string>): void {
  ipcMain.handle('workspace:menu-shortcuts', event => { owner(event); return defaults() })
  ipcMain.on('workspace:set-shortcuts', (event, value: unknown) => {
    owner(event)
    shortcutOverrides = validOverrides(value)
    try { mkdirSync(app.getPath('userData'), { recursive: true }); writeFileSync(shortcutPath(), JSON.stringify(shortcutOverrides)) } catch { /* read-only home */ }
    refreshMenu()
  })
  ipcMain.on('workspace:menu-bar', event => { const win = owner(event); Menu.getApplicationMenu()?.popup({ window: win, x: 0, y: 0 }) })
  ipcMain.on('workspace:full-screen', (event, on: unknown) => {
    const win = owner(event)
    if (process.platform !== 'darwin') win.setMenuBarVisibility(on !== true)
    win.setFullScreen(on === true)
    if (on === true) win.once('leave-full-screen', () => { if (win.isDestroyed()) return; if (process.platform !== 'darwin') win.setMenuBarVisibility(true); win.webContents.send('workspace:left-full-screen') })
  })
  ipcMain.handle('workspace:start-screen', event => startWindows.has(owner(event).id))
  ipcMain.handle('workspace:recent', async event => {
    owner(event)
    return Promise.all(getRecentFiles().map(async (path): Promise<RecentDetail> => ({ path, modified: await stat(path).then(s => s.mtimeMs, () => null) })))
  })
  ipcMain.handle('workspace:remove-recent', async (event, path: unknown) => { owner(event); if (typeof path === 'string') await removeRecentFile(path) })
  ipcMain.handle('workspace:list', event => { const win = owner(event); return documentWindows().map((w): WindowInfo => ({ id: w.id, title: w.getTitle().replace(/ — Mythra Quill$/, ''), current: w === win })) })
  ipcMain.on('workspace:focus', (event, id: unknown) => { owner(event); const w = typeof id === 'number' ? alive(id) : null; if (w) { if (w.isMinimized()) w.restore(); w.show(); w.focus() } })
  ipcMain.on('workspace:next', event => { const win = owner(event), all = documentWindows(), next = all[(all.indexOf(win) + 1) % all.length]; if (next && next !== win) { if (next.isMinimized()) next.restore(); next.focus() } })
  ipcMain.on('workspace:arrange', event => {
    const win = owner(event), all = documentWindows()
    stopSideBySide(false)
    tile([win, ...all.filter(w => w !== win)], screen.getDisplayMatching(win.getBounds()).workArea, Math.ceil(Math.sqrt(all.length)))
    win.focus()
  })
  ipcMain.on('workspace:compare', (event, id: unknown) => {
    const win = owner(event)
    if (pair?.ids.includes(win.id)) { stopSideBySide(); return }
    const other = typeof id === 'number' ? alive(id) : documentWindows().find(w => w !== win)
    if (other && other !== win) startSideBySide(win, other)
  })
  ipcMain.on('workspace:sync', (event, on: unknown) => { const win = owner(event); if (pair?.ids.includes(win.id)) { pair.sync = on === true; announce(pair.ids) } })
  ipcMain.on('workspace:scroll', (event, dx: unknown, dy: unknown) => {
    const win = owner(event)
    if (!pair?.sync || !pair.ids.includes(win.id) || typeof dx !== 'number' || typeof dy !== 'number' || !Number.isFinite(dx) || !Number.isFinite(dy)) return
    alive(pair.ids.find(id => id !== win.id)!)?.webContents.send('workspace:scroll', { dx, dy })
  })
}
