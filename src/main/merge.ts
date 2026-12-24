/**
 * Mail merge files and output. The window never names a path: people choose the list and the folder in system
 * dialogs, and the main process keeps both per window. PDFs and printing use a hidden window (the "press")
 * that lays out one document after another, so the window being worked in stays free.
 */
import { app, BrowserWindow, dialog, ipcMain, shell, type IpcMainInvokeEvent } from 'electron'
import { basename, extname, join } from 'node:path'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { documentPathOf, replaceFile, senderWindow } from './io/session'
import type { MergeFile, MergeSourceInfo, PressJob } from '../preload/merge'

const MAX_LIST_BYTES = 200 * 1024 * 1024
const LAYOUT_TIMEOUT = 10 * 60_000
interface Source { path: string; sheet: string | null; kind: string }
interface Job { source: string | null; folder: string | null; press: Press | null }
const jobs = new Map<number, Job>()
/** Merged documents waiting for the new window that will show them. */
const handover = new Map<number, { doc: string; title: string }>()

function jobOf(win: BrowserWindow): Job {
  let job = jobs.get(win.id)
  if (!job) {
    const id = win.id
    jobs.set(id, job = { source: null, folder: null, press: null })
    win.once('closed', () => { jobs.get(id)?.press?.close(); jobs.delete(id) })
  }
  return job
}

/** A usable file name on Windows and macOS; the extension is added by the caller. */
export function safeFileName(name: string): string {
  // eslint-disable-next-line no-control-regex
  const clean = basename(name.replace(/[\u0000-\u001f<>:"/\\|?*]+/g, ' ')).replace(/\s+/g, ' ').trim().slice(0, 150).replace(/[. ]+$/, '')
  return !clean || /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(clean) ? `Document ${clean}`.trim() : clean
}
/** Never overwrites: a name that exists gets (2), (3)... Returns the name used. */
export async function writeNew(folder: string, name: string, ext: string, data: Uint8Array): Promise<string> {
  const base = safeFileName(name)
  for (let n = 1; ; n++) {
    const file = `${base}${n > 1 ? ` (${n})` : ''}.${ext}`
    try { await writeFile(join(folder, file), data, { flag: 'wx' }); return file } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EEXIST' || n > 100_000) throw e }
  }
}

// ----- the list used with a document, remembered on this computer (never inside the document) -----
const sourcesPath = () => join(app.getPath('userData'), 'merge-sources.json')
const keyOf = (path: string) => process.platform === 'win32' ? path.toLowerCase() : path
async function readSources(): Promise<Record<string, Source>> {
  try { const v: unknown = JSON.parse(await readFile(sourcesPath(), 'utf8')); return v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, Source> : {} } catch { return {} }
}
let sourceWrites = Promise.resolve()
function rememberSource(doc: string, source: Source | null): Promise<void> {
  const work = async () => {
    const all = await readSources()
    delete all[keyOf(doc)]
    if (source) all[keyOf(doc)] = source
    await mkdir(app.getPath('userData'), { recursive: true })
    await replaceFile(sourcesPath(), JSON.stringify(Object.fromEntries(Object.entries(all).slice(-300)), null, 1))
  }
  return sourceWrites = sourceWrites.then(work, work)
}
async function remembered(win: BrowserWindow): Promise<Source | null> {
  const doc = documentPathOf(win)
  const s = doc ? (await readSources())[keyOf(doc)] : null
  return s && typeof s.path === 'string' ? s : null
}
async function readList(path: string): Promise<MergeFile> {
  if ((await stat(path)).size > MAX_LIST_BYTES) throw new Error('This file is too large for a recipient list (more than 200 MB).')
  return { name: basename(path), bytes: new Uint8Array(await readFile(path)) }
}

/** The hidden window that lays out documents for PDF and print. */
class Press {
  private win: BrowserWindow
  private loaded: Promise<void>
  private waiting: { id: string; done: (error?: string) => void } | null = null
  constructor() {
    this.win = new BrowserWindow({
      show: false, width: 1200, height: 900, skipTaskbar: true,
      webPreferences: { preload: join(import.meta.dirname, '../preload/index.mjs'), sandbox: false, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false }
    })
    const { webContents } = this.win
    webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    webContents.on('will-navigate', e => e.preventDefault())
    webContents.on('render-process-gone', () => this.waiting?.done('The page layout stopped working.'))
    this.loaded = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('The page layout could not start.')), 60_000)
      webContents.ipc.once('merge:press-ready', () => { clearTimeout(timer); resolve() })
    })
    this.loaded.catch(() => {})
    webContents.ipc.on('merge:press-done', (_e, id: unknown, error: unknown) => { if (this.waiting?.id === id) this.waiting?.done(typeof error === 'string' ? error : undefined) })
    this.win.on('closed', () => this.waiting?.done('The merge was cancelled.'))
    if (process.env.ELECTRON_RENDERER_URL) void this.win.loadURL(`${process.env.ELECTRON_RENDERER_URL}?press=1`)
    else void this.win.loadFile(join(import.meta.dirname, '../renderer/index.html'), { query: { press: '1' } })
  }
  private async layOut(doc: string): Promise<void> {
    await this.loaded
    await new Promise<void>((resolve, reject) => {
      const id = randomUUID(), timer = setTimeout(() => finish('Laying out the document took too long.'), LAYOUT_TIMEOUT)
      const finish = (error?: string) => { clearTimeout(timer); this.waiting = null; if (error) reject(new Error(error)); else resolve() }
      this.waiting = { id, done: finish }
      if (this.win.isDestroyed()) finish('The merge was cancelled.')
      else this.win.webContents.send('merge:press-job', { id, doc } satisfies PressJob)
    })
  }
  async pdf(doc: string): Promise<Uint8Array> {
    await this.layOut(doc)
    return new Uint8Array(await this.win.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true, margins: { top: 0, bottom: 0, left: 0, right: 0 } }))
  }
  async print(doc: string): Promise<boolean> {
    await this.layOut(doc)
    return new Promise((resolve, reject) => this.win.webContents.print({ printBackground: true }, (ok, reason) => ok ? resolve(true) : /cancel/i.test(reason) ? resolve(false) : reject(new Error(reason))))
  }
  close(): void { if (!this.win.isDestroyed()) this.win.destroy() }
}

export function registerMergeIpc(createWindow: () => BrowserWindow): void {
  const handle = <A extends unknown[], R>(channel: string, run: (win: BrowserWindow, job: Job, ...args: A) => R | Promise<R>) =>
    ipcMain.handle(channel, (event: IpcMainInvokeEvent, ...args: unknown[]) => { const win = senderWindow(event); return run(win, jobOf(win), ...args as A) })
  const text = (v: unknown, max: number): string => { if (typeof v !== 'string' || v.length > max) throw new Error('Invalid text'); return v }
  const documentText = (v: unknown): string => text(v, 512 * 1024 * 1024)

  handle('merge:choose-data', async (win, job): Promise<MergeFile | null> => {
    const r = await dialog.showOpenDialog(win, { title: 'Select Data Source', buttonLabel: 'Use List', properties: ['openFile'], filters: [{ name: 'Recipient Lists', extensions: ['csv', 'tsv', 'tab', 'txt', 'xlsx', 'xlsm', 'json'] }, { name: 'All Files', extensions: ['*'] }] })
    if (r.canceled || !r.filePaths[0]) return null
    const file = await readList(r.filePaths[0])
    job.source = r.filePaths[0]
    return file
  })
  handle('merge:remembered', async (win): Promise<MergeSourceInfo | null> => { const s = await remembered(win); return s && { name: basename(s.path), sheet: s.sheet ?? null, kind: s.kind, missing: !existsSync(s.path) } })
  handle('merge:reconnect', async (win, job): Promise<MergeFile | null> => {
    const s = await remembered(win)
    if (!s) return null
    if (!existsSync(s.path)) throw new Error(`The recipient list ${basename(s.path)} was moved or deleted. Choose it again with Select Recipients.`)
    const file = await readList(s.path)
    job.source = s.path
    return file
  })
  handle('merge:remember', async (win, job, info: { sheet?: unknown; kind?: unknown } | null) => {
    const doc = documentPathOf(win)
    if (!doc) return
    if (!info) { if (await remembered(win)) await rememberSource(doc, null) }
    else if (job.source) await rememberSource(doc, { path: job.source, sheet: typeof info.sheet === 'string' ? info.sheet.slice(0, 200) : null, kind: String(info.kind ?? 'letters').slice(0, 20) })
  })
  handle('merge:save-list', async (win, job, csv: unknown, suggested: unknown): Promise<string | null> => {
    const data = text(csv, MAX_LIST_BYTES)
    const r = await dialog.showSaveDialog(win, { title: 'Save Recipient List', defaultPath: join(app.getPath('documents'), `${safeFileName(text(suggested, 500))}.csv`), filters: [{ name: 'CSV (comma delimited)', extensions: ['csv'] }], properties: ['showOverwriteConfirmation', 'createDirectory'] })
    if (r.canceled || !r.filePath) return null
    const path = extname(r.filePath).toLowerCase() === '.csv' ? r.filePath : `${r.filePath}.csv`
    if (path !== r.filePath && existsSync(path)) throw new Error(`${basename(path)} already exists. Choose another name.`)
    await replaceFile(path, data)
    job.source = path
    return basename(path)
  })
  handle('merge:choose-folder', async (win, job): Promise<string | null> => {
    const r = await dialog.showOpenDialog(win, { title: 'Save Merged Documents In', buttonLabel: 'Choose Folder', properties: ['openDirectory', 'createDirectory'] })
    if (r.canceled || !r.filePaths[0]) return null
    return job.folder = r.filePaths[0]
  })
  const folderOf = (job: Job): string => { if (!job.folder) throw new Error('Choose a folder first.'); return job.folder }
  handle('merge:write', (_win, job, name: unknown, bytes: unknown) => { if (!(bytes instanceof Uint8Array)) throw new Error('Expected document bytes'); return writeNew(folderOf(job), text(name, 1000), 'docx', bytes) })
  handle('merge:write-pdf', async (_win, job, name: unknown, doc: unknown) => { const folder = folderOf(job); return writeNew(folder, text(name, 1000), 'pdf', await (job.press ??= new Press()).pdf(documentText(doc))) })
  handle('merge:open-folder', async (_win, job) => { const error = await shell.openPath(folderOf(job)); if (error) throw new Error(error) })
  handle('merge:print', async (_win, job, doc: unknown) => { const press = job.press ??= new Press(); try { return await press.print(documentText(doc)) } finally { press.close(); if (job.press === press) job.press = null } })
  handle('merge:end', (_win, job) => { job.press?.close(); job.press = null })
  handle('merge:open-document', (_win, _job, doc: unknown, title: unknown) => {
    const value = { doc: documentText(doc), title: text(title, 200) }, win = createWindow(), id = win.id
    handover.set(id, value)
    win.once('closed', () => handover.delete(id))
  })
  handle('merge:take-document', win => { const v = handover.get(win.id) ?? null; handover.delete(win.id); return v })
}
