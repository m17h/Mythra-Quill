/**
 * Search patterns: Word's special characters (^p ^t ^# …), Word's wildcards and regular expressions, compiled
 * to one small matcher. The matcher visits each (instruction, position) once, so no pattern can hang on a long
 * document; patterns with back-references, where that is impossible, have a step limit instead.
 */

/** How things that are not text appear in searched text (one character each, so offsets stay the same). */
export const CH = { para: '\r', line: '\v', page: '\f', column: '\x0e', graphic: '\x01', footnote: '\x02', endnote: '\x03', field: '\x13', /** Matches nothing: deleted text and other objects. */ none: '\ufffc' } as const
const PARA = 13, NONE = 0xfffc
const isObject = (c: number): boolean => (c >= 1 && c <= 3) || c === 0x13 || c === NONE

export class FindPatternError extends Error {}
const fail = (message: string): never => { throw new FindPatternError(message) }

type Test = (code: number) => boolean
type Assert = 'wordStart' | 'wordEnd' | 'notWordBefore' | 'notWordAfter' | 'boundary' | 'notBoundary' | 'lineStart' | 'lineEnd'
type Node =
  | { t: 'char'; code?: number; test: Test }
  | { t: 'any' }
  | { t: 'seq'; items: Node[] }
  | { t: 'alt'; items: Node[] }
  | { t: 'repeat'; of: Node; min: number; max: number; greedy: boolean }
  | { t: 'group'; n: number; of: Node }
  | { t: 'back'; n: number }
  | { t: 'assert'; kind: Assert }

const enum Op { Char, Any, Split, Jump, Save, Assert, Back, Match }
interface Instr { op: Op; code?: number; test?: Test; a?: number; b?: number; kind?: Assert }

export interface Pattern { program: Instr[]; groups: number; hasBack: boolean; fold: boolean; /** Needs text joined across paragraphs. */ acrossParagraphs: boolean; /** Set when the pattern is plain text. */ literal: string | null }
export interface PatternMatch { start: number; end: number; /** [start, end] of group 1, 2, …; -1 when it took no part. */ groups: [number, number][] }

const WORD = /[\p{L}\p{N}_]/u
export const isWordChar = (s: string | undefined): boolean => Boolean(s) && WORD.test(s!)
/** Lower case, one character for one character. */
export const foldText = (s: string): string => { const l = s.toLowerCase(); if (l.length === s.length) return l; let out = ''; for (const c of s) { const x = c.toLowerCase(); out += x.length === c.length ? x : c } return out }

const char = (s: string): Node => ({ t: 'char', code: s.charCodeAt(0), test: c => c === s.charCodeAt(0) })
const chars = (s: string): Node[] => Array.from({ length: s.length }, (_, i) => char(s[i]))
const cls = (test: Test): Node => ({ t: 'char', test })
const LETTER = /\p{L}/u, SPACE = /[\s\u00a0]/
const letter: Test = c => LETTER.test(String.fromCharCode(c)), digit: Test = c => c >= 48 && c <= 57, space: Test = c => !isObject(c) && c !== PARA && SPACE.test(String.fromCharCode(c))

/** ^codes shared by searching with and without wildcards. `at` is just after the caret. */
function caretCode(q: string, at: number, wildcards: boolean): { node: Node; next: number } | null {
  const num = /^(?:u(\d{1,5})|0(\d{3})|(\d{2,3}))/.exec(q.slice(at))
  if (num) {
    const code = Number(num[1] ?? num[2] ?? num[3]), next = at + num[0].length
    return { node: code === PARA || code === 10 ? char(CH.para) : char(String.fromCharCode(code)), next }
  }
  const k = q[at], one = (node: Node): { node: Node; next: number } => ({ node, next: at + 1 })
  switch (k) {
    case 'p': return one(char(CH.para))
    case 't': return one(char('\t'))
    case 'l': return one(char(CH.line))
    case 'm': return one(char(CH.page))
    case 'n': return one(char(CH.column))
    case 's': return one(char('\u00a0'))
    case '~': return one(char('\u2011'))
    case '-': return one(char('\u00ad'))
    case '+': return one(char('—'))
    case '=': return one(char('–'))
    case '^': return one(char('^'))
    case 'g': return one(char(CH.graphic))
    case 'f': return one(char(CH.footnote))
    case 'e': return one(char(CH.endnote))
    case 'd': return one(char(CH.field))
  }
  if (wildcards) return null
  if (k === '#') return one(cls(digit))
  if (k === '$') return one(cls(letter))
  if (k === '?') return one({ t: 'any' })
  if (k === 'w') return one({ t: 'repeat', of: cls(space), min: 1, max: Infinity, greedy: true })
  return null
}

function parseLiteral(q: string): Node[] {
  const out: Node[] = []
  for (let i = 0; i < q.length;) {
    const special = q[i] === '^' ? caretCode(q, i + 1, false) : null
    if (special) { out.push(special.node); i = special.next } else out.push(char(q[i++]))
  }
  return out
}

/** Characters of a class: single ones and ranges. */
function classTest(singles: Set<number>, ranges: [number, number][], tests: Test[], negate: boolean, fold: boolean): Test {
  const has = (c: number): boolean => singles.has(c) || ranges.some(([a, b]) => c >= a && c <= b) || tests.some(t => t(c))
  const any = (c: number): boolean => has(c) || (fold && [...new Set([String.fromCharCode(c).toLowerCase(), String.fromCharCode(c).toUpperCase()])].some(s => s.length === 1 && has(s.charCodeAt(0))))
  return negate ? c => !isObject(c) && c !== PARA && !any(c) : any
}

function parseWildcards(q: string): { nodes: Node[]; groups: number } {
  let i = 0, groups = 0
  const seq = (inGroup: boolean): Node[] => {
    const out: Node[] = []
    const repeat = (min: number, max: number, greedy: boolean): void => {
      const of = out.pop()
      if (!of || of.t === 'assert') fail('Put a character or [ ] before @ or { }.')
      out.push({ t: 'repeat', of: of!, min, max, greedy })
    }
    for (; i < q.length;) {
      const c = q[i++]
      if (c === ')') { if (inGroup) return out; fail('There is a ) without a matching (.') }
      else if (c === '(') { const n = ++groups; out.push({ t: 'group', n, of: { t: 'seq', items: seq(true) } }) }
      else if (c === '?') out.push({ t: 'any' })
      else if (c === '*') out.push({ t: 'repeat', of: { t: 'any' }, min: 0, max: Infinity, greedy: false })
      else if (c === '@') repeat(1, Infinity, false)
      else if (c === '<') out.push({ t: 'assert', kind: 'wordStart' })
      else if (c === '>') out.push({ t: 'assert', kind: 'wordEnd' })
      else if (c === '{') {
        const m = /^(\d+)(?:([,;])(\d*))?\}/.exec(q.slice(i))
        if (!m) { fail('Write repeats as {2}, {2,} or {2,5}.'); continue }
        const min = Number(m[1]), max = m[2] ? m[3] ? Number(m[3]) : Infinity : min
        if (max < min || min > 255 || (max !== Infinity && max > 255)) fail('Repeats go from 1 to 255, smallest first.')
        repeat(min, max, true); i += m[0].length
      } else if (c === '[') {
        const negate = q[i] === '!'
        if (negate) i++
        const singles = new Set<number>(), ranges: [number, number][] = []
        const take = (): number => {
          if (q[i] === '\\' && i + 1 < q.length) { i += 2; return q.charCodeAt(i - 1) }
          if (q[i] === '^') { const s = caretCode(q, i + 1, true); if (s?.node.t === 'char' && s.node.code !== undefined) { i = s.next; return s.node.code } }
          return q.charCodeAt(i++)
        }
        let first = true
        while (i < q.length && (q[i] !== ']' || first)) {
          first = false
          const a = take()
          if (q[i] === '-' && i + 1 < q.length && q[i + 1] !== ']') { i++; const b = take(); if (b < a) fail('In [ ], write ranges from low to high, such as [a-z].'); ranges.push([a, b]) } else singles.add(a)
        }
        if (q[i++] !== ']') fail('There is a [ without a matching ].')
        out.push(cls(classTest(singles, ranges, [], negate, false)))
      } else if (c === ']' || c === '}') fail(`Type \\${c} to look for ${c} itself.`)
      else if (c === '\\') {
        if (i >= q.length) fail('Type \\\\ to look for a backslash.')
        const n = q[i++]
        if (/[1-9]/.test(n)) { if (Number(n) > groups) fail(`\\${n} refers to a group that is not there.`); out.push({ t: 'back', n: Number(n) }) } else out.push(char(n))
      } else if (c === '^') {
        const s = caretCode(q, i, true)
        if (s) { out.push(s.node); i = s.next } else if (q[i] && '#$?w&'.includes(q[i])) fail(`^${q[i]} doesn’t work with wildcards.`)
        else out.push(char('^'))
      } else out.push(char(c))
    }
    if (inGroup) fail('There is a ( without a matching ).')
    return out
  }
  return { nodes: seq(false), groups }
}

/** The everyday part of JavaScript's regular expressions. */
function parseRegex(q: string, fold: boolean): { nodes: Node[]; groups: number } {
  let i = 0, groups = 0
  const escapes: Record<string, Test> = {
    d: digit, D: c => !isObject(c) && c !== PARA && !digit(c), w: c => isWordChar(String.fromCharCode(c)), W: c => !isObject(c) && c !== PARA && !isWordChar(String.fromCharCode(c)),
    s: c => space(c) || c === PARA, S: c => !isObject(c) && c !== PARA && !space(c), n: c => c === PARA || c === 11
  }
  const plain: Record<string, string> = { t: '\t', r: CH.para, v: CH.line, f: CH.page }
  const code = (): number => { const m = /^(?:x([0-9a-f]{2})|u([0-9a-f]{4}))/i.exec(q.slice(i)); if (!m) return -1; i += m[0].length; return parseInt(m[1] ?? m[2], 16) }
  const alt = (depth: number): Node => {
    const options: Node[][] = [[]]
    while (i < q.length) {
      const c = q[i++], out = options.at(-1)!
      if (c === ')') { if (!depth) fail('There is a ) without a matching (.'); i--; break }
      if (c === '|') { options.push([]); continue }
      if (c === '(') {
        let n = 0
        if (q[i] === '?') { if (q[i + 1] !== ':') fail('Only ( ) and (?: ) groups work here.'); i += 2 } else n = ++groups
        const of = alt(depth + 1)
        if (q[i++] !== ')') fail('There is a ( without a matching ).')
        out.push(n ? { t: 'group', n, of } : of)
      } else if (c === '[') {
        const negate = q[i] === '^'
        if (negate) i++
        const singles = new Set<number>(), ranges: [number, number][] = [], tests: Test[] = []
        const take = (): number | null => {
          if (q[i] !== '\\') return q.charCodeAt(i++)
          i++
          const h = code(); if (h >= 0) return h
          const e = q[i++]
          if (escapes[e]) { tests.push(escapes[e]); return null }
          return (plain[e] ?? e).charCodeAt(0)
        }
        while (i < q.length && q[i] !== ']') {
          const a = take()
          if (a !== null && q[i] === '-' && i + 1 < q.length && q[i + 1] !== ']') { i++; const b = take(); if (b === null || b < a) fail('In [ ], write ranges from low to high, such as [a-z].'); ranges.push([a, b!]) } else if (a !== null) singles.add(a)
        }
        if (q[i++] !== ']') fail('There is a [ without a matching ].')
        out.push(cls(classTest(singles, ranges, tests, negate, fold)))
      } else if (c === '*' || c === '+' || c === '?' || (c === '{' && /^\d+(,\d*)?\}/.test(q.slice(i)))) {
        let min = c === '+' ? 1 : 0, max = c === '?' ? 1 : Infinity
        if (c === '{') { const m = /^(\d+)(?:(,)(\d*))?\}/.exec(q.slice(i))!; min = Number(m[1]); max = m[2] ? m[3] ? Number(m[3]) : Infinity : min; i += m[0].length; if (max < min || min > 255 || (max !== Infinity && max > 255)) fail('Repeats go up to 255, smallest first.') }
        const greedy = q[i] !== '?'
        if (!greedy) i++
        const of = out.pop()
        if (!of || of.t === 'assert' || of.t === 'repeat') fail(`There is nothing for ${c} to repeat.`)
        out.push({ t: 'repeat', of: of!, min, max, greedy })
      } else if (c === '.') out.push({ t: 'any' })
      else if (c === '^') out.push({ t: 'assert', kind: 'lineStart' })
      else if (c === '$') out.push({ t: 'assert', kind: 'lineEnd' })
      else if (c === '\\') {
        if (i >= q.length) fail('Type \\\\ to look for a backslash.')
        const h = code(); if (h >= 0) { out.push(char(String.fromCharCode(h))); continue }
        const e = q[i++]
        if (e === 'b') out.push({ t: 'assert', kind: 'boundary' }); else if (e === 'B') out.push({ t: 'assert', kind: 'notBoundary' })
        else if (/[1-9]/.test(e)) { if (Number(e) > groups) fail(`\\${e} refers to a group that is not there.`); out.push({ t: 'back', n: Number(e) }) }
        else if (escapes[e]) out.push(cls(escapes[e])); else if (plain[e]) out.push(char(plain[e]))
        else if (/[a-z0-9]/i.test(e)) fail(`\\${e} isn’t supported here.`)
        else out.push(char(e))
      } else out.push(char(c))
    }
    return options.length === 1 ? { t: 'seq', items: options[0] } : { t: 'alt', items: options.map(items => ({ t: 'seq', items })) }
  }
  return { nodes: [alt(0)], groups }
}

const MAX_PROGRAM = 5000
export interface PatternOptions { caseSensitive?: boolean; wholeWord?: boolean; matchPrefix?: boolean; matchSuffix?: boolean; syntax?: 'text' | 'wildcards' | 'regex' }

export function compilePattern(query: string, opts: PatternOptions = {}): Pattern {
  if (query.length > 1000) fail('That is too long to search for.')
  // As in Word, wildcards always match case.
  const syntax = opts.syntax ?? 'text', fold = syntax !== 'wildcards' && !opts.caseSensitive
  const { nodes, groups } = syntax === 'wildcards' ? parseWildcards(query) : syntax === 'regex' ? parseRegex(query, fold) : { nodes: parseLiteral(query), groups: 0 }
  const program: Instr[] = []
  let hasBack = false, across = false
  const emit = (i: Instr): number => { if (program.length >= MAX_PROGRAM) fail('That pattern is too complex.'); program.push(i); return program.length - 1 }
  const gen = (n: Node): void => {
    switch (n.t) {
      case 'char': {
        if (n.code === PARA || (n.code === undefined && n.test(PARA))) across = true
        if (n.code === undefined) { emit({ op: Op.Char, test: n.test }); break }
        const code = fold ? foldText(String.fromCharCode(n.code)).charCodeAt(0) : n.code
        emit({ op: Op.Char, code }); break
      }
      case 'any': emit({ op: Op.Any }); break
      case 'seq': n.items.forEach(gen); break
      case 'alt': {
        const ends: number[] = []
        n.items.forEach((it, i) => {
          if (i === n.items.length - 1) { gen(it); return }
          const split = emit({ op: Op.Split }); program[split].a = program.length; gen(it); ends.push(emit({ op: Op.Jump })); program[split].b = program.length
        })
        for (const e of ends) program[e].a = program.length
        break
      }
      case 'repeat': {
        for (let k = 0; k < n.min; k++) gen(n.of)
        const branch = (at: number, body: number, out: number): void => { program[at].a = n.greedy ? body : out; program[at].b = n.greedy ? out : body }
        if (n.max === Infinity) { const at = emit({ op: Op.Split }), body = program.length; gen(n.of); emit({ op: Op.Jump, a: at }); branch(at, body, program.length) } else {
          const splits: [number, number][] = []
          for (let k = n.min; k < n.max; k++) { const at = emit({ op: Op.Split }); splits.push([at, program.length]); gen(n.of) }
          for (const [at, body] of splits) branch(at, body, program.length)
        }
        break
      }
      case 'group': emit({ op: Op.Save, a: n.n * 2 - 2 }); gen(n.of); emit({ op: Op.Save, a: n.n * 2 - 1 }); break
      case 'back': hasBack = true; emit({ op: Op.Back, a: n.n * 2 - 2 }); break
      case 'assert': emit({ op: Op.Assert, kind: n.kind })
    }
  }
  if (opts.wholeWord || opts.matchPrefix) gen({ t: 'assert', kind: 'notWordBefore' })
  nodes.forEach(gen)
  if (opts.wholeWord || opts.matchSuffix) gen({ t: 'assert', kind: 'notWordAfter' })
  emit({ op: Op.Match })
  const plain = syntax === 'text' && !opts.wholeWord && !opts.matchPrefix && !opts.matchSuffix && nodes.every(n => n.t === 'char' && n.code !== undefined)
  return { program, groups, hasBack, fold, acrossParagraphs: across, literal: plain ? program.slice(0, -1).map(p => String.fromCharCode(p.code!)).join('') : null }
}

const MAX_STEPS = 3_000_000
let seen = new Uint32Array(1024)

/** All matches in `text`, left to right. `allowed[i]` = 0 excludes character i (wrong formatting). */
export function matchText(p: Pattern, text: string, allowed?: Uint8Array | null): PatternMatch[] {
  const out: PatternMatch[] = [], n = text.length, t = p.fold ? foldText(text) : text
  if (!n) return out
  if (p.literal !== null) {
    const w = p.literal
    if (!w) return out
    for (let i = t.indexOf(w); i >= 0;) {
      let ok = true
      if (allowed) for (let k = i; k < i + w.length; k++) if (!allowed[k]) { ok = false; break }
      if (ok) out.push({ start: i, end: i + w.length, groups: [] })
      i = t.indexOf(w, ok ? i + w.length : i + 1)
    }
    return out
  }
  const { program } = p, width = n + 1, words = ((program.length * width) >> 5) + 1
  if (!p.hasBack) { if (seen.length < words) seen = new Uint32Array(words); else seen.fill(0, 0, words) }
  const caps = new Int32Array(p.groups * 2), stack: number[] = []
  let steps = 0
  const word = (i: number): boolean => i >= 0 && i < n && isWordChar(text[i])
  const holds = (kind: Assert, i: number): boolean => {
    switch (kind) {
      case 'wordStart': return word(i) && !word(i - 1)
      case 'wordEnd': return word(i - 1) && !word(i)
      case 'notWordBefore': return !word(i - 1)
      case 'notWordAfter': return !word(i)
      case 'boundary': return word(i - 1) !== word(i)
      case 'notBoundary': return word(i - 1) === word(i)
      case 'lineStart': return i === 0 || text.charCodeAt(i - 1) === PARA || text.charCodeAt(i - 1) === 11
      case 'lineEnd': return i === n || text.charCodeAt(i) === PARA || text.charCodeAt(i) === 11
    }
  }
  const run = (start: number): number => {
    caps.fill(-1); stack.length = 0; stack.push(0, start)
    while (stack.length) {
      let pos = stack.pop()!, pc = stack.pop()!
      if (pc < 0) { caps[-pc - 1] = pos; continue }
      for (;;) {
        if (p.hasBack) { if (++steps > MAX_STEPS) fail('That pattern is too complex for this document. Try a more specific one.') } else {
          const bit = pc * width + pos
          if (seen[bit >> 5] & (1 << (bit & 31))) break
          seen[bit >> 5] |= 1 << (bit & 31)
        }
        const ins = program[pc]
        if (ins.op === Op.Char || ins.op === Op.Any) {
          if (pos >= n || (allowed && !allowed[pos])) break
          const c = t.charCodeAt(pos)
          if (ins.op === Op.Char) { if (c === NONE || !(ins.code !== undefined ? c === ins.code : ins.test!(c))) break } else {
            if (isObject(c) || c === PARA) break
            // An emoji is one character to the person typing "?".
            if (c >= 0xd800 && c < 0xdc00 && pos + 1 < n && (!allowed || allowed[pos + 1])) pos++
          }
          pos++; pc++
        } else if (ins.op === Op.Split) { stack.push(ins.b!, pos); pc = ins.a! }
        else if (ins.op === Op.Jump) pc = ins.a!
        else if (ins.op === Op.Save) { stack.push(-ins.a! - 1, caps[ins.a!]); caps[ins.a!] = pos; pc++ }
        else if (ins.op === Op.Assert) { if (!holds(ins.kind!, pos)) break; pc++ }
        else if (ins.op === Op.Back) {
          const a = caps[ins.a!], b = caps[ins.a! + 1]
          if (a < 0 || b < 0 || t.substr(pos, b - a) !== t.slice(a, b)) break
          pos += b - a; pc++
        } else return pos
      }
    }
    return -1
  }
  const lead = program[0].op === Op.Char && program[0].code !== undefined ? String.fromCharCode(program[0].code) : null
  for (let i = 0; i < n;) {
    if (lead) { i = t.indexOf(lead, i); if (i < 0) break }
    const end = run(i)
    if (end <= i) {
      if (end === i && !p.hasBack) for (let pc = 0; pc < program.length; pc++) { const bit = pc * width + i; seen[bit >> 5] &= ~(1 << (bit & 31)) }
      i++
      continue
    }
    out.push({ start: i, end, groups: Array.from({ length: p.groups }, (_, g) => [caps[g * 2], caps[g * 2 + 1]] as [number, number]) })
    // What was tried from `end` belongs to this match; the next one starts there afresh.
    if (!p.hasBack) for (let pc = 0; pc < program.length; pc++) { const bit = pc * width + end; seen[bit >> 5] &= ~(1 << (bit & 31)) }
    i = end
  }
  return out
}
