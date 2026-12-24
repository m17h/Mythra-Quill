/** Sequence alignment for Compare: weighted word diff and order-preserving pairing of similar blocks. Pure. */

/** Words, runs of white space, single other characters; scripts written without spaces split per character. */
export const WORDS = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]|[\p{L}\p{N}\p{M}_]+(?:['’][\p{L}\p{M}]+)*|\s+|[^]/gu

export type Pair = [a: number, b: number]
/** One stretch of a diff: `equal` ranges have the same length on both sides. */
export interface Segment { equal: boolean; a0: number; a1: number; b0: number; b1: number }

/** Largest direction matrix (cells) worth filling; bigger problems are first cut at unique anchors. */
const MAX_CELLS = 6_000_000

/** Heaviest common subsequence of two id sequences (weights favour words over spaces and punctuation). */
export function alignSequences(a: ArrayLike<number>, b: ArrayLike<number>, weight: (indexInA: number) => number = () => 1): Pair[] {
  const out: Pair[] = []
  const solve = (a0: number, a1: number, b0: number, b1: number): void => {
    while (a0 < a1 && b0 < b1 && a[a0] === b[b0]) out.push([a0++, b0++])
    const tail: Pair[] = []
    while (a0 < a1 && b0 < b1 && a[a1 - 1] === b[b1 - 1]) tail.push([--a1, --b1])
    const n = a1 - a0, m = b1 - b0
    if (n && m) {
      if (n * m <= MAX_CELLS) table(a0, a1, b0, b1)
      else {
        const anchors = uniqueAnchors(a, b, a0, a1, b0, b1)
        let i = a0, j = b0
        for (const [x, y] of anchors) { solve(i, x, j, y); out.push([x, y]); i = x + 1; j = y + 1 }
        if (anchors.length) solve(i, a1, j, b1)
      }
    }
    for (let k = tail.length - 1; k >= 0; k--) out.push(tail[k])
  }
  const table = (a0: number, a1: number, b0: number, b1: number): void => {
    const n = a1 - a0, m = b1 - b0, stride = m + 1
    const dir = new Uint8Array((n + 1) * stride) // 1 = match, 2 = skip a, 3 = skip b
    let below = new Float64Array(m + 1), row = new Float64Array(m + 1)
    for (let i = n - 1; i >= 0; i--) {
      const id = a[a0 + i], w = weight(a0 + i)
      row[m] = 0
      for (let j = m - 1; j >= 0; j--) {
        let best = below[j], d = 2
        if (row[j + 1] > best) { best = row[j + 1]; d = 3 }
        if (id === b[b0 + j]) {
          // A small bonus keeps matches next to each other instead of scattering them.
          const v = below[j + 1] + w + (dir[(i + 1) * stride + j + 1] === 1 ? 0.01 : 0)
          if (v >= best) { best = v; d = 1 }
        }
        row[j] = best; dir[i * stride + j] = d
      }
      const t = below; below = row; row = t
    }
    for (let i = 0, j = 0; i < n && j < m;) { const d = dir[i * stride + j]; if (d === 1) out.push([a0 + i++, b0 + j++]); else if (d === 2) i++; else j++ }
  }
  solve(0, a.length, 0, b.length)
  return out
}

/** Ids occurring exactly once on each side, reduced to the longest order-preserving chain (patience diff). */
function uniqueAnchors(a: ArrayLike<number>, b: ArrayLike<number>, a0: number, a1: number, b0: number, b1: number): Pair[] {
  const once = (s: ArrayLike<number>, from: number, to: number) => {
    const at = new Map<number, number>()
    for (let i = from; i < to; i++) at.set(s[i], at.has(s[i]) ? -1 : i)
    return at
  }
  const inA = once(a, a0, a1), inB = once(b, b0, b1), pairs: { a: number; b: number; weight: number }[] = []
  for (const [id, i] of inA) { const j = inB.get(id); if (i >= 0 && j !== undefined && j >= 0) pairs.push({ a: i, b: j, weight: 1 }) }
  return heaviestChain(pairs)
}

/** Heaviest strictly increasing chain through candidate pairs, O(k log k). */
export function heaviestChain(candidates: { a: number; b: number; weight: number }[]): Pair[] {
  const list = [...candidates].sort((x, y) => x.a - y.a || y.b - x.b)
  if (!list.length) return []
  const columns = [...new Set(list.map(c => c.b))].sort((x, y) => x - y), rank = new Map(columns.map((b, i) => [b, i + 1]))
  const tree = new Int32Array(columns.length + 1).fill(-1), total = new Float64Array(list.length), previous = new Int32Array(list.length).fill(-1)
  let last = -1
  // Equal `a` values run with descending `b`, so a pair never extends another pair of the same row.
  for (let k = 0; k < list.length; k++) {
    const r = rank.get(list[k].b)!
    let best = -1
    for (let i = r - 1; i > 0; i -= i & -i) if (tree[i] >= 0 && (best < 0 || total[tree[i]] > total[best])) best = tree[i]
    total[k] = list[k].weight + (best < 0 ? 0 : total[best]); previous[k] = best
    for (let i = r; i < tree.length; i += i & -i) if (tree[i] < 0 || total[k] > total[tree[i]]) tree[i] = k
    if (last < 0 || total[k] > total[last]) last = k
  }
  const out: Pair[] = []
  for (let k = last; k >= 0; k = previous[k]) out.push([list[k].a, list[k].b])
  return out.reverse()
}

/** Turn matched pairs into alternating equal and changed segments covering both sequences. */
export function segments(pairs: Pair[], n: number, m: number): Segment[] {
  const out: Segment[] = []
  let i = 0, j = 0
  const push = (s: Segment) => {
    const p = out.at(-1)
    if (p?.equal && s.equal && p.a1 === s.a0 && p.b1 === s.b0) { p.a1 = s.a1; p.b1 = s.b1 } else out.push(s)
  }
  for (const [x, y] of [...pairs, [n, m] as Pair]) {
    if (x > i || y > j) push({ equal: false, a0: i, a1: x, b0: j, b1: y })
    if (x < n && y < m) push({ equal: true, a0: x, a1: x + 1, b0: y, b1: y + 1 })
    i = x + 1; j = y + 1
  }
  return out
}

/** Fold matches that only add noise between two changes (lone spaces, a stray short word) into the change. */
export function tidySegments(list: Segment[], isNoise: (s: Segment, before: Segment, after: Segment) => boolean): Segment[] {
  const out: Segment[] = []
  for (let k = 0; k < list.length; k++) {
    const s = list[k], before = out.at(-1), after = list[k + 1]
    if (s.equal && before && !before.equal && after && !after.equal && isNoise(s, before, after)) {
      before.a1 = after.a1; before.b1 = after.b1; k++
    } else out.push({ ...s })
  }
  return out
}

/** Dice coefficient of two sorted multisets of word ids. */
export function similarity(a: Int32Array, b: Int32Array): number {
  if (!a.length && !b.length) return 1
  let i = 0, j = 0, same = 0
  while (i < a.length && j < b.length) { if (a[i] === b[j]) { same++; i++; j++ } else if (a[i] < b[j]) i++; else j++ }
  return 2 * same / (a.length + b.length)
}

export interface Alignable { /** Equal keys mean equal content. */ key: number; words: Int32Array; /** Only items of the same kind pair up. */ kind: string }

/**
 * Pair two block sequences: unique identical blocks anchor the alignment, then each gap is solved as the
 * heaviest order-preserving chain of similar blocks. Large gaps only score pairs that share a rare word.
 */
export function alignBlocks(a: Alignable[], b: Alignable[], threshold = 0.4): Pair[] {
  const out: Pair[] = []
  const gap = (a0: number, a1: number, b0: number, b1: number): void => {
    const n = a1 - a0, m = b1 - b0
    if (!n || !m) return
    const candidates: { a: number; b: number; weight: number }[] = [], seen = new Set<number>()
    const consider = (i: number, j: number): void => {
      if (a[i].kind !== b[j].kind) return
      const slot = (i - a0) * m + (j - b0)
      if (seen.has(slot)) return
      seen.add(slot)
      const score = a[i].key === b[j].key ? 1 : similarity(a[i].words, b[j].words), size = Math.min(a[i].words.length, b[j].words.length)
      if (score < (size <= 3 ? Math.max(0.5, threshold) : threshold)) return
      candidates.push({ a: i, b: j, weight: a[i].words.length || b[j].words.length ? score * (1 + Math.log1p(size)) : 0.1 })
    }
    if (n * m <= 60_000) for (let i = a0; i < a1; i++) for (let j = b0; j < b1; j++) consider(i, j)
    else {
      const holders = new Map<number, number[]>()
      for (let j = b0; j < b1; j++) for (const w of new Set(b[j].words)) { const l = holders.get(w); if (l) l.push(j); else holders.set(w, [j]) }
      for (let i = a0; i < a1; i++) {
        const at = b0 + Math.round((i - a0) * m / n)
        for (let j = Math.max(b0, at - 4); j < Math.min(b1, at + 5); j++) consider(i, j)
        const votes = new Map<number, number>()
        for (const w of new Set(a[i].words)) { const l = holders.get(w); if (l && l.length <= 24) for (const j of l) votes.set(j, (votes.get(j) ?? 0) + 1 / l.length) }
        for (const [j] of [...votes].sort((x, y) => y[1] - x[1]).slice(0, 12)) consider(i, j)
      }
    }
    out.push(...heaviestChain(candidates))
  }
  let start = 0
  while (start < a.length && start < b.length && a[start].key === b[start].key) { out.push([start, start]); start++ }
  let ea = a.length, eb = b.length
  const tail: Pair[] = []
  while (ea > start && eb > start && a[ea - 1].key === b[eb - 1].key) tail.push([--ea, --eb])
  // Only blocks with text can anchor: empty paragraphs and page breaks say nothing about position.
  const anchors = uniqueAnchors(a.map((x, k) => x.words.length ? x.key : -1 - 2 * k), b.map((x, k) => x.words.length ? x.key : -2 - 2 * k), start, ea, start, eb)
  let i = start, j = start
  for (const [x, y] of anchors) { gap(i, x, j, y); out.push([x, y]); i = x + 1; j = y + 1 }
  gap(i, ea, j, eb)
  return [...out, ...tail.reverse()]
}
