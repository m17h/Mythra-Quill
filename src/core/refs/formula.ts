/** Table formulas (Word's "=" field): tokenizer, recursive-descent parser, evaluation and number formats. No eval. */

export class FormulaError extends Error { constructor(message: string, /** The formula uses something Quill cannot compute; keep the old result. */ readonly unsupported = false) { super(message) } }
const syntax = (): never => { throw new FormulaError('!Syntax Error') }

export type Direction = 'ABOVE' | 'BELOW' | 'LEFT' | 'RIGHT'
export interface CellRange { from: { row: number | null; col: number | null }; to: { row: number | null; col: number | null } }
export interface FormulaContext {
  /** Numbers in the cells next to the formula. */
  positional(dir: Direction): number[]
  /** Numbers in a range; rows and columns are zero-based, null = the whole row/column. */
  range(range: CellRange): number[]
  /** Text value of a bookmark, or undefined. */
  bookmark?(name: string): string | undefined
}
type Expr =
  | { k: 'num'; v: number } | { k: 'dir'; dir: Direction } | { k: 'range'; range: CellRange; single: boolean } | { k: 'name'; name: string }
  | { k: 'un'; op: '-' | '+' | '%'; e: Expr } | { k: 'bin'; op: string; a: Expr; b: Expr } | { k: 'call'; fn: string; args: Expr[] }

const FUNCTIONS: Record<string, [min: number, max: number]> = { ABS: [1, 1], AND: [2, 2], AVERAGE: [1, 255], COUNT: [1, 255], DEFINED: [1, 1], FALSE: [0, 0], IF: [3, 3], INT: [1, 1], MAX: [1, 255], MIN: [1, 255], MOD: [2, 2], NOT: [1, 1], OR: [2, 2], PRODUCT: [1, 255], ROUND: [2, 2], SIGN: [1, 1], SUM: [1, 255], TRUE: [0, 0] }
export const FORMULA_FUNCTIONS = Object.keys(FUNCTIONS)
const DIRS = new Set(['ABOVE', 'BELOW', 'LEFT', 'RIGHT'])

type Token = { t: 'num'; v: number } | { t: 'id'; v: string } | { t: 'op'; v: string }
function tokenize(src: string): Token[] {
  const out: Token[] = []
  const re = /\s*(?:(\d+(?:,\d{3}(?!\d))*(?:\.\d+)?|\.\d+)|([\p{L}_][\p{L}\p{N}_]*)|(<=|>=|<>|[-+*/^%=<>(),;:$]))/uy
  let at = 0
  src = src.trimEnd()
  while (at < src.length) {
    re.lastIndex = at
    const m = re.exec(src)
    if (!m) return syntax()
    // "SUM(1,234)" is two arguments; thousands separators are only read outside parentheses.
    if (m[1] !== undefined) {
      const inside = out.some(x => x.t === 'op' && x.v === '(')
      const text = inside && m[1].includes(',') ? m[1].slice(0, m[1].indexOf(',')) : m[1]
      out.push({ t: 'num', v: Number(text.replace(/,/g, '')) }); at = re.lastIndex - (m[1].length - text.length); continue
    }
    if (m[2] !== undefined) out.push({ t: 'id', v: m[2] }); else if (m[3] !== '$') out.push({ t: 'op', v: m[3] })
    at = re.lastIndex
  }
  return out
}
const column = (letters: string): number => [...letters.toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1
export const columnName = (index: number): string => (index >= 26 ? columnName(Math.floor(index / 26) - 1) : '') + String.fromCharCode(65 + index % 26)
export const cellName = (row: number, col: number): string => columnName(col) + (row + 1)

/** Parse the expression after "=". Throws FormulaError on bad input. */
export function parseFormula(source: string): Expr {
  const tokens = tokenize(source.replace(/^\s*=/, '')); let i = 0, depth = 0
  const op = (...ops: string[]): string | null => { const t = tokens[i]; if (t?.t === 'op' && ops.includes(t.v)) { i++; return t.v } return null }
  const expect = (v: string) => { if (!op(v)) syntax() }
  const binary = (next: () => Expr, ...ops: string[]) => (): Expr => { let a = next(); for (let o = op(...ops); o; o = op(...ops)) a = { k: 'bin', op: o, a, b: next() }; return a }
  const ref = (t: Token | undefined): { row: number | null; col: number | null } | null => {
    if (t?.t === 'num' && Number.isInteger(t.v) && t.v > 0) return { row: t.v - 1, col: null }
    const m = t?.t === 'id' ? /^([A-Za-z]{1,2})(\d{1,5})?$/.exec(t.v) : null
    return m && m[2] !== '0' ? { col: column(m[1]), row: m[2] ? Number(m[2]) - 1 : null } : null
  }
  const primary = (): Expr => {
    if (++depth > 200) syntax()
    try {
      const t = tokens[i++]
      if (!t) return syntax()
      if (t.t === 'op') { if (t.v !== '(') return syntax(); const e = comparison(); expect(')'); return e }
      const next = tokens[i]
      if (next?.t === 'op' && next.v === ':') { const from = ref(t), to = ref(tokens[i + 1]); if (!from || !to || (from.row === null) !== (to.row === null) || (from.col === null) !== (to.col === null)) return syntax(); i += 2; return { k: 'range', range: { from, to }, single: false } }
      if (t.t === 'num') return { k: 'num', v: t.v }
      const name = t.v.toUpperCase()
      if (next?.t === 'op' && next.v === '(') {
        const spec = FUNCTIONS[name]
        if (!spec) return syntax()
        i++
        const args: Expr[] = []
        if (!op(')')) { do args.push(comparison()); while (op(',', ';')); expect(')') }
        if (args.length < spec[0] || args.length > spec[1]) return syntax()
        return { k: 'call', fn: name, args }
      }
      if (name === 'TRUE' || name === 'FALSE') return { k: 'num', v: name === 'TRUE' ? 1 : 0 }
      if (DIRS.has(name)) return { k: 'dir', dir: name as Direction }
      const cell = ref(t)
      if (cell && cell.row !== null) return { k: 'range', range: { from: cell, to: cell }, single: true }
      // "Table1 A1:B2" points into another, bookmarked table.
      if (next && next.t !== 'op') throw new FormulaError('References to other tables are not supported', true)
      return { k: 'name', name: t.v }
    } finally { depth-- }
  }
  const postfix = (): Expr => { let e = primary(); while (op('%')) e = { k: 'un', op: '%', e }; return e }
  const power = (): Expr => { const a = postfix(); return op('^') ? { k: 'bin', op: '^', a, b: unary() } : a }
  const unary = (): Expr => { const o = op('-', '+'); if (!o) return power(); if (++depth > 200) syntax(); const e: Expr = { k: 'un', op: o as '-', e: unary() }; depth--; return e }
  const product = binary(unary, '*', '/'), sum = binary(product, '+', '-'), comparison: () => Expr = binary(sum, '=', '<>', '<=', '>=', '<', '>')
  const e = comparison()
  if (i !== tokens.length) syntax()
  return e
}

export function evaluateFormula(expr: Expr, ctx: FormulaContext): number {
  const listOf = (e: Expr): number[] => e.k === 'dir' ? ctx.positional(e.dir) : e.k === 'range' ? ctx.range(e.range) : [value(e)]
  const clean = (n: number) => { if (!Number.isFinite(n)) throw new FormulaError('!Syntax Error'); return n }
  const divide = (a: number, b: number) => { if (b === 0) throw new FormulaError('!Zero Divide'); return a / b }
  const total = (l: number[]) => l.reduce((a, b) => a + b, 0)
  function value(e: Expr): number {
    switch (e.k) {
      case 'num': return e.v
      // Outside a function Word adds the cells up.
      case 'dir': case 'range': return total(listOf(e))
      case 'name': { const text = ctx.bookmark?.(e.name); if (text === undefined) throw new FormulaError(`!Undefined Bookmark, ${e.name.toUpperCase()}`); return cellNumber(text) ?? 0 }
      case 'un': return e.op === '%' ? value(e.e) / 100 : e.op === '-' ? -value(e.e) : value(e.e)
      case 'bin': {
        const a = value(e.a), b = value(e.b)
        switch (e.op) {
          case '+': return a + b; case '-': return a - b; case '*': return a * b; case '/': return divide(a, b); case '^': return clean(a ** b)
          case '=': return Number(near(a, b)); case '<>': return Number(!near(a, b)); case '<': return Number(a < b); case '>': return Number(a > b); case '<=': return Number(a <= b || near(a, b)); default: return Number(a >= b || near(a, b))
        }
      }
      case 'call': {
        const args = () => e.args.flatMap(listOf), arg = (i: number) => value(e.args[i])
        switch (e.fn) {
          case 'SUM': return total(args()); case 'COUNT': return args().length
          case 'AVERAGE': { const l = args(); return l.length ? total(l) / l.length : 0 }
          case 'MIN': { const l = args(); return l.length ? l.reduce((a, b) => Math.min(a, b)) : 0 } case 'MAX': { const l = args(); return l.length ? l.reduce((a, b) => Math.max(a, b)) : 0 }
          case 'PRODUCT': { const l = args(); return l.length ? l.reduce((a, b) => a * b, 1) : 0 }
          case 'ABS': return Math.abs(arg(0)); case 'INT': return Math.trunc(arg(0)); case 'SIGN': return Math.sign(arg(0))
          case 'ROUND': return round(arg(0), Math.trunc(arg(1))); case 'MOD': { const a = arg(0), b = arg(1); return a - b * Math.trunc(divide(a, b)) }
          case 'IF': return arg(0) !== 0 ? arg(1) : arg(2)
          case 'AND': return Number(arg(0) !== 0 && arg(1) !== 0); case 'OR': return Number(arg(0) !== 0 || arg(1) !== 0); case 'NOT': return Number(arg(0) === 0)
          case 'TRUE': return 1; case 'FALSE': return 0
          case 'DEFINED': try { arg(0); return 1 } catch { return 0 }
        }
        return syntax()
      }
    }
  }
  return clean(value(expr))
}
const near = (a: number, b: number) => Math.abs(a - b) <= 1e-12 * Math.max(1, Math.abs(a), Math.abs(b))
/** Half away from zero on the decimal value people see (1.005 -> 1.01). */
export function round(n: number, digits: number): number {
  if (!Number.isFinite(n) || digits > 12) return n
  const shifted = Number(`${Math.abs(n)}e${digits}`)
  if (!Number.isFinite(shifted)) { const p = 10 ** digits; return Math.sign(n) * Math.round(Math.abs(n) * p) / p }
  return Math.sign(n) * Number(`${Math.round(Number(shifted.toPrecision(15)))}e${-digits}`)
}

const NUMBER = /^[\s\p{Sc}]*([-+−]?)[\s\p{Sc}]*(\()?[\s\p{Sc}]*([-+−]?)(\d{1,3}(?:[,\u00a0\u202f ]\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?|\.\d+)\s*\p{Sc}?\s*(%)?\s*(\))?(?:\s*[\p{L}°²³/.]{0,12})?\s*$/u
/** The number a table cell holds: "$1,200.50", "(35)" = -35, "12%" = 0.12, "8 kg". Null for text and blanks. */
export function cellNumber(text: string): number | null {
  const m = NUMBER.exec(text.trim())
  if (!m) return null
  const n = Number(m[4].replace(/[,\u00a0\u202f ]/g, '')) / (m[5] ? 100 : 1)
  return /[-−]/.test(m[1] + m[3]) || m[2] && m[6] ? -n : n
}

/** Formats offered by the Formula dialog (Word's list plus percent with decimals). */
export const NUMBER_FORMATS = ['#,##0', '#,##0.00', '$#,##0.00;($#,##0.00)', '0', '0%', '0.00', '0.00%']
/** Word numeric picture (`\# "..."`): 0, #, x, comma, decimal point, literal text, 'quoted', %, and positive;negative;zero parts. */
export function formatFormula(n: number, picture?: string | null): string {
  if (!picture) return String(round(n, 2)).replace(/e\+?(-?\d+)$/, 'E$1')
  const parts = splitPicture(picture)
  let part = parts[0], magnitude = n
  if (n < 0 && parts[1] !== undefined) { part = parts[1]; magnitude = -n } else if (n === 0 && parts[2] !== undefined) part = parts[2]
  const literals: string[] = [], pic = part.replace(/'([^']*)'/g, (_, s: string) => { literals.push(s); return String.fromCharCode(0xe000 + literals.length - 1) })
  const restore = (s: string) => s.replace(/[\ue000-\uf8ff]/g, c => literals[c.charCodeAt(0) - 0xe000] ?? c)
  const m = /[#0x](?:[#0x,]*)(?:\.[#0x]*)?|\.[#0x]+/.exec(pic)
  if (!m) return restore(pic)
  const mask = m[0], dot = mask.indexOf('.'), whole = dot < 0 ? mask : mask.slice(0, dot), decimals = dot < 0 ? '' : mask.slice(dot + 1)
  const scaled = round(/%/.test(pic) ? magnitude * 100 : magnitude, decimals.length), negative = scaled < 0
  let [int, frac = ''] = Math.abs(scaled).toFixed(decimals.length).split('.')
  const min = (whole.match(/0/g) ?? []).length
  if (int === '0' && !min) int = ''
  int = int.padStart(min, '0')
  if (whole.includes(',')) int = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  while (frac && decimals[frac.length - 1] === '#' && frac.endsWith('0')) frac = frac.slice(0, -1)
  const body = int + (frac ? `.${frac}` : '')
  let before = pic.slice(0, m.index); const after = pic.slice(m.index + mask.length)
  if (/[-+]\s*\p{Sc}?\s*$/u.test(before)) { before = before.replace(/[-+](?=\s*\p{Sc}?\s*$)/u, c => negative ? '-' : c === '+' ? '+' : ' ') } else if (negative) before = `-${before}`
  return restore(before + body + after)
}
function splitPicture(p: string): string[] { const out = ['']; let quoted = false; for (const c of p) { if (c === "'") quoted = !quoted; if (c === ';' && !quoted) out.push(''); else out[out.length - 1] += c } return out }

/** "=SUM(ABOVE) \# "#,##0.00"" to its expression and number format, and back. */
export function parseFormulaCode(instruction: string): { expression: string; format: string | null } | null {
  const m = /^\s*=\s*([^\\]*?)\s*((?:\\[\s\S]*)?)$/.exec(instruction)
  if (!m) return null
  const f = /\\#\s*(?:"([^"]*)"|([^\s\\]+))/.exec(m[2])
  return { expression: m[1], format: f ? f[1] ?? f[2] : null }
}
export const buildFormulaCode = (expression: string, format?: string | null): string => `=${expression.replace(/^\s*=\s*/, '').trim()}${format ? ` \\# "${format.replace(/"/g, "'")}"` : ''}`
