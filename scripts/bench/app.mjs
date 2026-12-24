/** Launches the built app with its own throwaway profile and talks to it over the DevTools protocol. */
import { spawn, execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { rmSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

const electron = createRequire(import.meta.url)('electron')
export const sleep = ms => new Promise(r => setTimeout(r, ms))
const freePort = () => new Promise((resolve, reject) => { const s = createServer(); s.once('error', reject); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)) }) })

/** Runs inside the page: helpers the benchmark calls through `evaluate`. */
function pageHelpers() {
  const plugin = key => window.__quillView.state[`${key}$`]
  const b = window.__bench = { passes: [], latencies: [], waiting: null }
  // The paginator publishes the length of every pass here; collect them all.
  let last = window.__quillPaginationMs
  Object.defineProperty(window, '__quillPaginationMs', { configurable: true, get: () => last, set: v => { last = v; b.passes.push(v) } })
  const afterPaint = fn => requestAnimationFrame(() => { const c = new MessageChannel(); c.port1.onmessage = fn; c.port2.postMessage(0) })
  window.addEventListener('keydown', e => {
    const t = e.timeStamp
    afterPaint(() => { b.latencies.push(performance.now() - t); b.waiting?.(); b.waiting = null })
  }, true)
  b.painted = count => b.latencies.length > count ? Promise.resolve() : new Promise(r => { b.waiting = r })
  /** Resolves when pagination has run and page starts did not change for `quiet` ms (value: when they last did). */
  b.settled = (quiet = 700) => new Promise((resolve, reject) => {
    let pages = '', passes = b.passes.length, since = performance.now()
    const begin = since
    const t = setInterval(() => {
      const now = plugin('quill:pagination')
      if (performance.now() - begin > 90000) { clearInterval(t); reject(new Error(now?.plan ? 'Pages keep moving' : 'Pagination produced no pages')) }
      const key = now?.plan ? now.pages.map(p => p.startPos).join() : ''
      // Passes that change nothing still count as "busy", but only for 3 s: some builds never go idle.
      if (key !== pages || (b.passes.length !== passes && performance.now() - since < 3000)) { if (key !== pages) since = performance.now(); pages = key; passes = b.passes.length; b.lastPass = performance.now() }
      else if (key && performance.now() - Math.max(since, b.lastPass ?? 0) > quiet) { clearInterval(t); resolve(Math.max(since, b.lastPass ?? 0)) }
      else if (key && performance.now() - since > 3000 + quiet) { clearInterval(t); resolve(since) }
    }, 20)
  })
  /** Pagination passes during `ms` of doing nothing (should be 0). */
  b.idlePasses = async (ms = 2000) => { const n = b.passes.length; await new Promise(r => setTimeout(r, ms)); return b.passes.length - n }
  /** Open a file through the app's own command; resolves with ms until it is visible and until it is paginated. */
  b.open = path => new Promise(resolve => {
    const before = window.__quillView.state.doc, start = performance.now()
    window.dispatchEvent(new CustomEvent('quill:command', { detail: { id: 'file.open', arg: path } }))
    const t = setInterval(() => {
      if (window.__quillView.state.doc === before) return
      clearInterval(t)
      afterPaint(() => { const visible = performance.now() - start; void b.settled().then(at => resolve({ visible, settled: at - start })) })
    }, 4)
  })
  /** Cursor in the middle of the body paragraph closest to `fraction` of the document. */
  b.place = fraction => {
    const { state } = window.__quillView
    const want = state.doc.content.size * fraction
    let best = null
    state.doc.descendants((n, pos, parent) => {
      if (n.type.name !== 'paragraph') return true
      if (parent.type.name === 'section' && n.textContent.length > 150 && (!best || Math.abs(pos - want) < Math.abs(best.pos - want))) best = { pos, node: n }
      return false
    })
    const at = best.pos + 1 + Math.floor(best.node.content.size / 2)
    window.__quillView.dispatch(state.tr.setSelection(state.selection.constructor.near(state.doc.resolve(at))).scrollIntoView())
    window.__quillView.focus()
    return at
  }
  /** Everything the page plan decides, for comparing two builds. */
  b.layout = () => {
    const p = plugin('quill:pagination')
    const r = n => typeof n === 'number' ? Math.round(n * 10) / 10 : n
    return {
      pages: p.pages.map(x => [x.startPos, x.section, x.number, x.variant, r(x.topZone), r(x.bottomZone), r(x.vTop), r(x.notesHeight), x.notes.length]),
      breaks: p.plan.breaks.map(x => [x.kind, x.pos, x.pageBefore, x.pageAfter, r(x.fill), r(x.height)]),
      size: window.__quillView.state.doc.content.size
    }
  }
  /** The rendered document without the ids that differ on every run. */
  b.html = () => window.__quillView.dom.innerHTML.replace(/\b(p|t|s|toc|fn|n|c)-[0-9a-z]{9,}\b/g, '$1')
}

/** Start the app. A profile that the previous instance has not released yet makes it exit at once: try again. */
export async function launch(options, tries = 5) {
  try { return await launchOnce(options) } catch (error) {
    if (!error.early || tries <= 1) throw error
    await sleep(1000)
    return launch(options, tries - 1)
  }
}

async function launchOnce({ app, profile, args = [], keepProfile = false }) {
  if (!keepProfile) rmSync(profile, { recursive: true, force: true })
  mkdirSync(profile, { recursive: true })
  const port = await freePort()
  const started = Date.now()
  const child = spawn(electron, [app, `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-background-timer-throttling', ...args], { stdio: 'ignore' })
  let exited = false
  child.once('exit', () => { exited = true })
  let target = null
  for (const end = Date.now() + 60000; !target;) {
    if (exited) throw Object.assign(new Error('The app exited before its window opened.'), { early: true })
    if (Date.now() > end) throw new Error('The app window did not open within 60 s.')
    try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page' && t.url.includes('index.html')) } catch { /* not listening yet */ }
    if (!target) await sleep(10)
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = () => reject(new Error('DevTools connection failed')) })
  /** The caller may set `onEvent` to receive DevTools events (tracing). */
  const page = { onEvent: null }
  let seq = 0
  const pending = new Map()
  ws.onmessage = e => { const m = JSON.parse(e.data); const p = pending.get(m.id); if (!p) { page.onEvent?.(m); return } pending.delete(m.id); if (m.error) p.reject(new Error(m.error.message)); else p.resolve(m.result) }
  ws.onclose = () => { for (const p of pending.values()) p.reject(new Error('The app closed the connection')); pending.clear() }
  const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })) })
  const evaluate = async expression => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
    return r.result.value
  }
  while (!await evaluate('!!window.__quillView && window.__quillPaginationMs !== undefined')) await sleep(5)
  const ready = Date.now() - started
  const firstPaint = await evaluate("(async () => { for (;;) { const e = performance.getEntriesByName('first-contentful-paint')[0]; if (e) return performance.timeOrigin + e.startTime; await new Promise(r => setTimeout(r, 5)) } })()") - started
  await send('Performance.enable')
  await send('Emulation.setFocusEmulationEnabled', { enabled: true })
  await evaluate(`(${pageHelpers})()`)
  const metrics = async () => Object.fromEntries((await send('Performance.getMetrics')).metrics.map(m => [m.name, m.value]))
  return Object.assign(page, {
    send, evaluate, metrics, ready, firstPaint,
    /** Private memory of every process of this instance, in MB. */
    processMemory() {
      try {
        if (process.platform === 'win32') {
          const out = execFileSync('powershell', ['-NoProfile', '-Command', `$ids=@(${child.pid}); $all=Get-CimInstance Win32_Process -Filter "Name='electron.exe'"; $n=0; while($n -ne $ids.Count){$n=$ids.Count; $ids+=@($all | Where-Object {$ids -contains $_.ParentProcessId -and $ids -notcontains $_.ProcessId} | ForEach-Object {$_.ProcessId})}; ($all | Where-Object {$ids -contains $_.ProcessId} | Measure-Object PrivatePageCount -Sum).Sum`], { encoding: 'utf8' })
          return Number(out.trim()) / 1048576
        }
        const rows = execFileSync('ps', ['-axo', 'pid=,ppid=,rss='], { encoding: 'utf8' }).trim().split('\n').map(l => l.trim().split(/\s+/).map(Number))
        const ids = new Set([child.pid])
        for (let n = 0; n !== ids.size;) { n = ids.size; for (const [pid, ppid] of rows) if (ids.has(ppid)) ids.add(pid) }
        return rows.filter(r => ids.has(r[0])).reduce((sum, r) => sum + r[2], 0) / 1024
      } catch { return NaN }
    },
    /** Ends only this instance. The document is usually dirty, so the window is not asked to close. */
    async close() {
      ws.close()
      if (!exited) {
        const gone = new Promise(r => child.once('exit', r))
        if (process.platform === 'win32') { try { execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }) } catch { child.kill() } } else child.kill('SIGKILL')
        await Promise.race([gone, sleep(5000)])
      }
      await sleep(200)
      if (!keepProfile) { try { rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }) } catch { /* removed on the next run */ } }
    }
  })
}
