/** Opens a document made by the app (Compare, Combine) as a new, unsaved document in its own window. */
import { app, BrowserWindow, ipcMain } from 'electron'
import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { assertTrustedSender } from '../claude/trusted'
import { getRecentFiles, openDocumentPaths, owner, restoreInWindow } from './session'
import { documents, protections } from './stores'

const MAX_BYTES = 128 * 1024 * 1024, MAX_INFO = 100_000
/** What the new window should show about its document, by webContents id; handed over once. */
const infos = new Map<number, string>()

export function registerResultWindowIpc(createWindow: () => BrowserWindow): void {
  ipcMain.handle('app:open-result', async (event, bytes: unknown, info: unknown, protection?: unknown) => {
    assertTrustedSender(event)
    const held = protections.get(owner(event).id, protection)
    if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > MAX_BYTES) throw new Error('Invalid document')
    if (typeof info !== 'string' || info.length > MAX_INFO) throw new Error('Invalid document details')
    // The recovery folder keeps the result safe until it is saved or closed, as for any unsaved document.
    const folder = join(app.getPath('userData'), 'recovery'), path = join(folder, `restore-${randomUUID()}.docx`)
    await mkdir(folder, { recursive: true }); await writeFile(path, held ? await held.encrypt(bytes) : bytes, { flag: 'wx' })
    // The result of a protected document is protected with the same password from the start.
    if (held) documents().offer(path, held)
    const win = createWindow(), id = win.webContents.id
    infos.set(id, info); win.once('closed', () => { infos.delete(id); documents().withdraw(path) })
    restoreInWindow(win, path)
  })
  ipcMain.handle('app:result-info', event => { assertTrustedSender(event); const info = infos.get(event.sender.id) ?? null; infos.delete(event.sender.id); return info })
  /** Documents to offer: saved files open in other windows, then recent files. */
  ipcMain.handle('app:documents', event => {
    assertTrustedSender(event)
    const open = openDocumentPaths(BrowserWindow.fromWebContents(event.sender)?.id)
    return { open, recent: getRecentFiles().filter(p => !open.includes(p)) }
  })
}
