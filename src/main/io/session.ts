import { app, BrowserWindow, clipboard, dialog, ipcMain, type IpcMainInvokeEvent, type IpcMainEvent } from 'electron'
import { basename, dirname, extname, isAbsolute, join, resolve } from 'node:path'
import { readFile, writeFile, rename, unlink, mkdir, readdir } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import type { DirtyQuery, DirtyResponse, DocumentState } from '../../preload/app'

interface Session extends DocumentState { ready: boolean; pending: string[]; bypassClose: boolean; checking: boolean; recoveryPending: string[]; recoverySource?: string }
const sessions = new Map<number, Session>()
const queries = new Map<string, { windowId: number; resolve: (value: DirtyResponse | null) => void }>()
const discardChecks = new Map<number, Promise<boolean>>()
let recentFiles: string[] = []
let onRecentChange = () => {}
const extensions = new Set(['.docx', '.txt', '.md', '.markdown', '.html', '.htm'])
const filters = [{ name: 'Documents', extensions: ['docx', 'txt', 'md', 'markdown', 'html', 'htm'] }, { name: 'Word Document', extensions: ['docx'] }, { name: 'All Files', extensions: ['*'] }]
const recentPath = () => join(app.getPath('userData'), 'recent-files.json')
export const getRecentFiles = () => [...recentFiles]
export const supportedFile = (path: string) => extensions.has(extname(path).toLowerCase())

function owner(event: IpcMainInvokeEvent | IpcMainEvent): BrowserWindow {
  const win = BrowserWindow.fromWebContents(event.sender)
  if (!win || !sessions.has(win.id) || event.senderFrame !== event.sender.mainFrame) throw new Error('Untrusted IPC sender')
  return win
}
function checkedPath(path: unknown, docxOnly = false): string {
  if (typeof path !== 'string' || !isAbsolute(path) || path.includes('\0')) throw new Error('Expected an absolute file path')
  if (docxOnly ? extname(path).toLowerCase() !== '.docx' : !supportedFile(path)) throw new Error('Unsupported file type')
  return resolve(path)
}
async function atomicWrite(path: string, data: Uint8Array | string): Promise<void> {
  const temp = join(dirname(path), `.${basename(path)}.${randomUUID()}.tmp`)
  try { await writeFile(temp, data, { flag: 'wx' }); await rename(temp, path) }
  finally { await unlink(temp).catch(() => {}) }
}
export async function loadRecentFiles(changed: () => void): Promise<void> {
  onRecentChange = changed
  try { const data: unknown = JSON.parse(await readFile(recentPath(), 'utf8')); if (Array.isArray(data)) recentFiles = data.filter((p): p is string => typeof p === 'string' && isAbsolute(p) && supportedFile(p)).slice(0, 12) } catch { /* first launch */ }
}
async function addRecent(path: string) {
  recentFiles = [path, ...recentFiles.filter(p => process.platform === 'win32' ? p.toLowerCase() !== path.toLowerCase() : p !== path)].slice(0, 12)
  app.addRecentDocument(path)
  onRecentChange()
  await mkdir(app.getPath('userData'), { recursive: true })
  await atomicWrite(recentPath(), JSON.stringify(recentFiles)).catch(() => {})
}
export function openInWindow(win: BrowserWindow, path: string): void {
  if (!supportedFile(path)) return
  const state = sessions.get(win.id)
  if (!state) return
  if (win.isMinimized()) win.restore()
  win.show(); win.focus()
  if (state.ready) win.webContents.send('app:open-file', path)
  else state.pending.push(path)
}
export function attachSession(win: BrowserWindow): void {
  sessions.set(win.id, { path: null, dirty: false, ready: false, pending: [], bypassClose: false, checking: false, recoveryPending: [] })
  win.on('close', event => {
    const state = sessions.get(win.id)
    if (!state || state.bypassClose) return
    event.preventDefault()
    if (state.checking) return
    state.checking = true
    void confirmDiscard(win).then(ok => { if (ok && !win.isDestroyed()) { state.bypassClose = true; win.close() } }).finally(() => { state.checking = false })
  })
  win.on('closed', () => {
    if (sessions.get(win.id)?.bypassClose) void clearRecovery(win.id)
    const source = sessions.get(win.id)?.recoverySource
    if (sessions.get(win.id)?.bypassClose && source) void unlink(source).catch(() => {})
    sessions.delete(win.id)
    for (const [id, query] of queries) if (query.windowId === win.id) { queries.delete(id); query.resolve(null) }
  })
}
function askRenderer(win: BrowserWindow, action: DirtyQuery['action']): Promise<DirtyResponse | null> {
  if (win.isDestroyed() || win.webContents.isDestroyed()) return Promise.resolve(null)
  return new Promise(resolve => {
    const id = randomUUID()
    // An async editor validation prompt may be running before a dirty response.
    const timer = setTimeout(() => { queries.delete(id); resolve(null) }, 120000)
    queries.set(id, { windowId: win.id, resolve: value => { clearTimeout(timer); resolve(value) } })
    win.webContents.send('app:dirty-query', { id, action } satisfies DirtyQuery)
  })
}
/** No response is never treated as permission to discard a possibly dirty document. */
export async function confirmDiscard(win: BrowserWindow): Promise<boolean> {
  const pending = discardChecks.get(win.id)
  if (pending) return pending
  const check = checkDiscard(win).finally(() => discardChecks.delete(win.id))
  discardChecks.set(win.id, check)
  return check
}
async function checkDiscard(win: BrowserWindow): Promise<boolean> {
  const state = sessions.get(win.id)
  if (!state) return true
  if (!state.ready && !state.dirty) return true
  const answer = await askRenderer(win, 'query')
  if (!answer) {
    await dialog.showMessageBox(win, { type: 'warning', message: 'Mythra Quill could not check for unsaved changes.', detail: 'Please wait for the document to respond, then try again.', buttons: ['Keep Open'] })
    return false
  }
  if (!answer.dirty) return true
  const { response } = await dialog.showMessageBox(win, { type: 'warning', message: `Save changes to ${state.path ? basename(state.path) : (state.title ?? 'Document1')}?`, detail: 'Your changes will be lost if you do not save them.', buttons: ['Save', "Don’t Save", 'Cancel'], defaultId: 0, cancelId: 2, noLink: true })
  if (response === 2) return false
  if (response === 1) return true
  const result = await askRenderer(win, 'save')
  return result?.saved === true && result.dirty === false
}
export function bypassAllClose(): void { for (const state of sessions.values()) state.bypassClose = true }

export function registerFileIpc(createWindow: () => BrowserWindow): void {
  ipcMain.on('app:document-state', (event, value: DocumentState) => {
    const win = owner(event), state = sessions.get(win.id)
    if (!state || !value || typeof value.dirty !== 'boolean') return
    if (!value.dirty && state.dirty) void clearRecovery(win.id)
    state.path = typeof value.path === 'string' ? value.path : null; state.dirty = value.dirty; state.title = typeof value.title === 'string' ? value.title.slice(0, 200) : undefined
    const title = state.path ? basename(state.path) : (state.title ?? 'Document1')
    win.setTitle(`${state.dirty ? '● ' : ''}${title} — Mythra Quill`)
    if (process.platform === 'darwin') { win.setDocumentEdited(state.dirty); win.setRepresentedFilename(state.path ?? '') }
  })
  ipcMain.on('app:files-ready', event => {
    const win = owner(event), state = sessions.get(win.id)
    if (!state) return
    state.ready = true
    for (const path of state.pending.splice(0)) win.webContents.send('app:open-file', path)
    for (const path of state.recoveryPending.splice(0)) win.webContents.send('app:restore-recovery', path)
  })
  ipcMain.on('app:dirty-response', (event, id: string, response: DirtyResponse) => {
    const win = owner(event), pending = queries.get(id)
    if (pending?.windowId === win.id && response && typeof response.dirty === 'boolean') { queries.delete(id); pending.resolve({ dirty: response.dirty, saved: response.saved === true }) }
  })
  ipcMain.on('app:replace-misspelling', (event, word: unknown) => { const win = owner(event); if (typeof word === 'string' && word.length <= 256) win.webContents.replaceMisspelling(word) })
  ipcMain.on('app:add-to-dictionary', (event, word: unknown) => { const win = owner(event); if (typeof word === 'string' && word.length > 0 && word.length <= 256 && !/[\r\n\0]/.test(word)) win.webContents.session.addWordToSpellCheckerDictionary(word) })
  ipcMain.handle('app:save-recovery', async (event, bytes: unknown) => {
    const win = owner(event)
    if (!(bytes instanceof Uint8Array) || bytes.length > 128 * 1024 * 1024) throw new Error('Invalid recovery snapshot')
    await recoveryWork(win.id, async () => { if (!sessions.get(win.id)?.dirty) return; await mkdir(recoveryDir(), { recursive: true }); await atomicWrite(recoveryPath(win.id), bytes) })
  })
  ipcMain.handle('files:choose-export-format', async event => {
    const { response } = await dialog.showMessageBox(owner(event), { type: 'question', message: 'Export document', detail: 'Choose the format for a copy of this document.', buttons: ['PDF', 'Word (.docx)', 'Markdown', 'Web Page (.html)', 'Plain Text', 'Cancel'], cancelId: 5 })
    return ['pdf', 'docx', 'md', 'html', 'txt'][response] ?? null
  })
  ipcMain.on('app:close', event => owner(event).close())
  ipcMain.handle('app:confirm-replace', event => confirmDiscard(owner(event)))
  ipcMain.handle('app:new-window', event => { owner(event); createWindow() })
  ipcMain.handle('app:read-clipboard', async event => {
    owner(event)
    const out: { html?: string; text?: string; image: string | null } = { image: null }
    for (const item of await clipboard.read()) {
      for (const type of item.types) {
        const value = await item.getType(type)
        if (!(value instanceof Blob)) continue
        if (type === 'text/html' && !out.html) out.html = await value.text()
        else if (type === 'text/plain' && !out.text) out.text = await value.text()
        else if (type.startsWith('image/') && !out.image) out.image = `data:${type};base64,${Buffer.from(await value.arrayBuffer()).toString('base64')}`
      }
    }
    return out
  })
  ipcMain.handle('app:show-error', async (event, message: string) => { await dialog.showMessageBox(owner(event), { type: 'error', message: 'File operation failed', detail: String(message).slice(0, 2000) }) })
  ipcMain.handle('app:print', async event => {
    const win = owner(event)
    await new Promise<void>((resolve, reject) => win.webContents.print({ printBackground: true }, (ok, reason) => ok || reason === 'cancelled' ? resolve() : reject(new Error(reason))))
  })
  ipcMain.handle('files:open-dialog', async event => {
    const result = await dialog.showOpenDialog(owner(event), { properties: ['openFile'], filters })
    return result.canceled ? null : result.filePaths[0] ?? null
  })
  ipcMain.handle('files:read', async (event, path: string) => {
    owner(event); path = checkedPath(path)
    const bytes = new Uint8Array(await readFile(path)); if (dirname(path) !== recoveryDir()) await addRecent(path); return bytes
  })
  const exportTypes: Record<string, { name: string; ext: string }> = {
    docx: { name: 'Word Document', ext: 'docx' }, pdf: { name: 'PDF', ext: 'pdf' }, txt: { name: 'Plain Text', ext: 'txt' },
    md: { name: 'Markdown', ext: 'md' }, html: { name: 'Web Page', ext: 'html' }
  }
  const saveDialog = async (win: BrowserWindow, suggested?: string, kind = 'docx') => {
    const type = exportTypes[kind] ?? exportTypes.docx
    const base = suggested ? suggested.replace(/\.[^.\\/]+$/, '') + '.' + type.ext : join(app.getPath('documents'), `Document1.${type.ext}`)
    const result = await dialog.showSaveDialog(win, { defaultPath: base, filters: [{ name: type.name, extensions: [type.ext] }], properties: ['showOverwriteConfirmation', 'createDirectory'] })
    if (result.canceled || !result.filePath) return null
    return extname(result.filePath) ? result.filePath : `${result.filePath}.${type.ext}`
  }
  ipcMain.handle('files:save-as-dialog', (event, suggested?: string) => saveDialog(owner(event), suggested))
  ipcMain.handle('files:save', async (event, bytes: Uint8Array, path?: string) => {
    const win = owner(event)
    if (!(bytes instanceof Uint8Array)) throw new Error('Expected document bytes')
    const target = path ?? await saveDialog(win)
    if (!target) return null
    const valid = checkedPath(target, true)
    await atomicWrite(valid, bytes); await addRecent(valid); return valid
  })
  /** Export text/bytes as another format (txt, md, html, docx copy). Does not change the document's path. */
  ipcMain.handle('files:export', async (event, kind: string, data: Uint8Array | string, suggested?: string) => {
    if (!Object.hasOwn(exportTypes, kind) || kind === 'pdf') throw new Error('Unsupported export type')
    if (typeof data !== 'string' && !(data instanceof Uint8Array)) throw new Error('Expected export data')
    const target = await saveDialog(owner(event), suggested, kind)
    if (!target) return null
    const valid = checkedPath(target)
    if (extname(valid).toLowerCase() !== '.' + exportTypes[kind].ext) throw new Error('Export extension does not match the selected format')
    await atomicWrite(valid, data); return valid
  })
  /** Export the window's print rendering as PDF (renderer applies print layout CSS first). */
  ipcMain.handle('files:export-pdf', async (event, suggested?: string) => {
    const win = owner(event)
    const target = await saveDialog(win, suggested, 'pdf')
    if (!target) return null
    if (extname(target).toLowerCase() !== '.pdf' || !isAbsolute(target)) throw new Error('Expected a .pdf path')
    const pdf = await win.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true, margins: { top: 0, bottom: 0, left: 0, right: 0 } })
    await atomicWrite(resolve(target), new Uint8Array(pdf)); return target
  })
  ipcMain.handle('files:recent', event => { owner(event); return getRecentFiles() })
}

/** For merge.ts: the trusted window behind an IPC event, its document, and a safe file replace. */
export const senderWindow = (event: IpcMainInvokeEvent): BrowserWindow => owner(event)
export const documentPathOf = (win: BrowserWindow): string | null => sessions.get(win.id)?.path ?? null
export const replaceFile = atomicWrite

const recoveryDir = () => join(app.getPath('userData'), 'recovery')
const recoveryPath = (id: number) => join(recoveryDir(), `${id}.docx`)
const recoveryWrites = new Map<number, Promise<void>>()
function recoveryWork(id: number, work: () => Promise<void>): Promise<void> {
  const pending = (recoveryWrites.get(id) ?? Promise.resolve()).catch(() => {}).then(work)
  recoveryWrites.set(id, pending)
  void pending.finally(() => { if (recoveryWrites.get(id) === pending) recoveryWrites.delete(id) }).catch(() => {})
  return pending
}
async function clearRecovery(id: number): Promise<void> {
  const source = sessions.get(id)?.recoverySource
  await recoveryWork(id, async () => { await unlink(recoveryPath(id)).catch(() => {}); if (source) await unlink(source).catch(() => {}) })
}
/** Move old window ids aside before new windows can write snapshots with the same id. */
export async function findRecoveries(): Promise<string[]> {
  const paths: string[] = []
  for (const name of await readdir(recoveryDir()).catch(() => [] as string[])) if (/\.docx$/i.test(name)) {
    const path = join(recoveryDir(), name), target = join(recoveryDir(), `restore-${randomUUID()}.docx`)
    try { await rename(path, target); paths.push(target) } catch { /* inaccessible snapshot */ }
  }
  if (!paths.length) return []
  const { response } = await dialog.showMessageBox({ type: 'question', message: 'Restore recovered documents?', detail: `Mythra Quill found ${paths.length} document recovery file(s) from an interrupted session. Restored documents open as unsaved copies.`, buttons: ['Restore', 'Keep for Later', 'Discard'], defaultId: 0, cancelId: 1 })
  if (response === 2) { await Promise.all(paths.map(p => unlink(p).catch(() => {}))); return [] }
  return response === 0 ? paths : []
}
export function restoreInWindow(win: BrowserWindow, path: string): void {
  const state = sessions.get(win.id); if (!state) return
  state.recoverySource = path
  if (state.ready) win.webContents.send('app:restore-recovery', path)
  else state.recoveryPending.push(path)
}

