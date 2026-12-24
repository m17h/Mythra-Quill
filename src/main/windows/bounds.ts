import { app, BrowserWindow, screen } from 'electron'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

const statePath = () => join(app.getPath('userData'), 'window-bounds.json')
export function initialBounds(): { width: number; height: number; x?: number; y?: number } {
  try {
    const b = JSON.parse(readFileSync(statePath(), 'utf8'))
    if (![b.x, b.y, b.width, b.height].every(Number.isFinite)) throw new Error('Invalid bounds')
    const area = screen.getDisplayMatching(b).workArea
    const width = Math.min(Math.max(900, b.width), area.width), height = Math.min(Math.max(600, b.height), area.height)
    // Another window is already there: open a little lower and to the right instead of exactly on top.
    const step = BrowserWindow.getAllWindows().some(w => !w.isDestroyed() && !w.isMaximized() && Math.abs(w.getBounds().x - b.x) < 4 && Math.abs(w.getBounds().y - b.y) < 4) ? 28 : 0
    return { width, height, x: Math.max(area.x, Math.min(b.x + step, area.x + area.width - width)), y: Math.max(area.y, Math.min(b.y + step, area.y + area.height - height)) }
  } catch { return { width: 1400, height: 900 } }
}
/** The last window was maximized when it closed. */
export function openMaximized(): boolean { try { return JSON.parse(readFileSync(statePath(), 'utf8')).maximized === true } catch { return false } }
export function rememberBounds(win: BrowserWindow): void {
  let timer: ReturnType<typeof setTimeout> | undefined
  const persist = () => {
    if (win.isDestroyed()) return
    try { mkdirSync(app.getPath('userData'), { recursive: true }); writeFileSync(statePath(), JSON.stringify({ ...win.getNormalBounds(), maximized: win.isMaximized() })) } catch { /* read-only home must not crash the app */ }
  }
  const schedule = () => { clearTimeout(timer); timer = setTimeout(persist, 300) }
  win.on('resize', schedule); win.on('move', schedule)
  win.on('close', persist)
  win.on('closed', () => clearTimeout(timer))
}
