/** UI side of the grammar worker. Nothing is loaded until the first text is checked. */
import type { GrammarRequest, GrammarResponse } from './protocol'
import type { GrammarConfig, GrammarIssue } from './rules'

let worker: Worker | null = null
let starting: Promise<Worker> | null = null
let nextId = 1
/** The checker keeps a few hundred MB of dictionaries and rules, so it goes when nothing was checked for a while and starts again by itself. */
export const GRAMMAR_IDLE = 3 * 60_000
let idle: ReturnType<typeof setTimeout> | undefined
function stopWhenIdle(): void {
  clearTimeout(idle)
  idle = setTimeout(() => { if (waiting.size) return stopWhenIdle(); worker?.terminate(); worker = null; starting = null }, GRAMMAR_IDLE)
}
const waiting = new Map<number, { resolve(r: GrammarResponse): void; reject(e: Error): void }>()

async function start(): Promise<Worker> {
  const [{ default: GrammarWorker }, { default: url }] = await Promise.all([
    import('./grammar.worker?worker&inline'),
    // The package's exports map hides its files, so the binary is named by path; only this one is shipped.
    import('../../../../node_modules/harper.js/dist/harper_wasm_slim_bg.wasm?url')
  ])
  const response = await fetch(new URL(url, document.baseURI))
  const wasm = await response.arrayBuffer()
  const w = new GrammarWorker()
  await new Promise<void>((resolve, reject) => {
    w.onmessage = (e: MessageEvent<GrammarResponse>) => { if (e.data.type === 'ready') resolve(); else if (e.data.type === 'error') reject(new Error(e.data.message)) }
    w.onerror = e => reject(new Error(e.message || 'The grammar checker could not start.'))
    w.postMessage({ type: 'init', wasm } satisfies GrammarRequest, [wasm])
  }).catch(e => { w.terminate(); throw e })
  const fail = (message: string): void => { for (const p of waiting.values()) p.reject(new Error(message)); waiting.clear() }
  w.onmessage = (e: MessageEvent<GrammarResponse>) => {
    const r = e.data
    if (!('id' in r) || r.id === undefined) return
    const p = waiting.get(r.id); waiting.delete(r.id)
    if (r.type === 'error') p?.reject(new Error(r.message)); else p?.resolve(r)
  }
  // A crashed checker is started again by the next request.
  w.onerror = () => { fail('The grammar checker stopped.'); w.terminate(); worker = null; starting = null }
  worker = w
  return w
}
export function startGrammar(): Promise<Worker> {
  if (worker) return Promise.resolve(worker)
  starting ??= start().catch(e => { starting = null; throw e })
  return starting
}
async function ask<T extends GrammarResponse['type']>(make: (id: number) => GrammarRequest): Promise<Extract<GrammarResponse, { type: T }>> {
  clearTimeout(idle)
  const w = await startGrammar(), id = nextId++
  stopWhenIdle()
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve: r => resolve(r as Extract<GrammarResponse, { type: T }>), reject })
    w.postMessage(make(id))
  })
}
export const lintTexts = async (texts: string[], config: GrammarConfig): Promise<GrammarIssue[][]> => (await ask<'linted'>(id => ({ type: 'lint', id, texts, config }))).issues
let descriptions: Promise<Record<string, string>> | null = null
/** What a rule looks for, in a sentence or two. */
export async function describeRule(rule: string): Promise<string> {
  descriptions ??= ask<'descriptions'>(id => ({ type: 'describe', id })).then(r => r.descriptions).catch(e => { descriptions = null; throw e })
  return ((await descriptions)[rule] ?? '').replace(/[*`]/g, '').trim()
}
