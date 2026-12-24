/** `npm run bench`: see README.md in this folder. */
import { existsSync, mkdirSync, writeFileSync, copyFileSync, statSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { generateDocx } from './generate.mjs'
import { launch, sleep } from './app.mjs'

const { values: opt } = parseArgs({ options: {
  pages: { type: 'string', default: '10,100,400' },
  app: { type: 'string', default: '.' },
  keys: { type: 'string', default: '60' },
  starts: { type: 'string', default: '5' },
  json: { type: 'string' },
  layout: { type: 'string' },
  profile: { type: 'string' },
  only: { type: 'string' }
} })
const work = resolve('.tmp/bench')
mkdirSync(work, { recursive: true })
const app = resolve(opt.app)
const wants = part => !opt.only || opt.only.split(',').includes(part)
const quantile = (list, q) => { const s = [...list].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)] : NaN }
const summary = list => ({ median: quantile(list, 0.5), p95: quantile(list, 0.95), max: Math.max(...list) })
const profileDir = name => join(work, `profile-${process.pid}-${name}`)

const CADENCE = 90 // ms between keys: a fast typist, and pagination passes run in between like in real use
async function typeKeys(page, keys) {
  const latency = [], busy = [], parts = { ScriptDuration: 0, LayoutDuration: 0, RecalcStyleDuration: 0 }
  for (const key of keys) {
    const t0 = Date.now()
    const before = await page.metrics()
    const count = await page.evaluate('__bench.latencies.length')
    const enter = key === '\n'
    const event = enter ? { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' } : { key, text: key, code: key === ' ' ? 'Space' : `Key${key.toUpperCase()}`, windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0) }
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', ...event })
    await page.evaluate(`__bench.painted(${count})`)
    const after = await page.metrics()
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', ...event, text: undefined })
    latency.push(await page.evaluate(`__bench.latencies[${count}]`))
    busy.push((after.TaskDuration - before.TaskDuration) * 1000)
    for (const k of Object.keys(parts)) parts[k] += (after[k] - before[k]) * 1000 / keys.length
    await sleep(Math.max(0, CADENCE - (Date.now() - t0)))
  }
  return { latency, busy, parts }
}

const TEXT = 'the quick brown fox jumps over the lazy dog and keeps typing more text into this paragraph '
async function measureTyping(page, fraction, enters) {
  await page.evaluate(`__bench.place(${fraction})`)
  await page.evaluate('__bench.settled()')
  await typeKeys(page, 'warm ')
  await page.evaluate('__bench.settled()')
  const from = await page.evaluate('__bench.passes.length')
  const r = await typeKeys(page, [...Array(Number(opt.keys)).keys()].map(i => TEXT[i % TEXT.length]))
  await page.evaluate('__bench.settled()')
  const idlePasses = await page.evaluate('__bench.idlePasses()')
  const passes = await page.evaluate(`__bench.passes.slice(${from})`)
  const out = { latency: summary(r.latency), work: summary(r.busy), parts: r.parts, pagination: summary(passes), passes: passes.length, idlePasses }
  if (enters) { const e = await typeKeys(page, Array(12).fill('\n')); out.enter = { latency: summary(e.latency), work: summary(e.busy) }; await page.evaluate('__bench.settled()') }
  return out
}

async function benchDocument(pages) {
  const source = join(work, `bench-${pages}.docx`)
  if (!existsSync(source)) writeFileSync(source, await generateDocx(pages))
  const path = join(work, `bench-${pages}-${process.pid}.docx`)
  copyFileSync(source, path)
  const page = await launch({ app, profile: profileDir(pages) })
  try {
    const result = { pages, bytes: statSync(source).size }
    result.open = await page.evaluate(`__bench.open(${JSON.stringify(path)})`)
    const layout = await page.evaluate('__bench.layout()')
    result.realPages = layout.pages.length
    result.firstPagination = await page.evaluate('__bench.passes.at(-1)')
    if (opt.layout) { mkdirSync(opt.layout, { recursive: true }); writeFileSync(join(opt.layout, `${pages}-open.json`), JSON.stringify(layout)); writeFileSync(join(opt.layout, `${pages}-open.html`), await page.evaluate('__bench.html()')) }
    await page.send('HeapProfiler.collectGarbage')
    const m = await page.metrics()
    result.memory = { heap: m.JSHeapUsedSize / 1048576, nodes: m.Nodes, processes: page.processMemory() }
    if (wants('save')) {
      const times = []
      for (let i = 0; i < 3; i++) {
        const before = statSync(path).mtimeMs, t0 = Date.now()
        await page.evaluate("void window.dispatchEvent(new CustomEvent('quill:command', { detail: 'file.save' }))")
        while (true) { try { if (statSync(path).mtimeMs !== before) break } catch { /* being replaced */ } if (Date.now() - t0 > 120000) throw new Error('Saving timed out'); await sleep(3) }
        times.push(Date.now() - t0)
        await page.evaluate('__bench.settled()')
      }
      result.save = { first: times[0], median: quantile(times, 0.5) }
    }
    if (wants('typing')) {
      if (opt.profile) { await page.send('Profiler.enable'); await page.send('Profiler.setSamplingInterval', { interval: 200 }); await page.send('Profiler.start') }
      result.start = await measureTyping(page, 0)
      result.middle = await measureTyping(page, 0.5, true)
      result.end = await measureTyping(page, 1)
      if (opt.profile) { mkdirSync(opt.profile, { recursive: true }); writeFileSync(join(opt.profile, `${pages}.cpuprofile`), JSON.stringify((await page.send('Profiler.stop')).profile)) }
      if (opt.layout) { writeFileSync(join(opt.layout, `${pages}-edited.json`), JSON.stringify(await page.evaluate('__bench.layout()'))); writeFileSync(join(opt.layout, `${pages}-edited.html`), await page.evaluate('__bench.html()')) }
    }
    return result
  } finally { await page.close(); rmSync(path, { force: true }) }
}

async function benchStart() {
  const runs = []
  const profile = profileDir('start')
  for (let i = 0; i <= Number(opt.starts); i++) { // the first launch creates the profile and is not counted
    const page = await launch({ app, profile, keepProfile: true })
    await sleep(1500)
    await page.send('HeapProfiler.collectGarbage')
    const m = await page.metrics()
    if (i) runs.push({ firstPaint: page.firstPaint, ready: page.ready, heap: m.JSHeapUsedSize / 1048576, processes: page.processMemory() })
    await page.close()
  }
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  return Object.fromEntries(Object.keys(runs[0]).map(k => [k, quantile(runs.map(r => r[k]), 0.5)]))
}

if (!existsSync(join(app, 'out/main/index.js'))) { console.error(`No build in ${app}. Run "npm run build" first.`); process.exit(1) }
const n = v => Number.isFinite(v) ? v < 10 ? v.toFixed(1) : String(Math.round(v)) : '-'
const report = { date: new Date().toISOString(), app }
if (wants('start')) {
  report.start = await benchStart()
  console.log(`Cold start: first paint ${n(report.start.firstPaint)} ms, editor ready ${n(report.start.ready)} ms, idle memory ${n(report.start.processes)} MB (JS heap ${n(report.start.heap)} MB)`)
}
if (wants('save') || wants('typing') || wants('open')) {
  report.documents = []
  for (const pages of opt.pages.split(',').map(Number)) {
    const r = await benchDocument(pages)
    report.documents.push(r)
    console.log(`\n${pages} pages (${r.realPages} laid out, ${n(r.bytes / 1024)} KB)`)
    console.log(`  open: visible ${n(r.open.visible)} ms, paginated ${n(r.open.settled)} ms; memory ${n(r.memory.processes)} MB (JS heap ${n(r.memory.heap)} MB, ${r.memory.nodes} DOM nodes)`)
    if (r.save) console.log(`  save: first ${n(r.save.first)} ms, median ${n(r.save.median)} ms`)
    for (const at of ['start', 'middle', 'end']) if (r[at]) {
      const t = r[at]
      console.log(`  typing at ${at.padEnd(6)}: key to paint ${n(t.latency.median)} / ${n(t.latency.p95)} ms, main-thread work ${n(t.work.median)} / ${n(t.work.p95)} ms (median / p95; script ${n(t.parts.ScriptDuration)}, style ${n(t.parts.RecalcStyleDuration)}, layout ${n(t.parts.LayoutDuration)}); pagination pass ${n(t.pagination.median)} ms, max ${n(t.pagination.max)} (${t.passes} passes)${t.idlePasses ? `; ${t.idlePasses} passes in 2 s of IDLE` : ''}`)
      if (t.enter) console.log(`  Enter key         : key to paint ${n(t.enter.latency.median)} / ${n(t.enter.latency.p95)} ms, main-thread work ${n(t.enter.work.median)} / ${n(t.enter.work.p95)} ms`)
    }
  }
}
if (opt.json) writeFileSync(opt.json, JSON.stringify(report, null, 2))
if (opt.layout) console.log(`\nLayouts written to ${opt.layout}`)
