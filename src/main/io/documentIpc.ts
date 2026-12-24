/** IPC for opening, saving and exporting files, passwords, version history and My Templates. */
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { basename, dirname, extname, isAbsolute, join, resolve } from 'node:path'
import { mkdir } from 'node:fs/promises'
import type { PdfOptions, SaveFormat, SaveOptions } from '../../shared/files'
import { atomicWrite, explain } from './disk'
import { Protection } from './encryption'
import { pageRanges, withInfo } from './pdf'
import { addRecent, checkedPath, clearRecovery, getRecentFiles, isRecoveryFile, owner, removeRecent } from './session'
import { documents, protections, templates } from './stores'

const TYPES: Record<string, { name: string; ext: string }> = {
  docx: { name: 'Word Document', ext: 'docx' }, dotx: { name: 'Word Template', ext: 'dotx' }, rtf: { name: 'Rich Text Format', ext: 'rtf' }, odt: { name: 'OpenDocument Text', ext: 'odt' },
  pdf: { name: 'PDF', ext: 'pdf' }, txt: { name: 'Plain Text', ext: 'txt' }, md: { name: 'Markdown', ext: 'md' }, html: { name: 'Web Page', ext: 'html' }, epub: { name: 'EPUB Book', ext: 'epub' }, png: { name: 'PNG Picture', ext: 'png' },
  bib: { name: 'BibTeX', ext: 'bib' }, ris: { name: 'RIS', ext: 'ris' }
}
const SAVE: SaveFormat[] = ['docx', 'dotx', 'rtf', 'odt']
const OPEN_FILTERS = [
  { name: 'All Documents', extensions: ['docx', 'docm', 'dotx', 'dotm', 'doc', 'rtf', 'odt', 'ott', 'txt', 'md', 'markdown', 'html', 'htm', 'pages'] },
  { name: 'Word Documents', extensions: ['docx', 'docm'] }, { name: 'Word Templates', extensions: ['dotx', 'dotm'] }, { name: 'Rich Text Format', extensions: ['rtf'] }, { name: 'OpenDocument Text', extensions: ['odt', 'ott'] },
  { name: 'Text and Markdown', extensions: ['txt', 'md', 'markdown'] }, { name: 'Web Pages', extensions: ['html', 'htm'] }, { name: 'All Files', extensions: ['*'] }
]
const bytesOf = (value: unknown): Uint8Array => { if (!(value instanceof Uint8Array)) throw new Error('Expected document bytes'); return value }
const text = (value: unknown, max = 500): string => typeof value === 'string' ? value.slice(0, max) : ''

/** Ask where to save. `kinds` are the file types offered, the first one chosen. */
async function askSave(win: BrowserWindow, kinds: string[], suggested?: string, title?: string): Promise<string | null> {
  const types = kinds.map(k => TYPES[k]), first = types[0]
  const name = (suggested ? suggested.replace(/\.[^.\\/]+$/, '') : 'Document1') + '.' + first.ext
  const result = await dialog.showSaveDialog(win, { ...(title ? { title } : {}), defaultPath: suggested && isAbsolute(suggested) ? name : join(app.getPath('documents'), basename(name)), filters: types.map(t => ({ name: t.name, extensions: [t.ext] })), properties: ['showOverwriteConfirmation', 'createDirectory'] })
  if (result.canceled || !result.filePath) return null
  return types.some(t => extname(result.filePath).toLowerCase() === '.' + t.ext) ? result.filePath : `${result.filePath}.${first.ext}`
}

export function registerDocumentIpc(): void {
  // ----- open -----
  ipcMain.handle('files:open-dialog', async event => {
    const result = await dialog.showOpenDialog(owner(event), { properties: ['openFile'], filters: OPEN_FILTERS })
    return result.canceled ? null : result.filePaths[0] ?? null
  })
  ipcMain.handle('files:open', async (event, path: unknown, password?: unknown) => {
    const win = owner(event), valid = checkedPath(path)
    try {
      const result = await documents().open(win.id, valid, typeof password === 'string' ? password : undefined)
      if (result.status === 'ok' && !isRecoveryFile(valid) && dirname(valid) !== templates().dir) await addRecent(valid)
      return result
    } catch (e) { if (/was not found/.test((e as Error).message)) await removeRecent(valid); throw e }
  })
  ipcMain.handle('files:recent', event => { owner(event); return getRecentFiles() })

  // ----- save -----
  ipcMain.handle('files:save-as-dialog', (event, suggested?: string, format?: SaveFormat) => {
    const first = SAVE.includes(format as SaveFormat) ? format! : 'docx'
    return askSave(owner(event), [first, ...SAVE.filter(f => f !== first)], suggested)
  })
  ipcMain.handle('files:save', async (event, bytes: unknown, path: unknown, options?: SaveOptions) => {
    const win = owner(event), valid = checkedPath(path, SAVE)
    const result = await documents().save(win.id, valid, bytesOf(bytes), options ?? {})
    if (result.status === 'saved' && !options?.auto) await addRecent(valid)
    return result
  })
  /** Export text/bytes as another format. Does not change the document's path. */
  ipcMain.handle('files:export', async (event, kind: string, data: unknown, suggested?: string, protection?: string | null) => {
    const win = owner(event)
    if (!Object.hasOwn(TYPES, kind) || kind === 'pdf' || kind === 'png') throw new Error('Unsupported export type')
    if (typeof data !== 'string' && !(data instanceof Uint8Array)) throw new Error('Expected export data')
    const target = await askSave(win, [kind], suggested)
    if (!target) return null
    if (!isAbsolute(target) || extname(target).toLowerCase() !== '.' + TYPES[kind].ext) throw new Error('Export extension does not match the selected format')
    // A Word copy of a protected document keeps its password.
    const held = kind === 'docx' || kind === 'dotx' ? protections.get(win.id, protection) : null
    try { await atomicWrite(resolve(target), held && typeof data !== 'string' ? await held.encrypt(data) : data as string | Uint8Array) } catch (e) { throw explain(e, target, 'save') }
    return resolve(target)
  })
  /** Export the window's print rendering as PDF (the renderer applies the print layout first). */
  ipcMain.handle('files:choose-pdf', (event, suggested?: string) => askSave(owner(event), ['pdf'], suggested))
  ipcMain.handle('files:write-pdf', async (event, target: unknown, options: PdfOptions = {}, pageCount?: number) => {
    const win = owner(event)
    if (typeof target !== 'string' || !isAbsolute(target) || extname(target).toLowerCase() !== '.pdf') throw new Error('Expected a .pdf path')
    const ranges = pageRanges(options.pages, typeof pageCount === 'number' && pageCount > 0 ? pageCount : undefined)
    const pdf = await win.webContents.printToPDF({
      printBackground: true, preferCSSPageSize: true, margins: { top: 0, bottom: 0, left: 0, right: 0 },
      generateTaggedPDF: options.tagged !== false, generateDocumentOutline: options.bookmarks !== false, ...(ranges ? { pageRanges: ranges } : {})
    })
    const info = options.info && { title: text(options.info.title), author: text(options.info.author), subject: text(options.info.subject, 2000), keywords: text(options.info.keywords, 2000) }
    try { await atomicWrite(resolve(target), info ? withInfo(new Uint8Array(pdf), info) : new Uint8Array(pdf)) } catch (e) { throw explain(e, target, 'save') }
    if (options.open) await shell.openPath(resolve(target))
    return resolve(target)
  })

  // ----- passwords -----
  ipcMain.handle('files:set-password', async (event, password: unknown) => {
    const win = owner(event)
    if (typeof password !== 'string' || !password.length || password.length > 255) throw new Error('Type a password of up to 255 characters.')
    // Copies made for crash recovery before the password was set are readable: remove them.
    await clearRecovery(win.id)
    return protections.add(win.id, new Protection(password))
  })

  // ----- version history -----
  ipcMain.handle('files:versions', (event, path: unknown) => { owner(event); return documents().versions.list(checkedPath(path)) })
  ipcMain.handle('files:version-read', async (event, path: unknown, id: unknown, token?: string | null, password?: unknown) => {
    const win = owner(event), valid = checkedPath(path), store = documents(), v = await store.versions.read(valid, String(id))
    return store.unlock(win.id, `${valid.replace(/\.[^.\\/]+$/, '')}.${v.format}`, v.bytes, typeof password === 'string' ? password : undefined, token)
  })
  /** A copy of unsaved work, at most every ten minutes unless `kind` says it is about to be replaced. */
  ipcMain.handle('files:version-add', async (event, path: unknown, bytes: unknown, protection?: string | null, kind?: string) => {
    const win = owner(event), valid = checkedPath(path, SAVE), store = documents(), held = protections.get(win.id, protection)
    if (kind !== 'before' && Date.now() - await store.versions.latest(valid) < 10 * 60 * 1000) return false
    return store.versions.add(valid, bytesOf(bytes), kind === 'before' ? 'before' : 'auto', 'docx', held)
  })
  ipcMain.handle('files:version-remove', (event, path: unknown, id?: unknown) => { owner(event); return documents().versions.remove(checkedPath(path), typeof id === 'string' ? id : undefined) })

  // ----- My Templates -----
  ipcMain.handle('files:templates', event => { owner(event); return templates().list() })
  ipcMain.handle('files:template-save', async (event, name: unknown, bytes: unknown, replace?: unknown, protection?: string | null) => {
    const win = owner(event), folder = templates(), label = text(name, 200), held = protections.get(win.id, protection)
    if (replace !== true && await folder.exists(label)) return null
    return folder.save(label, held ? await held.encrypt(bytesOf(bytes)) : bytesOf(bytes))
  })
  ipcMain.handle('files:template-remove', (event, path: unknown) => { owner(event); return shell.trashItem(templates().check(String(path))) })
  ipcMain.handle('files:templates-folder', async event => { owner(event); await mkdir(templates().dir, { recursive: true }); const error = await shell.openPath(templates().dir); if (error) throw new Error(error) })

  setTimeout(() => { void documents().versions.sweep().catch(() => {}) }, 30000).unref?.()
}
