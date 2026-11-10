/* Run with: node_modules/electron/dist/electron.exe build/native-smoke.cjs
 * Isolated profile, hidden windows, bounded lifetime; never touches the real recovery/session data.
 */
const { app } = require('electron')
const { mkdtempSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const { pathToFileURL } = require('node:url')
const profile = mkdtempSync(join(tmpdir(), 'quill-native-smoke-'))
app.setPath('userData', profile)
const errors = [], loaded = new Set()
const fail = message => { errors.push(String(message)); process.stderr.write('[smoke:error] ' + message + '\n') }
process.on('uncaughtException', e => fail(e.stack ?? e))
process.on('unhandledRejection', e => fail(e?.stack ?? e))
app.on('browser-window-created', (_event, win) => {
  win.show = () => {} // No interactive windows are needed for a startup smoke.
  const contents = win.webContents
  contents.on('preload-error', (_event, path, error) => fail(`preload ${path}: ${error.stack ?? error}`))
  contents.on('render-process-gone', (_event, details) => fail(`renderer exited: ${JSON.stringify(details)}`))
  contents.on('did-fail-load', (_event, code, message) => { if (code !== -3) fail(`load ${code}: ${message}`) })
  contents.on('console-message', details => {
    const { message, level } = details
    if (level === 'error' || level === 3) fail(`renderer: ${message}`)
  })
  contents.once('did-finish-load', async () => {
    try {
      const state = await contents.executeJavaScript('({ root: !!document.getElementById("root")?.children.length, bridge: !!window.api?.files, title: document.title })')
      if (!state.root || !state.bridge) fail(`renderer initialization failed: ${JSON.stringify(state)}`)
      else { loaded.add(contents.id); process.stdout.write('[smoke:loaded] ' + JSON.stringify(state) + '\n') }
    } catch (e) { fail(e.stack ?? e) }
  })
})
const timeout = setTimeout(() => {
  if (!loaded.size) fail('No initialized renderer within 15 seconds')
  process.stdout.write(`[smoke:complete] loaded=${loaded.size} errors=${errors.length}\n`)
  app.exit(errors.length ? 1 : 0)
}, 15000)
app.on('quit', () => {
  clearTimeout(timeout)
  // Only delete the literal temporary directory returned by mkdtempSync above.
  if (resolve(profile).startsWith(resolve(tmpdir()) + require('node:path').sep) && /quill-native-smoke-/.test(profile)) {
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 3 }) } catch {}
  }
})
import(pathToFileURL(resolve(__dirname, '../out/main/index.js')).href).catch(fail)
