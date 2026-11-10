/**
 * UI-side spelling client. Starts the Hunspell worker on first use (Spelling pane, right-click on a
 * word), keeps the user's custom dictionary in localStorage (and mirrors additions to Electron's
 * spellchecker through window.api.app.addToDictionary so native underlines agree), and tracks
 * session-wide "Ignore All" words.
 */
import { create } from 'zustand'
import { appExtras } from '@renderer/util/native'
import type { SpellRequest, SpellResponse } from './engine'

export const CUSTOM_DICTIONARY_KEY = 'quill.customDictionary'
export type SpellStatus = 'idle' | 'loading' | 'ready' | 'error'
export const useSpelling = create<{ status: SpellStatus; message: string | null; loadMs: number | null; revision: number }>(() => ({ status: 'idle', message: null, loadMs: null, revision: 0 }))

export function customWords(): string[] {
  try { const v = JSON.parse(localStorage.getItem(CUSTOM_DICTIONARY_KEY) ?? '[]'); return Array.isArray(v) ? v.filter((w): w is string => typeof w === 'string') : [] } catch { return [] }
}
function saveCustom(words: string[]): void { try { localStorage.setItem(CUSTOM_DICTIONARY_KEY, JSON.stringify([...new Set(words)].sort((a, b) => a.localeCompare(b)))) } catch { /* storage full/denied */ } }

const ignored = new Set<string>()
export const isIgnored = (word: string): boolean => ignored.has(word)
export function ignoreAll(word: string): void { ignored.add(word); bump() }
const bump = () => useSpelling.setState(s => ({ revision: s.revision + 1 }))

interface Port { post(req: SpellRequest): void }
let port: Port | null = null
let starting: Promise<boolean> | null = null
let nextId = 1
const waiting = new Map<number, (r: SpellResponse) => void>()
let onReady: ((ok: boolean) => void) | null = null

function receive(r: SpellResponse): void {
  if (r.type === 'ready') { useSpelling.setState({ status: 'ready', loadMs: Math.round(r.ms), message: null }); onReady?.(true); onReady = null; return }
  if (r.type === 'error') { useSpelling.setState({ status: 'error', message: r.message }); onReady?.(false); onReady = null; return }
  const cb = waiting.get(r.id); if (cb) { waiting.delete(r.id); cb(r) }
}

/** In-thread fallback (only if a Worker cannot be created, e.g. a restrictive CSP). */
async function inThread(): Promise<Port> {
  const { createSpellHandler } = await import('./engine')
  const handle = createSpellHandler(r => setTimeout(() => receive(r), 0))
  return { post: req => setTimeout(() => handle(req), 0) }
}

/** Load the dictionary (once). Resolves true when the engine is ready. */
export function startSpelling(): Promise<boolean> {
  if (useSpelling.getState().status === 'ready' && port) return Promise.resolve(true)
  starting ??= (async () => {
    useSpelling.setState({ status: 'loading', message: null })
    try {
      const { EN_US } = await import('./dictionary')
      try {
        const { default: SpellWorker } = await import('./spell.worker?worker&inline')
        const w = new SpellWorker()
        w.onmessage = (e: MessageEvent<SpellResponse>) => receive(e.data)
        w.onerror = e => { e.preventDefault?.(); if (useSpelling.getState().status === 'loading') { onReady?.(false); onReady = null } }
        port = { post: req => w.postMessage(req) }
      } catch { port = await inThread() }
      const ready = new Promise<boolean>(resolve => { onReady = resolve })
      port.post({ type: 'init', aff: EN_US.aff, dic: EN_US.dic, custom: customWords() })
      let ok = await ready
      if (!ok && useSpelling.getState().status !== 'error') {
        // The worker failed to start (not a dictionary error): retry on the main thread.
        port = await inThread()
        const again = new Promise<boolean>(resolve => { onReady = resolve })
        port.post({ type: 'init', aff: EN_US.aff, dic: EN_US.dic, custom: customWords() })
        ok = await again
      }
      if (!ok) { port = null; starting = null }
      return ok
    } catch (e) {
      useSpelling.setState({ status: 'error', message: e instanceof Error ? e.message : String(e) })
      port = null; starting = null
      return false
    }
  })()
  return starting
}

function request<T extends SpellResponse>(make: (id: number) => SpellRequest): Promise<T> {
  return new Promise((resolve, reject) => {
    if (!port) { reject(new Error('Spelling is not loaded.')); return }
    const id = nextId++
    waiting.set(id, r => resolve(r as T))
    port.post(make(id))
  })
}

/** The words (from `words`) that are misspelled, ignoring "Ignore All" words. */
export async function misspelled(words: string[]): Promise<Set<string>> {
  if (!await startSpelling()) return new Set()
  const ask = [...new Set(words)].filter(w => !ignored.has(w))
  if (!ask.length) return new Set()
  const r = await request<Extract<SpellResponse, { type: 'checked' }>>(id => ({ type: 'check', id, words: ask }))
  return new Set(r.misspelled)
}
export async function isMisspelled(word: string): Promise<boolean> { return (await misspelled([word])).has(word) }
export async function suggestions(word: string): Promise<string[]> {
  if (!await startSpelling()) return []
  return (await request<Extract<SpellResponse, { type: 'suggestions' }>>(id => ({ type: 'suggest', id, word }))).suggestions
}
/** Add to the custom dictionary (persisted) and to Electron's spellchecker. */
export function addToDictionary(word: string): void {
  saveCustom([...customWords(), word])
  port?.post({ type: 'add', word })
  try { appExtras().addToDictionary?.(word) } catch { /* optional */ }
  bump()
}
export function removeFromDictionary(word: string): void {
  saveCustom(customWords().filter(w => w !== word))
  port?.post({ type: 'remove', word })
  bump()
}
/** Test hook: drop the engine so the next call starts fresh. */
export function resetSpellingForTests(): void { port = null; starting = null; ignored.clear(); useSpelling.setState({ status: 'idle', message: null, loadMs: null }) }
