/**
 * Word merge fields: reading field codes (with nested fields written as `{ MERGEFIELD City }`) and computing
 * their value for a record. Pure text in, text out; merge.ts puts the results into documents.
 */
import { applyTextFormat, formatDate, formatNumberPicture, parseDate, parseNumber } from './format'
import { columnOf, compareValues, type FieldMapping, type RecipientList, type StandardField } from './recipients'

export const MERGE_FIELD_TYPES = new Set(['MERGEFIELD', 'ADDRESSBLOCK', 'GREETINGLINE', 'IF', 'SKIPIF', 'NEXT', 'NEXTIF', 'MERGEREC', 'MERGESEQ'])
export const isMergeField = (fieldType: unknown): boolean => MERGE_FIELD_TYPES.has(String(fieldType).toUpperCase())

type Part = string | { code: string }
interface Arg { parts: Part[]; quoted: boolean }
/** Split a field code into arguments, respecting quotes and nested braces. */
export function splitCode(code: string): Arg[] {
  const args: Arg[] = []
  let i = 0
  const nested = (): Part => { let depth = 0; const start = i + 1; for (; i < code.length; i++) { if (code[i] === '{') depth++; else if (code[i] === '}' && !--depth) { i++; break } } return { code: code.slice(start, depth ? code.length : i - 1).trim() } }
  while (i < code.length) {
    if (/\s/.test(code[i])) { i++; continue }
    const arg: Arg = { parts: [], quoted: false }
    const add = (c: string) => { const last = arg.parts.length - 1; if (typeof arg.parts[last] === 'string') arg.parts[last] += c; else arg.parts.push(c) }
    if (/["“”]/.test(code[i])) {
      arg.quoted = true; i++
      while (i < code.length && !/["“”]/.test(code[i])) {
        if (code[i] === '{') arg.parts.push(nested())
        else if (code[i] === '\\' && /["\\]/.test(code[i + 1] ?? '')) { add(code[i + 1]); i += 2 }
        else add(code[i++])
      }
      i++
    } else while (i < code.length && !/\s/.test(code[i])) {
      if (code[i] === '{') arg.parts.push(nested())
      else if (/["“”]/.test(code[i])) break
      else if (code[i] === '\\' && arg.parts.length) break
      else { add(code[i++]); if (/^\\[@#*]$/.test(String(arg.parts[0]))) break } // \@"d MMM" and \*Upper need no space
    }
    args.push(arg)
  }
  return args
}
const literal = (a: Arg | undefined): string => a?.parts.map(p => typeof p === 'string' ? p : '').join('') ?? ''
/** Quote text for a field code. */
export const quoteArg = (s: string): string => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`

/** Where a merge currently is. NEXT and NEXTIF move it. */
export interface MergeCursor {
  list: RecipientList
  /** Row numbers in merge order. */
  rows: readonly number[]
  /** Position in `rows`; past the end every field is empty. */
  index: number
  /** Count of records merged so far (MERGESEQ). */
  sequence: number
  now?: Date
}
export interface FieldOutcome { text: string; skip?: boolean; next?: boolean }

export const fieldValue = (cursor: MergeCursor, name: string): string | undefined => {
  const col = columnOf(cursor.list, name)
  if (col < 0) { const mapped = mappedName(name, cursor.list.mapping); if (mapped) return fieldValue({ ...cursor, list: { ...cursor.list, mapping: {} } }, mapped); return undefined }
  const row = cursor.rows[cursor.index]
  return row === undefined ? '' : cursor.list.rows[row][col]
}
/** Address block placeholders (<<_FIRST0_>>) and standard names map through Match Fields. */
const mappedName = (name: string, mapping: FieldMapping): string | undefined => mapping[name as StandardField]

const wildcard = (pattern: string): RegExp => new RegExp('^' + pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[\\s\\S]*').replace(/\?/g, '[\\s\\S]') + '$')
/** Word's IF comparison: numbers as numbers, text exactly (with * and ? in the right-hand side of = and <>). */
export function compare(left: string, op: string, right: string): boolean {
  const a = parseNumber(left), b = parseNumber(right)
  if (op === '=' || op === '<>') {
    const same = a !== null && b !== null ? a === b : /[*?]/.test(right) ? wildcard(right).test(left) : left === right
    return op === '=' ? same : !same
  }
  const d = a !== null && b !== null ? a - b : left === '' || right === '' ? Number(left !== '') - Number(right !== '') : compareValues(left, right)
  return op === '<' ? d < 0 : op === '>' ? d > 0 : op === '<=' ? d <= 0 : d >= 0
}

export function evaluate(code: string, cursor: MergeCursor): FieldOutcome {
  const args = splitCode(code), type = literal(args[0]).toUpperCase()
  const value = (a: Arg | undefined): string => a?.parts.map(p => typeof p === 'string' ? p : evaluate(p.code, cursor).text).join('') ?? ''
  // Positional arguments and switches (\b \f \e \@ \# \* \l \c take a value, others are flags).
  const plain: Arg[] = [], switches = new Map<string, string>(), stars: string[] = []
  for (let i = 1; i < args.length; i++) {
    const name = !args[i].quoted && /^\\(.)$/.exec(literal(args[i]))?.[1].toLowerCase()
    if (!name) { plain.push(args[i]); continue }
    if (!'bf@#*elc'.includes(name)) { switches.set(name, ''); continue }
    const v = value(args[++i])
    if (name === '*') stars.push(v); else switches.set(name, v)
  }
  const format = (text: string): string => {
    let out = text
    if (switches.has('#') && out.trim()) { const n = parseNumber(out); if (n !== null) out = formatNumberPicture(n, switches.get('#')!) }
    if (switches.has('@') && out.trim()) { const d = parseDate(out); if (d) out = formatDate(d, switches.get('@')!) }
    for (const s of stars) out = applyTextFormat(out, s)
    return out
  }
  switch (type) {
    case 'MERGEFIELD': {
      const name = plain.map(value).join(' '), raw = fieldValue(cursor, name)
      if (raw === undefined) return { text: `«${name}»` }
      const text = format(raw)
      return { text: text ? (switches.get('b') ?? '') + text + (switches.get('f') ?? '') : '' }
    }
    case 'IF': case 'SKIPIF': case 'NEXTIF': {
      const yes = compare(value(plain[0]), literal(plain[1]), value(plain[2]))
      if (type === 'SKIPIF') return { text: '', skip: yes }
      if (type === 'NEXTIF') return { text: '', next: yes }
      return { text: format(value(plain[yes ? 3 : 4])) }
    }
    case 'NEXT': return { text: '', next: true }
    case 'MERGEREC': return { text: format(String((cursor.rows[cursor.index] ?? -1) + 1)) }
    case 'MERGESEQ': return { text: format(String(cursor.sequence)) }
    case 'ADDRESSBLOCK': return { text: addressBlock(switches.get('f') || DEFAULT_ADDRESS, { country: switches.get('c') ?? '1', exclude: switches.get('e') ?? '' }, cursor) }
    case 'GREETINGLINE': return { text: greeting(switches.get('f') || DEFAULT_GREETING, switches.get('e') ?? 'Dear Sir or Madam,', cursor) }
    case 'DATE': case 'TIME': return { text: format(formatDate(cursor.now ?? new Date(), type === 'TIME' ? 'h:mm am/pm' : 'M/d/yyyy')) }
    case 'QUOTE': return { text: format(plain.map(value).join('')) }
    default: return { text: '' }
  }
}

// ----- ADDRESSBLOCK and GREETINGLINE templates -----
// Word's \f format: <<_FIRST0_>> placeholders; the text before a placeholder inside << >> only shows when the field has a value.
const PLACEHOLDER: Record<string, StandardField> = {
  TITLE0: 'title', NICK0: 'nickname', FIRST0: 'firstName', MIDDLE0: 'middleName', LAST0: 'lastName', SUFFIX0: 'suffix',
  TITLE1: 'spouseTitle', NICK1: 'spouseFirstName', FIRST1: 'spouseFirstName', LAST1: 'spouseLastName',
  COMPANY: 'company', STREET1: 'address1', STREET2: 'address2', CITY: 'city', STATE: 'state', POSTAL: 'postalCode', COUNTRY: 'country'
}
export const NAME_FORMATS: [string, string][] = [
  ['Joshua Randall Jr.', '<<_FIRST0_>><< _LAST0_>><< _SUFFIX0_>>'],
  ['Mr. Joshua Randall Jr.', '<<_TITLE0_>><< _FIRST0_>><< _LAST0_>><< _SUFFIX0_>>'],
  ['Mr. Josh Q. Randall Jr.', '<<_TITLE0_>><< _FIRST0_>><< _MIDDLE0_>><< _LAST0_>><< _SUFFIX0_>>'],
  ['Joshua Q. Randall Jr.', '<<_FIRST0_>><< _MIDDLE0_>><< _LAST0_>><< _SUFFIX0_>>'],
  ['Joshua', '<<_FIRST0_>>'],
  ['Randall', '<<_LAST0_>>'],
  ['Mr. Randall Jr.', '<<_TITLE0_>><< _LAST0_>><< _SUFFIX0_>>']
]
const NAME_ONLY = NAME_FORMATS[0][1]
const PLACE = '<<_STREET1_\n>><<_STREET2_\n>><<_CITY_>><<, _STATE_>><< _POSTAL_>>'
export interface AddressOptions { name: string | null; company: boolean; address: boolean; /** 'never', 'always', or 'other' = only when it differs from `country`. */ countryMode: 'never' | 'always' | 'other'; country: string }
export const DEFAULT_ADDRESS_OPTIONS: AddressOptions = { name: NAME_FORMATS[1][1], company: true, address: true, countryMode: 'always', country: '' }
const addressTemplate = (o: AddressOptions): string => (o.name ? `${o.name}<<\n>>` : '') + (o.company ? '<<_COMPANY_\n>>' : '') + (o.address ? PLACE : '') + (o.countryMode === 'never' ? '' : '<<\n_COUNTRY_>>')
const DEFAULT_ADDRESS = addressTemplate(DEFAULT_ADDRESS_OPTIONS)
export const addressBlockCode = (o: AddressOptions): string => `ADDRESSBLOCK \\f ${quoteArg(addressTemplate(o))} \\l 1033 \\c ${{ never: 0, always: 1, other: 2 }[o.countryMode]}${o.countryMode === 'other' ? ` \\e ${quoteArg(o.country)}` : ''}`

/** Fill `<<before_NAME0_after>>` groups. A group whose field is empty disappears, including the text around it. */
function fillTemplate(template: string, cursor: MergeCursor, hide: ReadonlySet<string> = new Set()): { text: string; filled: number } {
  let filled = 0
  const text = template.replace(/<<([\s\S]*?)>>/g, (_m, inner: string) => {
    const name = /_([A-Z]+\d?)_/.exec(inner)
    if (!name) return inner
    const field = PLACEHOLDER[name[1]]
    const column = field && cursor.list.mapping[field]
    const v = !column || hide.has(name[1]) ? '' : fieldValue(cursor, column) ?? ''
    if (!v.trim()) return ''
    filled++
    return inner.replace(name[0], () => v.trim())
  })
  return { text, filled }
}
function addressBlock(template: string, options: { country: string; exclude: string }, cursor: MergeCursor): string {
  const country = cursor.list.mapping.country ? fieldValue(cursor, cursor.list.mapping.country) ?? '' : ''
  const same = options.exclude.split(/[,;]/).some(c => c.trim() && c.trim().toLowerCase() === country.trim().toLowerCase())
  const hide = new Set(options.country === '0' || options.country === '2' && same ? ['COUNTRY'] : [])
  // Punctuation left behind by empty fields, then empty lines.
  return fillTemplate(template, cursor, hide).text.split(/\r\n?|\n/).map(l => l.replace(/^[\s,]+|\s+$/g, '')).filter(Boolean).join('\n')
}
export interface GreetingOptions { before: string; name: string; after: string; fallback: string }
export const GREETING_NAMES: [string, string][] = [
  ['Mr. Randall', '<<_TITLE0_ >><<_LAST0_>>'], ['Joshua', '<<_FIRST0_>>'], ['Joshua Randall', '<<_FIRST0_ >><<_LAST0_>>'], ['Mr. Joshua Randall', '<<_TITLE0_ >><<_FIRST0_ >><<_LAST0_>>'],
  ['Joshua and Cristina', '<<_FIRST0_>><< and _FIRST1_>>'], ['Mr. and Mrs. Randall', '<<_TITLE0_ >><<and _TITLE1_ >><<_LAST0_>>']
]
export const DEFAULT_GREETING_OPTIONS: GreetingOptions = { before: 'Dear', name: GREETING_NAMES[0][1], after: ',', fallback: 'Dear Sir or Madam,' }
const greetingTemplate = (o: GreetingOptions): string => `${o.before ? `<<_BEFORE_ ${o.before} >>` : ''}${o.name}${o.after ? `<<_AFTER_ ${o.after}>>` : ''}`
const DEFAULT_GREETING = greetingTemplate(DEFAULT_GREETING_OPTIONS)
export const greetingLineCode = (o: GreetingOptions): string => `GREETINGLINE \\f ${quoteArg(greetingTemplate(o))} \\l 1033${o.fallback ? ` \\e ${quoteArg(o.fallback)}` : ''}`
function greeting(template: string, fallback: string, cursor: MergeCursor): string {
  // Word writes the salutation words as <<_BEFORE_ Dear>> and <<_AFTER_ ,>>.
  const plain = template.replace(/<<\s*_(BEFORE|AFTER)_ ?([\s\S]*?)>>/g, (_m, _k, words: string) => words)
  const { text, filled } = fillTemplate(plain, cursor)
  const needsLast = /_LAST0_/.test(template) && !(cursor.list.mapping.lastName && (fieldValue(cursor, cursor.list.mapping.lastName) ?? '').trim())
  return filled && !needsLast ? text.replace(/\s+([,:;!.])/g, '$1').replace(/ {2,}/g, ' ').trim() : fallback
}

/** What a merge field shows in the main document while results are not previewed. */
export function fieldLabel(fieldType: string, code: string): string {
  switch (fieldType.toUpperCase()) {
    case 'MERGEFIELD': return `«${literal(splitCode(code)[1])}»`
    case 'ADDRESSBLOCK': return '«AddressBlock»'
    case 'GREETINGLINE': return '«GreetingLine»'
    case 'NEXT': return '«Next Record»'
    case 'NEXTIF': return '«Next Record If...»'
    case 'SKIPIF': return '«Skip Record If...»'
    case 'MERGEREC': return '«Merge Record #»'
    case 'MERGESEQ': return '«Merge Sequence #»'
    case 'IF': return '«If...Then...Else»'
    default: return ''
  }
}
export const mergeFieldCode = (name: string, switches: { format?: string; numberPicture?: string; datePicture?: string; before?: string; after?: string } = {}): string => {
  const word = wordName(name)
  return `MERGEFIELD ${word}${switches.before ? ` \\b ${quoteArg(switches.before)}` : ''}${switches.after ? ` \\f ${quoteArg(switches.after)}` : ''}${switches.datePicture ? ` \\@ ${quoteArg(switches.datePicture)}` : ''}${switches.numberPicture ? ` \\# ${quoteArg(switches.numberPicture)}` : ''}${switches.format ? ` \\* ${switches.format}` : ''}`
}
const wordName = (name: string): string => /^[\p{L}\p{N}_]+$/u.test(name) ? name : name.replace(/[^\p{L}\p{N}_]/gu, '_')
export interface Condition { field: string; op: '=' | '<>' | '<' | '>' | '<=' | '>='; value: string }
export const CONDITION_OPS: [Condition['op'], string][] = [['=', 'Equal to'], ['<>', 'Not equal to'], ['<', 'Less than'], ['>', 'Greater than'], ['<=', 'Less than or equal'], ['>=', 'Greater than or equal']]
const conditionCode = (c: Condition): string => `{ MERGEFIELD ${wordName(c.field)} } ${c.op} ${quoteArg(c.value)}`
export const ifCode = (c: Condition, yes: string, no: string): string => `IF ${conditionCode(c)} ${quoteArg(yes)} ${quoteArg(no)}`
export const skipIfCode = (c: Condition): string => `SKIPIF ${conditionCode(c)}`
export const nextIfCode = (c: Condition): string => `NEXTIF ${conditionCode(c)}`
