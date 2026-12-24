/** CITATION field codes: `CITATION Smi20 \p 12 \f "see " \m Jon19 \n \l 1033`. */
export interface CitationItem {
  tag: string
  pages?: string; volume?: string; prefix?: string; suffix?: string
  suppressAuthor?: boolean; suppressYear?: boolean; suppressTitle?: boolean
}
export interface CitationCode { items: CitationItem[]; /** Word language id (\l). */ lcid?: string }

function tokens(code: string): string[] {
  const out: string[] = []
  const re = /"((?:\\.|[^"\\])*)"|\\([a-zA-Z@*#])|([^\s"\\]+)/g
  for (let m = re.exec(code); m; m = re.exec(code)) out.push(m[2] !== undefined ? '\\' + m[2].toLowerCase() : (m[1] !== undefined ? '"' + m[1].replace(/\\(["\\])/g, '$1') : m[3]))
  return out
}
const TEXT_SWITCH: Record<string, 'pages' | 'volume' | 'prefix' | 'suffix'> = { p: 'pages', v: 'volume', f: 'prefix', s: 'suffix' }
const FLAG_SWITCH: Record<string, 'suppressAuthor' | 'suppressYear' | 'suppressTitle'> = { n: 'suppressAuthor', y: 'suppressYear', t: 'suppressTitle' }
const isValue = (t: string | undefined): t is string => t !== undefined && !t.startsWith('\\')
const unquote = (t: string) => t.startsWith('"') ? t.slice(1) : t

export function parseCitation(instruction: string): CitationCode | null {
  const t = tokens(instruction.trim())
  if (t[0]?.toUpperCase() !== 'CITATION') return null
  const code: CitationCode = { items: [] }
  let i = 1, item: CitationItem | null = null
  if (isValue(t[i])) { item = { tag: unquote(t[i++]) }; code.items.push(item) }
  while (i < t.length) {
    const token = t[i++]
    if (!token.startsWith('\\')) continue
    const key = token.slice(1)
    if (key === 'm') { if (isValue(t[i])) { item = { tag: unquote(t[i++]) }; code.items.push(item) } }
    else if (key === 'l') { if (isValue(t[i])) code.lcid = unquote(t[i++]) }
    else if (TEXT_SWITCH[key]) { if (isValue(t[i])) { const value = unquote(t[i++]); if (item) item[TEXT_SWITCH[key]] = value } }
    else if (FLAG_SWITCH[key]) { if (item) item[FLAG_SWITCH[key]] = true }
  }
  return code.items.length ? code : null
}
export function buildCitation(code: CitationCode): string {
  const q = (s: string) => `"${s.replace(/(["\\])/g, '\\$1')}"`
  return 'CITATION ' + code.items.map((it, i) => (i ? '\\m ' : '') + it.tag
    + (it.pages ? ` \\p ${q(it.pages)}` : '') + (it.volume ? ` \\v ${q(it.volume)}` : '') + (it.prefix ? ` \\f ${q(it.prefix)}` : '') + (it.suffix ? ` \\s ${q(it.suffix)}` : '')
    + (it.suppressAuthor ? ' \\n' : '') + (it.suppressYear ? ' \\y' : '') + (it.suppressTitle ? ' \\t' : '')).join(' ') + (code.lcid ? ` \\l ${code.lcid}` : '')
}
