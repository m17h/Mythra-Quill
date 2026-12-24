import { app, BrowserWindow, session, shell } from 'electron'
import { join, resolve } from 'node:path'
import { registerClaudeIpc } from './claude'
import { registerResultWindowIpc } from './io/resultWindow'
import { attachSession, bypassAllClose, confirmDiscard, loadRecentFiles, openInWindow, registerFileIpc, supportedFile, findRecoveries, restoreInWindow } from './io/session'
import { registerDocumentIpc } from './io/documentIpc'
import { defaultAccelerators, installMenu } from './menu'
import { registerMergeIpc } from './merge'
import { initialBounds, openMaximized, rememberBounds } from './windows/bounds'
import { loadShortcutOverrides, registerWorkspaceIpc, showsStartScreen } from './windows/workspace'
import { migrateLegacyUserData } from './legacyData'
import { initUpdater, registerUpdaterIpc } from './updater'
import appIcon from '../../build/window-icon.png?asset'

const earlyFiles: string[] = []
let bootstrapped = false
let quitting = false
let quitApproved = false
function argvFiles(argv: string[], cwd = process.cwd()): string[] {
  return argv.slice(app.isPackaged ? 1 : 2).filter(a => !a.startsWith('-') && supportedFile(a)).map(a => resolve(cwd, a))
}
function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    ...initialBounds(), minWidth: 900, minHeight: 600, title: 'Document1 \u2014 Mythra Quill', show: false,
    backgroundColor: '#e8e8e8',
    // Window/taskbar icon in development (packaged builds use the executable's icon; macOS uses the bundle).
    ...(process.platform === 'darwin' ? {} : { icon: appIcon }),
    webPreferences: { preload: join(import.meta.dirname, '../preload/index.mjs'), sandbox: false, contextIsolation: true, nodeIntegration: false, spellcheck: true }
  })
  attachSession(win); rememberBounds(win)
  const maximized = openMaximized()
  win.once('ready-to-show', () => { if (maximized) win.maximize(); win.show() })
  win.webContents.on('context-menu', (_event, p) => win.webContents.send('app:context-menu', { misspelledWord: p.misspelledWord, suggestions: p.dictionarySuggestions ?? [], x: p.x, y: p.y, isEditable: p.isEditable, selectionText: p.selectionText }))
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^(https?:|mailto:|tel:)/i.test(url)) void shell.openExternal(url).catch(() => {}); return { action: 'deny' } })
  win.webContents.on('will-navigate', (event, url) => { if (url !== win.webContents.getURL()) event.preventDefault() })
  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void win.loadFile(join(import.meta.dirname, '../renderer/index.html'))
  return win
}
/** Asks each window about unsaved changes; once all agree, windows close without asking again. */
async function approveQuit(): Promise<boolean> {
  try {
    for (const win of BrowserWindow.getAllWindows()) if (!win.isDestroyed() && !await confirmDiscard(win)) return false
  } catch { return false }
  quitApproved = true; bypassAllClose(); return true
}
function openFiles(paths: string[]): void {
  for (const path of paths) {
    if (!bootstrapped) earlyFiles.push(path)
    else openInWindow(createWindow(), path)
  }
}
app.setName('Mythra Quill')
// Renamed from "Quill": bring the old profile's settings, recent files and Claude history along once.
migrateLegacyUserData(app.getPath('userData'), 'Mythra Quill')
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', (_event, argv, cwd) => {
    const paths = argvFiles(argv, cwd)
    if (paths.length) openFiles(paths)
    else { const win = BrowserWindow.getAllWindows()[0]; if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus() } }
  })
  app.on('open-file', (event, path) => { event.preventDefault(); if (supportedFile(path)) openFiles([path]) })
  app.on('before-quit', event => {
    if (quitApproved) return
    event.preventDefault()
    if (quitting) return
    quitting = true
    void approveQuit().then(ok => { if (ok) app.quit() }).finally(() => { quitting = false })
  })
  void app.whenReady().then(async () => {
    // Only the top-level app may request local font enumeration. All other permissions denied.
    session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details) => { callback(String(permission) === 'local-fonts' && !!BrowserWindow.fromWebContents(contents) && details.isMainFrame) })
    session.defaultSession.setPermissionCheckHandler((contents, permission, _origin, details) => String(permission) === 'local-fonts' && details.isMainFrame && !!contents && !!BrowserWindow.fromWebContents(contents))
    if (process.platform !== 'darwin') { const available = session.defaultSession.availableSpellCheckerLanguages; const locale = app.getLocale(); const languages = [locale, 'en-US'].filter((lang, i, list) => available.includes(lang) && list.indexOf(lang) === i); if (languages.length) session.defaultSession.setSpellCheckerLanguages(languages) }
    const recoveries = await findRecoveries()
    registerClaudeIpc()
    registerFileIpc(createWindow)
    registerDocumentIpc()
    registerResultWindowIpc(createWindow)
    registerUpdaterIpc()
    registerMergeIpc(createWindow)
    loadShortcutOverrides()
    registerWorkspaceIpc(() => installMenu(createWindow), defaultAccelerators)
    await loadRecentFiles(() => installMenu(createWindow))
    installMenu(createWindow)
    bootstrapped = true
    const win = createWindow()
    if (!recoveries.length && !earlyFiles.length && !argvFiles(process.argv).length) showsStartScreen(win)
    recoveries.forEach((path, i) => restoreInWindow(i === 0 ? win : createWindow(), path))
    for (const [i, path] of [...argvFiles(process.argv), ...earlyFiles.splice(0)].entries()) openInWindow(i === 0 && !recoveries.length ? win : createWindow(), path)
    app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) showsStartScreen(createWindow()) })
    initUpdater(approveQuit)
  })
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
}


