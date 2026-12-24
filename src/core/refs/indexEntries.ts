/** Index entries (XE fields) and building the index from them. */
import type { Run } from './text'

export interface IndexMark {
  /** Main entry, then subentries. */
  path: string[]
  /** "See Cats" style cross-reference instead of a page number. */
  crossReference?: string
  bold?: boolean; italic?: boolean
  /** Bookmark whose pages the entry covers (Page range). */
  bookmark?: string
  /** \f entry type; an index can collect one type. */
  type?: string
}
const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
/** Colons separate levels in an XE field, so a literal colon is escaped. */
export function buildIndexMark(m: IndexMark): string {
  const path = m.path.map(p => p.trim()).filter(Boolean)
  if (!path.length) throw new Error('An index entry needs text.')
  return `XE "${path.map(p => esc(p).replace(/:/g, '\\:')).join(':')}"${m.crossReference ? ` \\t "${esc(m.crossReference)}"` : ''}${m.bookmark ? ` \\r "${esc(m.bookmark)}"` : ''}${m.type ? ` \\f "${esc(m.type)}"` : ''}${m.bold ? ' \\b' : ''}${m.italic ? ' \\i' : ''}`
}
export function parseIndexMark(instruction: string): IndexMark | null {
  const s = instruction.trim()
  if (!/^XE\b/i.test(s)) return null
  const tokens: { text: string; quoted: boolean }[] = []
  const re = /"((?:\\[\s\S]|[^"\\])*)"|“([^”]*)”|(\\[a-zA-Z])|([^\s"\\]+)/g
  re.lastIndex = 2
  for (let m = re.exec(s); m; m = re.exec(s)) tokens.push(m[1] !== undefined || m[2] !== undefined ? { text: m[1] ?? m[2], quoted: true } : { text: m[3] ?? m[4], quoted: false })
  const plain = (t: string) => t.replace(/\\([\s\S])/g, '$1'), path: string[] = []
  const entry = tokens.shift()
  if (!entry || !entry.quoted && entry.text.startsWith('\\')) return null
  let part = ''
  for (let i = 0; i < entry.text.length; i++) { const c = entry.text[i]; if (c === '\\' && i + 1 < entry.text.length) part += entry.text[++i]; else if (c === ':') { path.push(part); part = '' } else part += c }
  path.push(part)
  const mark: IndexMark = { path: path.map(p => p.trim()).filter(Boolean) }
  if (!mark.path.length) return null
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i].quoted) continue
    const value = () => tokens[i + 1] && (tokens[i + 1].quoted || !tokens[i + 1].text.startsWith('\\')) ? plain(tokens[++i].text) : ''
    switch (tokens[i].text.toLowerCase()) {
      case '\\b': mark.bold = true; break; case '\\i': mark.italic = true; break
      case '\\t': mark.crossReference = value() || undefined; break; case '\\r': mark.bookmark = value() || undefined; break; case '\\f': mark.type = value() || undefined; break; case '\\y': value(); break
    }
  }
  return mark
}

export interface PageRef { /** Physical order, for merging neighbours. */ page: number | null; label: string; /** Last page of a bookmark range. */ endPage?: number | null; endLabel?: string }
export interface MarkedEntry { mark: IndexMark; at: PageRef }
export interface IndexOptions {
  columns?: number
  runIn?: boolean
  rightAlign?: boolean
  /** Letter headings (A, B, C …). */
  headings?: boolean
  /** Only entries of this \f type. */
  type?: string
}
export interface ListEntry { text: string; level: number; target: string | null; page: number | string | null; pages?: string; runs?: Run[]; heading?: boolean }

interface Node { text: string; children: Map<string, Node>; pages: { at: PageRef; bold: boolean; italic: boolean }[]; see: string[] }
const collator = new Intl.Collator('en', { sensitivity: 'base', numeric: true })
const key = (s: string) => s.toLocaleLowerCase('en')
const sortText = (s: string) => s.replace(/^[^\p{L}\p{N}]+/u, '')
const compare = (a: Node, b: Node) => { const symbol = (n: Node) => /^\p{L}/u.test(sortText(n.text)) ? 1 : 0; return symbol(a) - symbol(b) || collator.compare(sortText(a.text), sortText(b.text)) || (a.text < b.text ? -1 : 1) }
const letterOf = (s: string) => { const c = sortText(s).normalize('NFD')[0]?.toUpperCase() ?? ''; return /[A-Z]/.test(c) ? c : /\p{L}/u.test(c) ? c : '#' }

/** Page numbers in order: duplicates once, three or more pages in a row as a range (3–5). */
export function mergePages(list: Node['pages']): Run[] {
  const seen = new Map<string, Node['pages'][number]>()
  for (const p of list) { const k = `${p.at.label}–${p.at.endLabel ?? ''}`, old = seen.get(k); if (old) { old.bold ||= p.bold; old.italic ||= p.italic } else seen.set(k, { ...p }) }
  const pages = [...seen.values()].filter(p => p.at.label).sort((a, b) => (a.at.page ?? 1e9) - (b.at.page ?? 1e9))
  const out: Run[] = []
  const covered = (p: Node['pages'][number]) => !p.at.endLabel && p.at.page !== null && pages.some(o => o !== p && o.at.endPage != null && o.at.page !== null && p.at.page! >= o.at.page && p.at.page! <= o.at.endPage && o.bold === p.bold && o.italic === p.italic)
  const kept = pages.filter(p => !covered(p))
  for (let i = 0; i < kept.length;) {
    let end = i; const p = kept[i]
    while (!p.at.endLabel && kept[end + 1] && !kept[end + 1].at.endLabel && kept[end + 1].at.page !== null && kept[end + 1].at.page === (kept[end].at.page ?? NaN) + 1 && kept[end + 1].bold === p.bold && kept[end + 1].italic === p.italic) end++
    const count = end - i + 1, text = p.at.endLabel && p.at.endLabel !== p.at.label ? `${p.at.label}–${p.at.endLabel}` : count > 2 ? `${p.at.label}–${kept[end].at.label}` : p.at.label
    if (out.length) out.push({ text: ', ' })
    out.push({ text, ...(p.bold ? { bold: true } : {}), ...(p.italic ? { italic: true } : {}) })
    i = count > 2 ? end + 1 : i + 1
  }
  return out
}
const seeRuns = (see: string): Run[] => { const m = /^(see(?:\s+also)?)\s+([\s\S]+)$/i.exec(see); return m ? [{ text: m[1], italic: true }, { text: ` ${m[2]}` }] : [{ text: see }] }
const textOf = (runs: readonly Run[]) => runs.map(r => r.text).join('')

export function buildIndex(marks: readonly MarkedEntry[], options: IndexOptions = {}): ListEntry[] {
  const root: Node = { text: '', children: new Map(), pages: [], see: [] }
  for (const { mark, at } of marks) {
    if ((mark.type ?? '').toLowerCase() !== (options.type ?? '').toLowerCase()) continue
    let node = root
    for (const part of mark.path.slice(0, 9)) { let next = node.children.get(key(part)); if (!next) { next = { text: part, children: new Map(), pages: [], see: [] }; node.children.set(key(part), next) } node = next }
    if (mark.crossReference) { if (!node.see.includes(mark.crossReference)) node.see.push(mark.crossReference) } else node.pages.push({ at, bold: !!mark.bold, italic: !!mark.italic })
  }
  const out: ListEntry[] = []; let letter = ''
  const tail = (n: Node, pages: Run[], separate: boolean): Run[] => [...(pages.length && !separate ? [{ text: ', ' }, ...pages] : []), ...n.see.flatMap((s, i) => [{ text: i ? '; ' : '. ' }, ...seeRuns(s)])]
  const visit = (n: Node, level: number) => {
    const pages = mergePages(n.pages), kids = [...n.children.values()].sort(compare)
    if (options.runIn && level === 1) {
      const sub = (x: Node, prefix: string): Run[][] => [...(x.pages.length || x.see.length || !x.children.size ? [[{ text: prefix + x.text }, ...tail(x, mergePages(x.pages), false)]] : []), ...[...x.children.values()].sort(compare).flatMap(y => sub(y, `${prefix}${x.text}, `))]
      const runs: Run[] = [{ text: n.text }, ...tail(n, pages, false)]
      kids.flatMap(k => sub(k, '')).forEach((r, i) => runs.push({ text: i ? '; ' : ': ' }, ...r))
      out.push(entry(runs, 1))
      return
    }
    const separate = !!options.rightAlign && !options.runIn
    const e = entry([{ text: n.text }, ...tail(n, pages, separate)], level)
    if (separate && pages.length) { e.pages = textOf(pages); const runs = pages.filter(p => p.bold || p.italic); if (runs.length) e.runs = [...(e.runs ?? [{ text: e.text }]), { text: '\t' }, ...pages] }
    out.push(e)
    for (const k of kids) visit(k, level + 1)
  }
  for (const n of [...root.children.values()].sort(compare)) {
    if (options.headings) { const l = letterOf(n.text); if (l !== letter) { letter = l; out.push({ text: l, level: 1, target: null, page: null, heading: true }) } }
    visit(n, 1)
  }
  return out
}
function entry(runs: Run[], level: number): ListEntry {
  const merged: Run[] = []
  for (const r of runs) { const last = merged[merged.length - 1]; if (last && !!last.bold === !!r.bold && !!last.italic === !!r.italic) last.text += r.text; else merged.push({ ...r }) }
  return { text: textOf(merged), level, target: null, page: null, ...(merged.some(r => r.bold || r.italic) ? { runs: merged } : {}) }
}
