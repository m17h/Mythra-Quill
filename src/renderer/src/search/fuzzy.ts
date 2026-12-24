/** Small fuzzy matcher for command search, help and the shortcuts dialog. DOM-free. */

export const fold = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const isWordChar = (c: string | undefined): boolean => Boolean(c && /[\p{L}\p{N}]/u.test(c))

/** Score one query word inside one (folded) text; 0 = no match. Whole word > word start > inside > letters in order. */
function wordScore(word: string, text: string): number {
  if (!word) return 0
  for (let at = text.indexOf(word), best = 0; ; at = text.indexOf(word, at + 1)) {
    if (at < 0) { if (best) return best; break }
    const start = !isWordChar(text[at - 1]), end = !isWordChar(text[at + word.length])
    best = Math.max(best, start && end ? 100 : start ? 80 : word.length > 2 ? 40 : 0)
    if (best === 100) return best
  }
  // One missing, extra or swapped letter in a longer word ("allign", "stlye").
  if (word.length >= 4) for (const w of text.split(/[^\p{L}\p{N}]+/u)) if (w.length >= 3 && nearlyEqual(word, w)) return 35
  // Initials: "ttc" finds "Text To Columns".
  if (word.length >= 2 && word.length <= 5) {
    const initials = text.split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(w => w[0]).join('')
    if (initials.startsWith(word)) return 50
  }
  return 0
}

/** Within one edit (insert, delete, replace, or a swap of neighbours); a prefix of `b` also counts. */
function nearlyEqual(a: string, b: string): boolean {
  const c = b.length > a.length + 1 ? b.slice(0, a.length) : b
  if (Math.abs(a.length - c.length) > 1) return false
  let i = 0
  while (i < a.length && i < c.length && a[i] === c[i]) i++
  if (i === 0) return false
  const ra = a.slice(i), rc = c.slice(i)
  // A different letter in a short word is usually another word ("bold", "bord…").
  return (a.length > 4 && ra.slice(1) === rc.slice(1)) || ra === rc.slice(1) || ra.slice(1) === rc || (ra[0] === rc[1] && ra[1] === rc[0] && ra.slice(2) === rc.slice(2))
}

/**
 * How well `query` matches an item: every word of the query has to be found in the title or the keywords.
 * Title matches beat keyword matches; shorter titles and prefix matches come first. 0 = no match.
 */
export function matchScore(query: string, title: string, keywords = ''): number {
  const q = fold(query).trim()
  if (!q) return 0
  const t = fold(title), k = fold(keywords)
  let total = 0
  const words = q.split(/\s+/)
  for (const w of words) {
    const inTitle = wordScore(w, t), inKeywords = k ? wordScore(w, k) * 0.6 : 0
    const s = Math.max(inTitle, inKeywords)
    if (!s) return 0
    total += s
  }
  let score = total / words.length
  if (t === q || t === `${q}…`) score += 60
  else if (t.startsWith(q)) score += 30
  else if (words.length > 1 && t.includes(q)) score += 15
  return score - Math.min(15, title.length / 6)
}

/** Ranges of `text` to emphasise for a query (whole words first, merged and in order). */
export function matchRanges(query: string, text: string): [number, number][] {
  const t = fold(text)
  // Folding can change the length (ligatures); then positions no longer line up.
  if (t.length !== text.length) return []
  const ranges: [number, number][] = []
  for (const w of fold(query).trim().split(/\s+/)) {
    if (!w) continue
    let at = -1
    for (let i = t.indexOf(w); i >= 0; i = t.indexOf(w, i + 1)) if (!isWordChar(t[i - 1])) { at = i; break }
    if (at < 0 && w.length > 2) at = t.indexOf(w)
    if (at >= 0) ranges.push([at, at + w.length])
  }
  ranges.sort((a, b) => a[0] - b[0])
  const out: [number, number][] = []
  for (const r of ranges) { const last = out.at(-1); if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]); else out.push([...r]) }
  return out
}
