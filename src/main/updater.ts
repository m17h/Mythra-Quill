import { app, BrowserWindow, dialog, ipcMain, type MessageBoxOptions } from 'electron'
import type { AppUpdater } from 'electron-updater'

// Updates come from the GitHub releases named in electron-builder.yml's `publish` (m17h/Mythra-Quill):
// latest.yml (Windows NSIS) and latest-mac.yml (the macOS zips, one per CPU).
// Loaded when first needed (the first check): the launch does not wait for it.
let loading: Promise<AppUpdater> | null = null
const loadUpdater = (): Promise<AppUpdater> => loading ??= import('electron-updater').then(m => {
  const { autoUpdater } = m.default
  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.logger = null
  autoUpdater.on('error', () => { /* reported by the manual check; background failures stay quiet */ })
  autoUpdater.on('update-downloaded', info => { readyVersion = info.version; void promptRestart() })
  return autoUpdater
}).catch(error => { loading = null; throw error })
const FIRST_CHECK = 1_000
const CHECK_EVERY = 4 * 60 * 60 * 1000

let approveQuit: () => Promise<boolean> = async () => true
let readyVersion: string | null = null
let prompting = false

function box(options: MessageBoxOptions) {
  const win = BrowserWindow.getFocusedWindow()
  return win ? dialog.showMessageBox(win, options) : dialog.showMessageBox(options)
}
const message = (err: unknown) => err instanceof Error ? err.message : String(err)
function backgroundCheck(): void { loadUpdater().then(u => u.checkForUpdates()).catch(() => { /* offline or no release yet: try again later */ }) }

/** Downloads updates in the background and offers a restart once one is ready. Installed builds only. */
export function initUpdater(confirmQuit: () => Promise<boolean>): void {
  if (!app.isPackaged) return
  approveQuit = confirmQuit
  setTimeout(backgroundCheck, FIRST_CHECK)
  setInterval(backgroundCheck, CHECK_EVERY)
}

async function promptRestart(): Promise<void> {
  if (prompting || !readyVersion) return
  prompting = true
  try {
    const { response } = await box({
      type: 'info', message: `Mythra Quill ${readyVersion} is ready to install.`,
      detail: 'Restart Mythra Quill to finish updating. If you choose Later, the update installs the next time you quit.',
      buttons: ['Restart Now', 'Later'], defaultId: 0, cancelId: 1, noLink: true
    })
    // Unsaved documents get the usual Save / Don't Save / Cancel prompt first; Cancel keeps the app open.
    if (response === 0 && await approveQuit()) (await loadUpdater()).quitAndInstall(true, true)
  } finally { prompting = false }
}

/** Settings → Updates: the app version and its Check for Updates button. */
export function registerUpdaterIpc(): void {
  const trusted = (event: Electron.IpcMainInvokeEvent) => !!BrowserWindow.fromWebContents(event.sender) && event.senderFrame === event.sender.mainFrame
  ipcMain.handle('app:version', () => app.getVersion())
  ipcMain.handle('app:check-updates', async event => { if (trusted(event)) await checkForUpdatesNow() })
}

/** Help → Check for Updates… (the app menu on macOS) and the Settings button. */
export async function checkForUpdatesNow(): Promise<void> {
  if (!app.isPackaged) { await box({ type: 'info', message: 'Updates are available in the installed app only.', buttons: ['OK'] }); return }
  if (readyVersion) { await promptRestart(); return }
  try {
    const result = await (await loadUpdater()).checkForUpdates()
    if (readyVersion) return // finished downloading while we waited; the restart prompt is already up
    if (result?.isUpdateAvailable) await box({ type: 'info', message: `Mythra Quill ${result.updateInfo.version} is available.`, detail: 'It is downloading now. Mythra Quill will ask you to restart when it is ready.', buttons: ['OK'] })
    else await box({ type: 'info', message: 'Mythra Quill is up to date.', detail: `You have version ${app.getVersion()}.`, buttons: ['OK'] })
  } catch (err) {
    await box({ type: 'warning', message: 'Mythra Quill could not check for updates.', detail: message(err), buttons: ['OK'] })
  }
}
