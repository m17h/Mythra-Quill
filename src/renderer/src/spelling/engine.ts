/**
 * Hunspell spelling engine (nspell + the bundled en-US dictionary from `dictionary-en`, MIT AND BSD).
 * Pure: no DOM, no worker APIs — runs inside the spelling Web Worker and in unit tests.
 *
 * Word-like rules: words containing digits, ALL-CAPS words (acronyms), URLs/e-mail addresses and single
 * letters are not checked; curly apostrophes are normalised; a word is correct if it, its lower-case form
 * or its possessive stem is in the dictionary or the user's custom dictionary.
 */
import nspell from 'nspell'

export interface Checker {
  correct(word: string): boolean
  suggest(word: string): string[]
  add(word: string): void
  remove(word: string): void
}

/** Should this token be spell-checked at all? */
export function checkable(word: string): boolean {
  if (word.length < 2) return false
  if (/\d/.test(word)) return false
  if (/^[\p{Lu}'’-]+$/u.test(word) && /\p{Lu}.*\p{Lu}/u.test(word)) return false // ACRONYM / UPPERCASE
  if (/[@/\\:._]/.test(word)) return false
  return /\p{L}/u.test(word)
}

export const normalizeWord = (w: string): string => w.replace(/[’‘ʼ]/g, "'").replace(/^'+|'+$/g, '')

export function createChecker(aff: string, dic: string, custom: Iterable<string> = []): Checker {
  const spell = nspell(aff, dic)
  const extra = new Set<string>()
  for (const w of custom) { const n = normalizeWord(w); if (n) { extra.add(n.toLowerCase()); spell.add(n) } }
  const known = (w: string): boolean => spell.correct(w) || extra.has(w.toLowerCase())
  return {
    correct(word) {
      const w = normalizeWord(word)
      if (!checkable(w)) return true
      if (known(w)) return true
      // Sentence-initial capital or Title Case: accept when the lower-case form is known.
      if (/^\p{Lu}\p{Ll}/u.test(w) && known(w.toLowerCase())) return true
      // Possessive ('s / s') and hyphenated compounds.
      if (/'s$/i.test(w) && known(w.slice(0, -2))) return true
      if (/s'$/i.test(w) && known(w.slice(0, -1))) return true
      if (w.includes('-')) return w.split('-').every(p => !p || !checkable(p) || known(p) || known(p.toLowerCase()))
      return false
    },
    suggest(word) {
      const w = normalizeWord(word)
      const cap = /^\p{Lu}\p{Ll}/u.test(w)
      const base = cap ? w.toLowerCase() : w
      // nspell has no transposition (swap) pass: add adjacent swaps first, like Hunspell does (teh -> the).
      const swaps: string[] = []
      for (let i = 0; i < base.length - 1; i++) { const c = base.slice(0, i) + base[i + 1] + base[i] + base.slice(i + 2); if (c !== base && known(c)) swaps.push(c) }
      const all = [...swaps, ...spell.suggest(w), ...(cap ? spell.suggest(base) : [])]
      const out = all.map(s => (cap && /^\p{Ll}/u.test(s) ? s.charAt(0).toUpperCase() + s.slice(1) : s))
      return out.filter((s, i) => out.indexOf(s) === i).slice(0, 8)
    },
    add(word) { const n = normalizeWord(word); if (n) { extra.add(n.toLowerCase()); spell.add(n) } },
    remove(word) { const n = normalizeWord(word); extra.delete(n.toLowerCase()); spell.remove(n) }
  }
}

/** Unique words (in first-occurrence order) for batching a check request. */
export function uniqueWords(words: string[]): string[] { return [...new Set(words)] }

// ---------------------------------------------------------------------------
// Worker protocol
// ---------------------------------------------------------------------------
export type SpellRequest =
  | { type: 'init'; aff: string; dic: string; custom: string[] }
  | { type: 'check'; id: number; words: string[] }
  | { type: 'suggest'; id: number; word: string }
  | { type: 'add'; word: string }
  | { type: 'remove'; word: string }
export type SpellResponse =
  | { type: 'ready'; ms: number }
  | { type: 'error'; message: string }
  | { type: 'checked'; id: number; misspelled: string[] }
  | { type: 'suggestions'; id: number; suggestions: string[] }

/** The worker's message handler, factored out so it can be unit-tested without a Worker. */
export function createSpellHandler(post: (r: SpellResponse) => void, now: () => number = () => Date.now()): (req: SpellRequest) => void {
  let checker: Checker | null = null
  const pending: SpellRequest[] = []
  const handle = (req: SpellRequest): void => {
    if (req.type === 'init') {
      const t0 = now()
      try { checker = createChecker(req.aff, req.dic, req.custom); post({ type: 'ready', ms: now() - t0 }) } catch (e) { post({ type: 'error', message: e instanceof Error ? e.message : String(e) }); return }
      for (const p of pending.splice(0)) handle(p)
      return
    }
    if (!checker) { pending.push(req); return }
    if (req.type === 'check') post({ type: 'checked', id: req.id, misspelled: uniqueWords(req.words).filter(w => !checker!.correct(w)) })
    else if (req.type === 'suggest') post({ type: 'suggestions', id: req.id, suggestions: checker.suggest(req.word) })
    else if (req.type === 'add') checker.add(req.word)
    else if (req.type === 'remove') checker.remove(req.word)
  }
  return handle
}
