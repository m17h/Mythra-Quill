/**
 * Read Aloud with the computer's own voices. The spoken word and sentence are shown with the CSS Custom
 * Highlight API, so nothing is dispatched: no undo steps, no layout, no change to the document.
 */
import { create } from 'zustand'
import type { EditorState } from 'prosemirror-state'
import { docAttrs } from '@core/model/document'
import { mapRange, proofText, textOffset } from '@core/proofing/text'
import { sentenceRanges } from '@core/proofing/readability'
import { scrollRangeIntoView } from '@renderer/editor/search'
import { useDoc } from '@renderer/state/doc'
import { useSettings } from '@renderer/state/settings'
import { toast } from '@renderer/state/ui'

export interface Sentence { pos: number; start: number; end: number; text: string; lang: string }
interface ReadAloudState { open: boolean; playing: boolean; voices: SpeechSynthesisVoice[] }
export const useReadAloud = create<ReadAloudState>(() => ({ open: false, playing: false, voices: [] }))

/** Sentences of the paragraph at `pos`, without objects and tracked deletions. */
export function sentencesOf(state: EditorState, pos: number): Sentence[] {
  const node = state.doc.nodeAt(pos)
  if (node?.type.name !== 'paragraph') return []
  const p = proofText(node), language = docAttrs(state.doc).settings.language
  return sentenceRanges(p.text).map(r => ({ pos, ...r, text: p.text.slice(r.start, r.end).replaceAll('\ufffc', ' '), lang: p.segments.find(s => s.start + s.length > r.start)?.lang ?? language }))
}
/** Position of the next paragraph with something to say, from `pos` (inclusive when `self`). */
export function speakable(state: EditorState, pos: number, dir: 1 | -1, self = false): number | null {
  let found: number | null = null
  state.doc.descendants((node, at) => {
    if (node.type.name !== 'paragraph') return !node.isInline && node.type.name !== 'toc' && (dir < 0 || found === null)
    const ok = (dir > 0 ? self ? at >= pos : at > pos : self ? at <= pos : at < pos) && /[\p{L}\p{N}]/u.test(proofText(node).text)
    if (ok && (dir < 0 || found === null)) found = at
    return false
  })
  return found
}

/** Best voice for a language: the chosen one if it speaks it, else the same region, else the same language. */
export function pickVoice(voices: readonly SpeechSynthesisVoice[], lang: string, chosen: string): SpeechSynthesisVoice | null {
  const tag = (l: string) => l.toLowerCase().replace('_', '-'), base = tag(lang).split('-')[0]
  const same = voices.filter(v => tag(v.lang).split('-')[0] === base)
  return same.find(v => v.voiceURI === chosen) ?? same.find(v => tag(v.lang) === tag(lang) && v.default) ?? same.find(v => tag(v.lang) === tag(lang)) ?? same[0] ?? voices.find(v => v.voiceURI === chosen) ?? null
}

let queue: Sentence[] = [], index = 0, session = 0
let current: SpeechSynthesisUtterance | null = null
const synth = (): SpeechSynthesis | undefined => globalThis.speechSynthesis

function mark(name: 'q-read-word' | 'q-read-sentence', s: Sentence | null, from = 0, to = 0): number | null {
  const view = useDoc.getState().view, highlights = (CSS as unknown as { highlights?: Map<string, unknown> }).highlights
  if (!highlights) return null
  highlights.delete(name)
  const node = s && view && !view.isDestroyed ? view.state.doc.nodeAt(s.pos) : null
  if (!s || !view || node?.type.name !== 'paragraph') return null
  const r = mapRange(proofText(node), s.start + from, s.start + to)
  if (!r) return null
  try {
    const range = new Range(), a = view.domAtPos(s.pos + 1 + r.from, 1), b = view.domAtPos(s.pos + 1 + r.to, -1)
    range.setStart(a.node, a.offset); range.setEnd(b.node, b.offset)
    highlights.set(name, new (globalThis as unknown as { Highlight: new (r: Range) => unknown }).Highlight(range))
  } catch { return null }
  return s.pos + 1 + r.from
}
const clearMarks = (): void => { mark('q-read-word', null); mark('q-read-sentence', null) }

function speak(): void {
  const engine = synth(), id = ++session, state = useDoc.getState().state
  if (!engine) return
  engine.cancel()
  let s = queue[index]
  // The document can change while it is being read: pick the paragraph up as it is now.
  if (s && proofText(state.doc.nodeAt(s.pos) ?? state.doc).text.slice(s.start, s.end).replaceAll('\ufffc', ' ') !== s.text) {
    const pos = speakable(state, Math.min(s.pos, state.doc.content.size), 1, true)
    queue = pos === null ? [] : sentencesOf(state, pos); index = 0; s = queue[0]
  }
  if (!s) { const next = queue.length ? speakable(state, queue[0].pos, 1) : null; if (next === null) { stopReading(); return } queue = sentencesOf(state, next); index = 0; s = queue[0]; if (!s) { stopReading(); return } }
  const { voice, rate } = useSettings.getState().proofing
  const local = localVoices(), v = pickVoice(local, s.lang, voice) ?? local.find(x => x.default) ?? local[0]
  if (!v && engine.getVoices().length) { stopReading(); toast('This computer has no voices for Read Aloud.'); return }
  const u = new SpeechSynthesisUtterance(s.text)
  if (v) u.voice = v
  u.lang = v?.lang ?? s.lang; u.rate = rate
  const at = s
  u.onstart = () => { if (id !== session) return; const pos = mark('q-read-sentence', at, 0, at.text.trimEnd().length), view = useDoc.getState().view; if (pos !== null && view) scrollRangeIntoView(view, pos) }
  u.onboundary = e => { if (id !== session || e.name && e.name !== 'word') return; const length = e.charLength || /^[\p{L}\p{M}\p{N}'’-]+/u.exec(at.text.slice(e.charIndex))?.[0].length || 0; if (length) mark('q-read-word', at, e.charIndex, e.charIndex + length) }
  u.onend = () => { if (id !== session) return; mark('q-read-word', null); index++; speak() }
  u.onerror = e => { if (id !== session || e.error === 'canceled' || e.error === 'interrupted') return; stopReading(); toast('Read Aloud could not use this voice. Choose another one in its settings.') }
  current = u // Chromium drops the events of an utterance nothing refers to.
  engine.speak(current)
  useReadAloud.setState({ playing: true })
}

/** Only voices that run on this computer: document text never goes to a speech service. */
const localVoices = (): SpeechSynthesisVoice[] => (synth()?.getVoices() ?? []).filter(v => v.localService)
const refreshVoices = (): void => useReadAloud.setState({ voices: localVoices() })
/** Start at the selection or cursor (the sentence it is in). */
export function startReading(): void {
  if (!synth()) { toast('This computer has no voices for Read Aloud.'); return }
  const { state } = useDoc.getState(), { $from } = state.selection
  const here = $from.parent.type.name === 'paragraph' ? $from.before() : $from.pos
  const pos = speakable(state, here, 1, true) ?? speakable(state, 0, 1, true)
  if (pos === null) { toast('There is nothing to read.'); return }
  queue = sentencesOf(state, pos)
  index = pos === here ? Math.max(0, queue.findIndex(s => s.end > textOffset(proofText($from.parent), $from.parentOffset))) : 0
  refreshVoices()
  synth()!.onvoiceschanged = refreshVoices
  useReadAloud.setState({ open: true })
  speak()
}
export function stopReading(): void {
  session++; synth()?.cancel(); current = null; queue = []; index = 0
  clearMarks(); useReadAloud.setState({ open: false, playing: false })
}
/** Pausing restarts the sentence on resume: pause() is unreliable with some Windows voices. */
export function togglePlaying(): void {
  if (!useReadAloud.getState().open) { startReading(); return }
  if (useReadAloud.getState().playing) { session++; synth()?.cancel(); mark('q-read-word', null); useReadAloud.setState({ playing: false }) } else speak()
}
export function moveParagraph(dir: 1 | -1): void {
  const { state } = useDoc.getState(), here = queue[0]?.pos
  if (here === undefined) return
  // "Previous" first goes back to the start of the paragraph being read.
  const pos = dir < 0 && index > 0 ? here : speakable(state, here, dir) ?? here
  queue = sentencesOf(state, pos); index = 0
  if (useReadAloud.getState().playing) speak()
  else if (queue[0]) { const at = mark('q-read-sentence', queue[0], 0, queue[0].text.trimEnd().length), view = useDoc.getState().view; if (at !== null && view) scrollRangeIntoView(view, at) }
}
/** A new speed or voice takes effect from the current sentence. */
export function changeReading(patch: { rate?: number; voice?: string }): void {
  const { proofing, update } = useSettings.getState()
  update({ proofing: { ...proofing, ...patch } })
  if (useReadAloud.getState().playing) speak()
}
