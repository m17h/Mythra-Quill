/**
 * The text proofing tools see for one paragraph, with a map back to document offsets.
 *
 * Spelling, grammar, AutoCorrect and Read Aloud all work on plain text, but a paragraph also holds tabs,
 * pictures, fields, notes and tracked deletions. Runs are joined, so formatting inside a word never splits
 * it; tracked deletions, bookmarks and note references contribute no text; a field or content control
 * contributes its displayed text as one unit that proofing cannot edit; other objects are U+FFFC.
 */
import type { Node as PMNode } from 'prosemirror-model'
import type { Transaction } from 'prosemirror-state'

export const OBJECT = '\ufffc'
export interface ProofSegment {
  /** Offset in `text`. */
  start: number
  length: number
  /** Offset inside the paragraph (add paragraph position + 1 for a document position). */
  pos: number
  /** False for text shown by a field, content control or object: one document position, never editable. */
  editable: boolean
  /** Language set on the run (w:lang), or null for the document language. */
  lang: string | null
  noProof: boolean
  link: boolean
}
export interface ProofText { text: string; segments: ProofSegment[] }

const cache = new WeakMap<PMNode, ProofText>()
/** Flattened text of a paragraph. Cached on the (immutable) node. */
export function proofText(paragraph: PMNode): ProofText {
  let hit = cache.get(paragraph)
  if (hit) return hit
  let text = ''
  const segments: ProofSegment[] = []
  paragraph.forEach((node, pos) => {
    if (node.marks.some(m => m.type.name === 'deletion')) return
    let part: string, editable = false
    switch (node.type.name) {
      case 'text': part = node.text!; editable = true; break
      case 'tab': part = '\t'; editable = true; break
      case 'hard_break': part = '\n'; editable = true; break
      case 'field': part = String(node.attrs.result ?? ''); break
      case 'content_control': {
        const a = node.attrs as { controlType: string; value: string; items: { text: string; value: string }[] }
        part = a.controlType === 'checkbox' ? OBJECT : a.items.find(i => i.value === a.value)?.text ?? a.value ?? ''
        break
      }
      case 'bookmark': case 'footnote': part = ''; break
      default: part = OBJECT
    }
    if (!part) return
    const proofing = node.marks.find(m => m.type.name === 'proofing')
    segments.push({ start: text.length, length: part.length, pos, editable, lang: (proofing?.attrs.lang as string | undefined) ?? null, noProof: Boolean(proofing?.attrs.noProof), link: node.marks.some(m => m.type.name === 'link') })
    text += part
  })
  hit = { text, segments }
  cache.set(paragraph, hit)
  return hit
}

/** Segments overlapping [from, to) of the text. */
export function segmentsIn(p: ProofText, from: number, to: number): ProofSegment[] {
  return p.segments.filter(s => s.start < to && s.start + s.length > from)
}

/**
 * Paragraph offsets covering text range [from, to): `from`/`to` for highlighting, `editable` when every
 * character is ordinary text, `pieces` = the contiguous runs of characters (deletions and notes between
 * them are not part of any piece).
 */
export function mapRange(p: ProofText, from: number, to: number): { from: number; to: number; editable: boolean; pieces: { from: number; to: number }[] } | null {
  const hit = segmentsIn(p, from, to)
  if (!hit.length) return null
  const pieces: { from: number; to: number }[] = []
  for (const s of hit) {
    const a = Math.max(from, s.start) - s.start, b = Math.min(to, s.start + s.length) - s.start
    const piece = s.editable ? { from: s.pos + a, to: s.pos + b } : { from: s.pos, to: s.pos + 1 }
    const last = pieces.at(-1)
    if (last && last.to === piece.from) last.to = piece.to
    else pieces.push(piece)
  }
  return { from: pieces[0].from, to: pieces.at(-1)!.to, editable: hit.every(s => s.editable), pieces }
}

/** Paragraph offset of a caret at text offset `at` (after the preceding character). */
export function mapCaret(p: ProofText, at: number): number {
  for (const s of p.segments) if (at > s.start && at <= s.start + s.length) return s.editable ? s.pos + at - s.start : s.pos + 1
  return p.segments[0] && at <= 0 ? p.segments[0].pos : 0
}
/** Text offset for an offset inside the paragraph. */
export function textOffset(p: ProofText, offset: number): number {
  let at = 0
  for (const s of p.segments) {
    if (offset <= s.pos) return at
    if (s.editable && offset < s.pos + s.length) return s.start + offset - s.pos
    at = s.start + s.length
  }
  return at
}

/** Shrink a replacement to the characters that really change, so formatting, comments and tracked changes stay put. */
export function minimalChange(before: string, after: string): { start: number; end: number; text: string } {
  let a = 0
  while (a < before.length && a < after.length && before[a] === after[a]) a++
  let b = 0
  while (b < before.length - a && b < after.length - a && before[before.length - 1 - b] === after[after.length - 1 - b]) b++
  return { start: a, end: before.length - b, text: after.slice(a, after.length - b) }
}

/**
 * Replace text range [from, to) of the paragraph at `pos` with `replacement`. Only the characters that
 * differ change, and notes, bookmarks or tracked deletions inside the range survive. Returns false (and
 * leaves `tr` alone) when the range covers a field or object.
 */
export function replaceProofRange(tr: Transaction, pos: number, from: number, to: number, replacement: string): boolean {
  const paragraph = tr.doc.nodeAt(pos)
  if (paragraph?.type.name !== 'paragraph') return false
  const p = proofText(paragraph)
  // With tracking on, the correction gets its own revision; carrying the old one along would mark it twice.
  const tracking = Boolean((tr.doc.attrs.settings as { trackChanges?: boolean } | undefined)?.trackChanges)
  const insert = (at: number, end: number, near: number): void => {
    const marks = (tr.doc.nodeAt(near)?.marks ?? []).filter(m => !tracking || m.type.name !== 'insertion')
    tr.replaceWith(at, end, tr.doc.type.schema.text(change.text, marks))
  }
  if (from < 0 || to > p.text.length || from > to) return false
  const change = minimalChange(p.text.slice(from, to), replacement)
  const a = from + change.start, b = from + change.end, base = pos + 1
  if (a === b) {
    if (!change.text) return true
    // Prefer the run on the side that belongs to the replaced word.
    const inside = a > from ? mapRange(p, a - 1, a) : mapRange(p, a, a + 1)
    if (inside && !inside.editable) return false
    const at = base + (a > from ? mapCaret(p, a) : inside ? inside.from : mapCaret(p, a))
    insert(at, at, inside ? base + inside.from : at)
    return true
  }
  const range = mapRange(p, a, b)
  if (!range?.editable) return false
  for (const [i, piece] of [...range.pieces.entries()].reverse()) {
    if (i === 0 && change.text) insert(base + piece.from, base + piece.to, base + piece.from)
    else tr.delete(base + piece.from, base + piece.to)
  }
  return true
}

export interface ProofWord { word: string; start: number; end: number }
/** Words with inner apostrophes; tokens glued to digits, @ or path characters are not words. */
export function proofWords(text: string): ProofWord[] {
  const out: ProofWord[] = []
  for (const token of text.matchAll(/[^\s\ufffc]+/gu)) {
    const t = token[0]
    if (/^(https?:|www\.|mailto:|file:)|\S@\S|\w\.\w+\/|\\\\|^[a-z]:\\/iu.test(t)) continue
    for (const m of t.matchAll(/[\p{L}\p{M}\p{N}_][\p{L}\p{M}\p{N}_'’]*/gu)) {
      const word = m[0].replace(/['’]+$/, '')
      if (word.length < 2 || /[\p{N}_]/u.test(word)) continue
      const start = token.index + m.index
      // file.txt, example.com: skip the pieces of a dotted name.
      if (text[start - 1] === '.' && /[\p{L}\p{N}]/u.test(text[start - 2] ?? '') || /^\.\p{Ll}/u.test(text.slice(start + word.length, start + word.length + 2))) continue
      out.push({ word, start, end: start + word.length })
    }
  }
  return out
}
