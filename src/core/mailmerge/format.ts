/** Word's general field switches for merged values: \* text case and number styles, \# numeric pictures, \@ date pictures. */
import { formatDate } from '../model/dates'
import { toLetters, toRoman } from '../model/numbering'

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen']
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']
const ORDINALS: Record<string, string> = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' }
export function cardinal(n: number): string {
  if (n < 20) return ONES[n]
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? '-' + ONES[n % 10] : '')
  if (n < 1000) return ONES[Math.floor(n / 100)] + ' hundred' + (n % 100 ? ' ' + cardinal(n % 100) : '')
  for (const [size, name] of [[1e9, 'billion'], [1e6, 'million'], [1e3, 'thousand']] as const) if (n >= size) return cardinal(Math.floor(n / size)) + ' ' + name + (n % size ? ' ' + cardinal(n % size) : '')
  return String(n)
}
const ordinalWords = (n: number): string => cardinal(n).replace(/[a-z]+$/, w => ORDINALS[w] ?? (w.endsWith('y') ? w.slice(0, -1) + 'ieth' : w + 'th'))
const ordinal = (n: number): string => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')
/** The number in a text value: '$1,234.50' and '(12)' count; '12 Main St' does not. */
export function parseNumber(text: string): number | null {
  const t = text.trim(), negative = /^\(.*\)$/.test(t) || /^[^\d]*-/.test(t)
  const digits = t.replace(/^\(|\)$/g, '').replace(/[\s$€£¥,%+-]/g, '')
  if (!/^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(digits)) return null
  return Number(digits) * (negative ? -1 : 1)
}

/** Apply one \* switch. Number styles leave text that is not a number unchanged. */
export function applyTextFormat(value: string, name: string): string {
  const key = name.toLowerCase()
  if (key === 'upper') return value.toUpperCase()
  if (key === 'lower') return value.toLowerCase()
  if (key === 'firstcap') return value.replace(/\p{L}/u, c => c.toUpperCase())
  if (key === 'caps') return value.toLowerCase().replace(/(^|[^\p{L}\p{N}'’])(\p{L})/gu, (_m, a: string, b: string) => a + b.toUpperCase())
  const n = parseNumber(value)
  if (n === null) return value
  const whole = Math.round(Math.abs(n))
  switch (key) {
    case 'arabic': return String(Math.round(n))
    case 'ordinal': return ordinal(whole)
    case 'roman': return name === name.toLowerCase() ? toRoman(whole) : toRoman(whole).toUpperCase()
    case 'alphabetic': return name === name.toLowerCase() ? toLetters(whole) : toLetters(whole).toUpperCase()
    case 'hex': return whole.toString(16).toUpperCase()
    case 'cardtext': return whole < 1e12 ? cardinal(whole) : value
    case 'ordtext': return whole < 1e12 ? ordinalWords(whole) : value
    case 'dollartext': { const cents = Math.round(Math.abs(n) * 100); return cents < 1e14 ? `${cardinal(Math.floor(cents / 100))} and ${String(cents % 100).padStart(2, '0')}/100` : value }
    default: return value // MERGEFORMAT, CHARFORMAT
  }
}

/** A \# numeric picture: 0 # . , x + - literals, 'quoted text' and positive;negative;zero sections. */
export function formatNumberPicture(value: number, picture: string): string {
  const sections = picture.match(/(?:'[^']*'|[^;'])+/g) ?? [picture]
  const section = value < 0 && sections[1] !== undefined ? sections[1] : value === 0 && sections[2] !== undefined ? sections[2] : sections[0]
  const showSign = value < 0 && sections[1] === undefined
  type Token = { t: 'digit' | 'lit' | 'point' | 'sign'; v: string }
  const tokens: Token[] = []
  let grouping = false
  for (const m of section.matchAll(/'([^']*)'|([0#x])|(\.)|(,)|([+-])|([\s\S])/g)) {
    if (m[1] !== undefined) tokens.push({ t: 'lit', v: m[1] })
    else if (m[2]) tokens.push({ t: 'digit', v: m[2] })
    else if (m[3]) tokens.push({ t: tokens.some(x => x.t === 'point') ? 'lit' : 'point', v: '.' })
    else if (m[4]) { if (tokens.some(t => t.t === 'digit')) grouping = true; else tokens.push({ t: 'lit', v: ',' }) }
    else if (m[5]) tokens.push({ t: 'sign', v: m[5] })
    else tokens.push({ t: 'lit', v: m[6] })
  }
  if (!tokens.some(t => t.t === 'digit')) return tokens.map(t => t.v).join('')
  const point = tokens.findIndex(t => t.t === 'point'), digits = (from: number, to: number) => tokens.slice(from, to).filter(t => t.t === 'digit')
  const intSlots = digits(0, point < 0 ? tokens.length : point), fracSlots = point < 0 ? [] : digits(point, tokens.length)
  const fixed = Math.abs(value).toFixed(Math.min(fracSlots.length, 20)).split('.')
  let whole = fixed[0], fraction = fixed[1] ?? ''
  if (intSlots[0]?.v === 'x') whole = whole.slice(-intSlots.length) // x drops the digits to its left
  const minimum = intSlots.length - Math.max(0, intSlots.findIndex(t => t.v === '0')), zeros = intSlots.some(t => t.v === '0') ? minimum : 0
  if (whole === '0' && !zeros) whole = ''
  whole = whole.padStart(zeros, '0')
  if (grouping) whole = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  // '#' keeps the column width in Word: an unused digit is a space before the number.
  const pad = ' '.repeat(Math.max(0, intSlots.length - whole.replace(/,/g, '').length))
  while (fraction && fracSlots[fraction.length - 1]?.v === '#' && fraction.endsWith('0')) fraction = fraction.slice(0, -1)
  let out = '', slot = 0, signDone = false
  const sign = () => { if (signDone) return ''; signDone = true; return showSign ? '-' : '' }
  tokens.forEach((t, i) => {
    if (t.t === 'sign') { signDone = true; out += value < 0 ? '-' : t.v === '+' ? (value > 0 ? '+' : ' ') : value < 0 ? '-' : ' '; return }
    if (t.t === 'lit') { out += t.v; return }
    if (t.t === 'point') { if (!intSlots.length) out += sign(); if (fraction) out += '.'; return }
    if (point < 0 || i < point) { if (slot++ === 0) out += pad + sign() + whole; return }
    const at = fracSlots.indexOf(t); out += fraction[at] ?? ' '
  })
  return tokens.some(t => t.t === 'sign') || !showSign || out.includes('-') ? out : '-' + out
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
/** Dates as they appear in lists: ISO, M/d/yyyy (or d/M when the first number is over 12), d.M.yyyy, '24 December 2026', with an optional time. */
export function parseDate(text: string): Date | null {
  const t = text.trim()
  let y = 0, m = -1, d = 0, rest = ''
  const year = (s: string) => s.length <= 2 ? Number(s) + (Number(s) < 50 ? 2000 : 1900) : Number(s)
  let x: RegExpExecArray | null
  if ((x = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/.exec(t))) { y = Number(x[1]); m = Number(x[2]); d = Number(x[3]) }
  else if ((x = /^(\d{1,2})([-/.])(\d{1,2})\2(\d{4}|\d{2})(?!\d)/.exec(t))) { const dayFirst = x[2] === '.' || Number(x[1]) > 12; m = Number(x[dayFirst ? 3 : 1]); d = Number(x[dayFirst ? 1 : 3]); y = year(x[4]) }
  else if ((x = /^(?:[a-z]+,\s*)?(\d{1,2})(?:st|nd|rd|th)?[\s-]+([a-z]{3,9})\.?,?[\s-]+(\d{4}|\d{2})(?!\d)/i.exec(t))) { d = Number(x[1]); m = MONTHS.indexOf(x[2].slice(0, 3).toLowerCase()) + 1; y = year(x[3]) }
  else if ((x = /^(?:[a-z]+,\s*)?([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/i.exec(t))) { m = MONTHS.indexOf(x[1].slice(0, 3).toLowerCase()) + 1; d = Number(x[2]); y = Number(x[3]) }
  else if (!(x = /^(?=\d{1,2}:\d\d)/.exec(t))) return null
  rest = t.slice(x[0].length)
  const time = /^[\sT,]*(\d{1,2}):(\d\d)(?::(\d\d))?(?:\.\d+)?\s*([ap]\.?m\.?)?/i.exec(rest)
  let h = time ? Number(time[1]) : 0
  if (time?.[4]) h = h % 12 + (/^p/i.test(time[4]) ? 12 : 0)
  if (m === -1) { const now = new Date(); y = now.getFullYear(); m = now.getMonth() + 1; d = now.getDate() }
  if (m < 1 || m > 12 || d < 1 || d > 31 || h > 23) return null
  const date = new Date(y, m - 1, d, h, time ? Number(time[2]) : 0, time?.[3] ? Number(time[3]) : 0)
  if (y < 100) date.setFullYear(y)
  return date.getDate() === d ? date : null
}
export { formatDate }
