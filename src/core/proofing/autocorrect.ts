/**
 * AutoCorrect and AutoFormat As You Type: a pure planner over paragraph text. The editor plugin calls it
 * after each typed character (and Enter/Tab) and applies the result as its own undo step.
 *
 * Timing follows Word: an entry ending in a symbol, such as (c), is replaced at once; words are corrected
 * when the character after them is typed. Sentence capitals wait for the space after a full stop, so
 * "example.com" and "e.g." are left alone.
 */
import type { Fragment, Node as PMNode } from 'prosemirror-model'
import type { Transaction } from 'prosemirror-state'
import { schema } from '../model/schema'
import { docAttrs, newId } from '../model/document'
import { bulletLevels, formatNumber, orderedLevels, type LevelDef, type NumberingDef, type NumFormat } from '../model/numbering'
import type { BorderEdge } from '../model/styles'
import { mapRange, proofText, replaceProofRange } from './text'
import { BUILTIN_ENTRIES, FIRST_LETTER_EXCEPTIONS, INITIAL_CAPS_EXCEPTIONS } from './autocorrectData'

export interface AutoCorrectEntry {
  from: string
  to: string
  /** Inline content (ProseMirror JSON) for an entry saved with its formatting. */
  rich?: unknown[]
}
export interface AutoCorrectSettings {
  replaceText: boolean
  twoInitials: boolean
  sentences: boolean
  tableCells: boolean
  days: boolean
  capsLock: boolean
  smartQuotes: boolean
  dashes: boolean
  ordinals: boolean
  fractions: boolean
  links: boolean
  boldItalic: boolean
  bulletLists: boolean
  numberLists: boolean
  borders: boolean
  /** The user's own entries; one with the same `from` as a built-in entry wins. */
  entries: AutoCorrectEntry[]
  /** Built-in entries the user deleted. */
  removed: string[]
  /** Extra abbreviations after which no capital follows ("approx."). */
  firstLetter: string[]
  /** Extra words that keep two initial capitals ("CDs"). */
  initialCaps: string[]
}
/** Word's defaults. */
export const DEFAULT_AUTOCORRECT: AutoCorrectSettings = {
  replaceText: true, twoInitials: true, sentences: true, tableCells: true, days: true, capsLock: true,
  smartQuotes: true, dashes: true, ordinals: true, fractions: true, links: true, boldItalic: false,
  bulletLists: true, numberLists: true, borders: true,
  entries: [], removed: [], firstLetter: [], initialCaps: []
}

export type AutoCorrectOp =
  | { from: number; to: number; text: string }
  | { from: number; to: number; rich: unknown[]; text: string }
  | { from: number; to: number; mark: 'vert_align' | 'link' | 'bold' | 'italic'; attrs?: Record<string, unknown> }

export interface AutoCorrectContext {
  english: boolean
  inTableCell?: boolean
  capsLock?: boolean
  /** Words in the user's dictionary keep their capitals. */
  knownWord?: (word: string) => boolean
}

interface Compiled { exact: Map<string, AutoCorrectEntry>; builtin: Set<string>; immediate: AutoCorrectEntry[]; maxWords: number; firstLetter: Set<string>; initialCaps: Set<string> }
const compiled = new WeakMap<AutoCorrectSettings, Compiled>()
const endsInWord = (s: string): boolean => /[\p{L}\p{M}\p{N}]$/u.test(s)
/** Entries in effect, the user's first. */
export function autoCorrectEntries(s: AutoCorrectSettings): (AutoCorrectEntry & { builtin: boolean })[] {
  const own = new Set(s.entries.map(e => e.from)), removed = new Set(s.removed)
  return [...s.entries.map(e => ({ ...e, builtin: false })), ...BUILTIN_ENTRIES.filter(e => !own.has(e.from) && !removed.has(e.from)).map(e => ({ ...e, builtin: true }))]
}
function compile(s: AutoCorrectSettings): Compiled {
  let c = compiled.get(s)
  if (c) return c
  const all = autoCorrectEntries(s)
  const words = all.filter(e => endsInWord(e.from))
  c = {
    exact: new Map(words.map(e => [e.from, e])),
    builtin: new Set(words.filter(e => e.builtin).map(e => e.from)),
    immediate: all.filter(e => !endsInWord(e.from)).sort((a, b) => b.from.length - a.from.length),
    maxWords: Math.min(8, Math.max(1, ...words.map(e => e.from.split(' ').length))),
    firstLetter: new Set([...FIRST_LETTER_EXCEPTIONS, ...s.firstLetter].map(w => w.toLowerCase().replace(/\.?$/, '.'))),
    initialCaps: new Set([...INITIAL_CAPS_EXCEPTIONS, ...s.initialCaps])
  }
  compiled.set(s, c)
  return c
}

const DELIMITER = /[\s.,;:!?)\]}"”»…—–]/u
const capital = (s: string): string => s.replace(/^\p{L}/u, c => c.toUpperCase())
const DAYS = new Set(['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'])
const FRACTIONS: Record<string, string> = { '1/2': '½', '1/4': '¼', '3/4': '¾' }

function lookup(c: Compiled, raw: string, english: boolean): AutoCorrectEntry | null {
  const typed = raw.replaceAll('’', "'")
  const usable = (e: AutoCorrectEntry | undefined) => e && (english || !c.builtin.has(e.from)) ? e : null
  const same = usable(c.exact.get(typed))
  if (same) return same
  const lower = typed.toLowerCase()
  if (lower === typed) return null
  const e = usable(c.exact.get(lower))
  if (!e) return null
  if (typed === capital(lower)) return { ...e, to: capital(e.to) }
  if (typed === typed.toUpperCase() && (typed.length > 3 || lower === 'teh') && !e.rich) return { ...e, to: e.to.toUpperCase() }
  return null
}

/** True when the text before a word ends a sentence (or is empty). */
export function startsSentence(before: string, exceptions: ReadonlySet<string> = new Set(FIRST_LETTER_EXCEPTIONS)): boolean {
  if (!before.trim()) return true
  if (!/\s$/.test(before)) return false
  const text = before.trimEnd()
  if (!/[.!?]["'”’)\]]*$/.test(text)) return false
  const last = text.split(/\s+/).at(-1)!.replace(/^["'“‘([]+/, '').replace(/["'”’)\]]+$/, '')
  if (!last.endsWith('.')) return true
  if (/\.\.$/.test(last) || /^\p{L}\.$/u.test(last) || /\p{L}\.\p{L}/u.test(last) || exceptions.has(last.toLowerCase())) return false
  return !/^\(?\d{1,3}[.)]$/.test(text)
}

/** Smart quote for a straight quote typed after `before`. */
export const smartQuote = (quote: string, before: string): string => {
  const open = !before || /[\s([{<“‘—–\ufffc]$/u.test(before) || (quote === '"' ? /(^|[\s(])['‘]$/ : /(^|[\s(])["“]$/).test(before)
  return quote === '"' ? open ? '“' : '”' : open ? '‘' : '’'
}

/**
 * Corrections to make after `trigger` was typed. `text` is the paragraph text, `end` the offset where the
 * text before the trigger ends; a typed character sits at `end`, while Enter and Tab have not changed `text`.
 */
export function planAutoCorrect(text: string, end: number, trigger: string, s: AutoCorrectSettings, ctx: AutoCorrectContext): AutoCorrectOp[] {
  // Nothing looks further back than a sentence end, so long paragraphs cost no more than short ones.
  const skip = Math.max(0, end - 800)
  return plan(text.slice(skip, end), trigger, s, ctx).map(op => ({ ...op, from: op.from + skip, to: op.to + skip }))
}
function plan(before: string, trigger: string, s: AutoCorrectSettings, ctx: AutoCorrectContext): AutoCorrectOp[] {
  const c = compile(s), end = before.length, key = trigger === '\n' || trigger === '\t'
  if (!key) {
    if (s.smartQuotes && (trigger === '"' || trigger === "'")) {
      const ops = trigger === '"' ? wordOps(c, before, trigger, s, ctx) : []
      return [...ops, { from: end, to: end + 1, text: smartQuote(trigger, before) }]
    }
    if (s.replaceText && !endsInWord(trigger)) {
      const typed = before + trigger
      const hit = c.immediate.find(e => typed.toLowerCase().endsWith(e.from.toLowerCase()) && !(/^[(\p{L}\p{N}]/u.test(e.from) && /[\p{L}\p{N}]$/u.test(typed.slice(0, -e.from.length))) && !(e.from === '...' && /\.\.\.\.$/.test(typed)))
      if (hit) {
        const from = typed.length - hit.from.length
        return [hit.rich ? { from, to: typed.length, rich: hit.rich, text: hit.to } : { from, to: typed.length, text: hit.to }]
      }
    }
  }
  if (!key && !DELIMITER.test(trigger)) return []
  return wordOps(c, before, trigger, s, ctx)
}

function wordOps(c: Compiled, before: string, trigger: string, s: AutoCorrectSettings, ctx: AutoCorrectContext): AutoCorrectOp[] {
  const end = before.length, space = /\s/.test(trigger)
  const token = /[^\s\ufffc]+$/u.exec(before)
  if (!token) return []
  const ops: AutoCorrectOp[] = []
  // Web and e-mail addresses are finished by a space; nothing else applies to them.
  const address = linkIn(token[0])
  if (address) return space && s.links ? [{ from: token.index + address.from, to: token.index + address.to, mark: 'link', attrs: { href: address.href } }] : []
  if (/^(https?:|ftp:|file:|mailto:|www\.)|\S@\S|^[a-z]:\\|^\\\\/i.test(token[0])) return []

  if (s.boldItalic) {
    const m = /(^|[\s(“"‘'])([*_])([^\s*_](?:[^*_]*[^\s*_])?)\2$/u.exec(before)
    if (m) {
      const from = m.index + m[1].length
      return [{ from: end - 1, to: end, text: '' }, { from: from + 1, to: end - 1, mark: m[2] === '*' ? 'bold' : 'italic' }, { from, to: from + 1, text: '' }]
    }
  }
  if (s.ordinals && ctx.english) {
    const m = /(?:^|[\s(“"‘'—–-])(\d{1,9})(st|nd|rd|th)$/.exec(before)
    if (m) {
      const n = Number(m[1]), teen = n % 100 > 10 && n % 100 < 14
      if (m[2] === (teen ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')) return [{ from: end - 2, to: end, mark: 'vert_align', attrs: { value: 'superscript' } }]
    }
  }
  if (s.fractions) {
    const m = /(?:^|[\s(“"‘'])(1\/2|1\/4|3\/4)$/.exec(before)
    if (m) return [{ from: end - 3, to: end, text: FRACTIONS[m[1]] }]
  }
  if (s.dashes) {
    const tight = /[^\s<>!-](--)[^\s<>!-]+$/u.exec(before)
    const loose = tight ? null : /([^\s-]+) (--?) ([^\s-]\S*)$/u.exec(before)
    if (tight) { const at = tight.index + tight[0].indexOf('--'); ops.push({ from: at, to: at + 2, text: '—' }) }
    else if (loose && !(loose[2] === '-' && /^[\d.,$€£%]+$/.test(loose[1]) && /^[\d.,$€£%]+$/.test(loose[3]))) { const at = loose.index + loose[1].length + 1; ops.push({ from: at, to: at + loose[2].length, text: '–' }) }
  }
  const word = correctWord(c, before, trigger, s, ctx)
  if (word) ops.unshift(word)
  return ops
}

function correctWord(c: Compiled, before: string, trigger: string, s: AutoCorrectSettings, ctx: AutoCorrectContext): AutoCorrectOp | null {
  const end = before.length
  let from = end, typed = '', out: string | null = null
  if (s.replaceText && endsInWord(before)) {
    // Candidates start after a space, or after opening punctuation or a dash glued to the word; longest first.
    const starts: number[] = []
    let spaces = 0
    for (let i = end - 1; i >= 0 && end - i <= 255; i--) {
      if (/[\s\ufffc]/u.test(before[i]) && ++spaces > c.maxWords) break
      if (!/\s/.test(before[i]) && (i === 0 || /[\s\ufffc(["'“‘—–{]/u.test(before[i - 1]))) starts.push(i)
    }
    for (const start of starts.reverse()) {
      const candidate = before.slice(start, end)
      if (/^i$/.test(candidate) && /[.)]/.test(trigger)) continue
      const hit = lookup(c, candidate, ctx.english)
      if (!hit) continue
      if (hit.rich) return { from: start, to: end, rich: hit.rich, text: hit.to }
      from = start; typed = candidate; out = s.smartQuotes ? hit.to.replace(/(?<=\p{L})'(?=\p{L})/gu, '’') : hit.to
      break
    }
  }
  if (out === null) {
    // The word, allowing a full stop typed just before this space ("hello. ").
    const m = /(^|[\s\ufffc("'“‘[{—–])(\p{L}[\p{L}\p{M}'’-]*)(\.?)$/u.exec(before)
    if (!m || m[3] && !/\s/.test(trigger)) return null
    typed = m[2]; from = m.index + m[1].length
    if (m[3] && typed.length === 1) return null
    out = typed
    const own = ctx.knownWord?.(typed) ?? false
    if (!m[3]) {
      if (s.capsLock && ctx.capsLock && /^\p{Ll}\p{Lu}+$/u.test(typed)) out = typed[0].toUpperCase() + typed.slice(1).toLowerCase()
      else if (s.twoInitials && /^\p{Lu}{2}\p{Ll}+$/u.test(typed) && !/^\p{Lu}{2}s$/u.test(typed) && !c.initialCaps.has(typed) && !own) out = typed[0] + typed[1].toLowerCase() + typed.slice(2)
      if (s.days && ctx.english && DAYS.has(out)) out = capital(out)
    }
  }
  const lead = before.slice(0, from).replace(/["'“‘([{]+$/, '')
  const first = !lead.trim()
  if (s.sentences || first && ctx.inTableCell && s.tableCells) {
    const allowed = first && ctx.inTableCell ? s.tableCells : s.sentences
    const deferred = trigger === '.' || typed.length === 1 && trigger === ')'
    if (allowed && !deferred && /^\p{Ll}/u.test(out) && !/\p{Lu}/u.test(typed.slice(1)) && startsSentence(lead, c.firstLetter)) out = capital(out)
  }
  return out === typed ? null : { from, to: from + typed.length, text: out }
}

/** The web or e-mail address in a typed token, without surrounding punctuation. */
export function linkIn(token: string): { from: number; to: number; href: string } | null {
  const lead = /^[("'“‘<[]*/u.exec(token)![0].length
  let body = token.slice(lead).replace(/[.,;:!?"'”’>\]]+$/u, '')
  while (body.endsWith(')') && (body.match(/\(/g)?.length ?? 0) < (body.match(/\)/g)?.length ?? 0)) body = body.slice(0, -1).replace(/[.,;:!?]+$/, '')
  const href = /^https?:\/\/[\p{L}\p{N}[]\S*$/iu.test(body) ? body
    : /^www\.[\p{L}\p{N}-]+(\.[\p{L}\p{N}-]+)+(?::\d+)?([/?#]\S*)?$/iu.test(body) ? `https://${body}`
    : /^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(body) ? body
    : /^[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(\.[\p{L}\p{N}-]+)*\.\p{L}{2,}$/iu.test(body) ? `mailto:${body}` : null
  return href && body ? { from: lead, to: lead + body.length, href } : null
}

/** Apply planned corrections to the paragraph at `pos`. Ranges that touch fields, objects, links or no-proofing text are skipped. */
export function applyAutoCorrect(tr: Transaction, pos: number, ops: AutoCorrectOp[]): boolean {
  let changed = false
  for (const op of [...ops].sort((a, b) => b.from - a.from || b.to - a.to)) {
    const paragraph = tr.doc.nodeAt(pos)
    if (paragraph?.type.name !== 'paragraph') return changed
    const range = mapRange(proofText(paragraph), op.from, op.to)
    if (!range?.editable) continue
    const base = pos + 1
    if ('mark' in op) {
      const type = schema.marks[op.mark]
      for (const piece of range.pieces) {
        if (tr.doc.rangeHasMark(base + piece.from, base + piece.to, type)) continue
        tr.addMark(base + piece.from, base + piece.to, type.create(op.attrs)); changed = true
      }
    } else if ('rich' in op) {
      let nodes: PMNode[]
      try { nodes = op.rich.map(json => schema.nodeFromJSON(json)) } catch { continue }
      if (range.pieces.length !== 1) continue
      tr.replaceWith(base + range.from, base + range.to, nodes); changed = true
    } else changed = replaceProofRange(tr, pos, op.from, op.to, op.text) || changed
  }
  return changed
}

// ---- lists and border lines ------------------------------------------------------------------------

export interface ListTrigger { kind: 'bullet' | 'ordered'; format: NumFormat; text: string; numbers: { format: NumFormat; value: number }[] }
const fromRoman = (s: string): number => { for (let n = 1; n < 400; n++) if (formatNumber(n, 'lowerRoman') === s) return n; return 0 }
const BULLET_GLYPHS: Record<string, string> = { '*': '•', '•': '•', '-': '–', '–': '–', '>': '➢' }
/** The list a marker typed at the start of a paragraph asks for ("*", "1.", "a)", "(i)"). */
export function listTrigger(marker: string): ListTrigger | null {
  const m = marker.trimStart()
  if (BULLET_GLYPHS[m]) return { kind: 'bullet', format: 'bullet', text: BULLET_GLYPHS[m], numbers: [] }
  const n = /^(\(?)(\d{1,3}|[a-z]{1,5}|[A-Z]{1,5})([.)])$/.exec(m)
  if (!n || n[1] && n[3] !== ')') return null
  const value = n[2], lower = value.toLowerCase(), upper = value !== lower, numbers: ListTrigger['numbers'] = []
  if (/^\d/.test(value)) numbers.push({ format: 'decimal', value: Number(value) })
  else {
    const roman = /^[ivxlc]+$/.test(lower) ? fromRoman(lower) : 0
    if (roman) numbers.push({ format: upper ? 'upperRoman' : 'lowerRoman', value: roman })
    if (lower.length === 1) numbers.push({ format: upper ? 'upperLetter' : 'lowerLetter', value: lower.charCodeAt(0) - 96 })
  }
  return numbers.length ? { kind: 'ordered', format: numbers[0].format, text: `${n[1]}%1${n[3]}`, numbers } : null
}
const isUsed = (doc: PMNode, id: string): boolean => {
  let used = false
  doc.descendants(node => { if (node.attrs.numId === id) used = true; return !used && !node.isTextblock })
  return used
}
/**
 * Turn the paragraph at `pos`, whose first `length` positions are the typed marker, into a list item.
 * A number that continues the list above joins it; otherwise only 1, a, A, i or I starts a list, as other
 * numbers are usually just text.
 */
export function applyListTrigger(tr: Transaction, pos: number, length: number, trigger: ListTrigger): boolean {
  const para = tr.doc.nodeAt(pos)
  if (para?.type.name !== 'paragraph' || para.attrs.numId) return false
  const defs = docAttrs(tr.doc).numbering
  const previous = tr.doc.resolve(pos).nodeBefore
  const above = previous?.type.name === 'paragraph' && previous.attrs.numId ? defs.find(d => d.id === previous.attrs.numId) : undefined
  const level = (previous?.attrs.numLevel as number | undefined) ?? 0, aboveLevel = above?.levels[level]
  let numId: string | null = null, numLevel = 0
  if (aboveLevel && trigger.kind === 'bullet' && aboveLevel.format === 'bullet' && aboveLevel.text === trigger.text) { numId = above!.id; numLevel = level }
  else if (aboveLevel && trigger.kind === 'ordered' && aboveLevel.text === trigger.text.replace('%1', `%${level + 1}`)) {
    let count = 0
    const $pos = tr.doc.resolve(pos)
    for (let i = $pos.index() - 1; i >= 0; i--) {
      const n = $pos.parent.child(i)
      if (n.attrs.numId !== above!.id || (n.attrs.numLevel ?? 0) < level) break
      if ((n.attrs.numLevel ?? 0) === level) count++
    }
    if (trigger.numbers.some(n => n.format === aboveLevel.format && n.value === aboveLevel.start + count)) { numId = above!.id; numLevel = level }
  }
  if (!numId) {
    const first = trigger.kind === 'bullet' ? { format: 'bullet' as NumFormat, value: 1 } : trigger.numbers.find(n => n.value === 1)
    if (!first) return false
    const matches = (l: LevelDef) => l.format === first.format && l.text === trigger.text && l.start === 1
    const same = defs.find(d => d.kind === trigger.kind && matches(d.levels[0]))
    // Bullets can share a definition; a numbered list needs its own so that it starts at 1.
    if (same && (trigger.kind === 'bullet' || !isUsed(tr.doc, same.id))) numId = same.id
    else {
      const base = same?.levels ?? (trigger.kind === 'bullet' ? bulletLevels() : orderedLevels())
      const def: NumberingDef = { id: newId('num'), kind: trigger.kind, levels: base.map((l, i) => i ? { ...l } : { ...l, format: first.format, text: trigger.text, start: 1, align: first.format.endsWith('Roman') ? 'right' : 'left' }) }
      tr.setDocAttribute('numbering', [...defs, def])
      numId = def.id
    }
  }
  tr.delete(pos + 1, pos + 1 + length)
  tr.setNodeMarkup(pos, undefined, { ...tr.doc.nodeAt(pos)!.attrs, numId, numLevel, styleId: para.attrs.styleId === 'Normal' ? 'ListParagraph' : para.attrs.styleId })
  return true
}

const LINES: Record<string, BorderEdge> = {
  '-': { style: 'single', width: 0.75, color: '#000000', space: 1 }, _: { style: 'single', width: 1.5, color: '#000000', space: 1 },
  '=': { style: 'double', width: 0.75, color: '#000000', space: 1 }, '*': { style: 'dotted', width: 2.25, color: '#000000', space: 1 }, '#': { style: 'thick', width: 3, color: '#000000', space: 1 }
}
/** The border line that `---`, `___`, `===`, `***` or `###` followed by Enter draws. */
export const borderLine = (text: string): BorderEdge | null => /^([-_=*#])\1{2,}$/.test(text) ? LINES[text[0]] : null
export const richContent = (content: Fragment): unknown[] => (content.toJSON() as unknown[] | null) ?? []
