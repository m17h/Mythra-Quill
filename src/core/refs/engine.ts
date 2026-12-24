/** Formats citations and bibliographies: numbering, a/b years, "et al." and name disambiguation, sorting. */
import type { BibSource } from '../model/schema'
import type { CitationCode } from './citation'
import { BIB_STYLES, isForeignStyle, isKnownStyle, isPlaceholder, type StyleId } from './sources'
import type { Cited, CitationStyle } from './style'
import { contributors, given, initials, plain, sortTitle, type Run } from './text'
import { apa } from './styles/apa'
import { chicago, chicagoNotes } from './styles/chicago'
import { harvard } from './styles/harvard'
import { ieee } from './styles/ieee'
import { mla } from './styles/mla'

const STYLES: Record<StyleId, CitationStyle> = { apa, mla, chicago, 'chicago-notes': chicagoNotes, ieee, harvard }
/** Authors from which in-text citations shorten to "et al.". */
const ET_AL: Partial<Record<StyleId, number>> = { apa: 3, harvard: 4, chicago: 4 }
export const styleFor = (id: string): StyleId => isKnownStyle(id) ? id : 'apa'
export const isNoteStyle = (id: string): boolean => id === 'chicago-notes'

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
/** Identity of the people a work is listed under; works without any are identified by their title. */
function authorKey(s: BibSource): string {
  const c = contributors(s)
  if (c.corporate) return `c:${fold(c.corporate)}`
  if (!c.people.length) return `t:${fold(s.title || s.tag)}`
  return `p:${c.people.map(p => `${fold(p.last)},${fold(initials(p))}`).join('|')}`
}
const collator = new Intl.Collator('en', { sensitivity: 'base', numeric: true, ignorePunctuation: true })
function sortNames(s: BibSource, byTitleTypes: boolean): string[] {
  const c = contributors(s)
  if (byTitleTypes && (s.type === 'Film' || s.type === 'Performance' || s.type === 'Case')) return [sortTitle(s)]
  if (c.corporate) return [c.corporate.replace(/^(?:the|a|an)\s+/i, '')]
  return c.people.length ? c.people.flatMap(p => [p.last, given(p)]) : [sortTitle(s)]
}
export function compareSources(style: string, a: BibSource, b: BibSource): number {
  const id = styleFor(style), kind = STYLES[id].compare, na = sortNames(a, id === 'mla'), nb = sortNames(b, id === 'mla')
  for (let i = 0; i < Math.min(na.length, nb.length); i++) { const c = collator.compare(na[i], nb[i]); if (c) return c }
  if (na.length !== nb.length) return na.length - nb.length
  if (kind !== 'title') {
    const ya = Number(/\d+/.exec(a.year ?? '')?.[0] ?? NaN), yb = Number(/\d+/.exec(b.year ?? '')?.[0] ?? NaN)
    if (Number.isNaN(ya) !== Number.isNaN(yb)) return Number.isNaN(ya) === !!STYLES[id].undatedFirst ? -1 : 1
    if (!Number.isNaN(ya) && ya !== yb) return ya - yb
  }
  return collator.compare(sortTitle(a), sortTitle(b)) || collator.compare(a.tag, b.tag)
}

export interface Bibliography {
  /** Formatted citation; null when a source tag is unknown or the style belongs to Word. */
  cite(code: CitationCode, note?: boolean): Run[] | null
  entries(): { tag: string; runs: Run[]; text: string }[]
}
/**
 * `cited` lists the source tags in order of appearance (footnotes included). Call `cite` in the same order:
 * notes style shortens later mentions.
 */
export function createBibliography(style: string, sources: readonly BibSource[], cited: readonly string[]): Bibliography {
  const id = styleFor(style), format = STYLES[id]
  const byTag = new Map(sources.map(s => [s.tag.toLowerCase(), s])), real = sources.filter(s => !isPlaceholder(s))
  const sorted = [...real].sort((a, b) => compareSources(id, a, b))
  const numbers = new Map<BibSource, number>()
  for (const tag of cited) { const s = byTag.get(tag.toLowerCase()); if (s && !isPlaceholder(s) && !numbers.has(s)) numbers.set(s, numbers.size + 1) }
  for (const s of sorted) if (!numbers.has(s)) numbers.set(s, numbers.size + 1)

  const keys = new Map(real.map(s => [s, authorKey(s)])), group = <K>(key: (s: BibSource) => K) => { const m = new Map<K, BibSource[]>(); for (const s of sorted) { const k = key(s); const l = m.get(k); if (l) l.push(s); else m.set(k, [s]) } return m }
  const suffixes = new Map<BibSource, string>()
  for (const list of group(s => `${keys.get(s)}|${s.year ?? ''}`).values()) if (list.length > 1 && !keys.get(list[0])!.startsWith('t:')) list.forEach((s, i) => suffixes.set(s, letters(i)))
  const shared = new Map<BibSource, boolean>()
  for (const list of group(s => keys.get(s)!).values()) for (const s of list) shared.set(s, list.length > 1)
  // Different first authors with one surname get initials.
  const surnames = new Map<string, Set<string>>()
  for (const s of real) { const p = contributors(s).people[0]; if (p) { const k = fold(p.last); surnames.set(k, (surnames.get(k) ?? new Set()).add(fold(initials(p)))) } }
  const sameSurname = (s: BibSource) => { const p = contributors(s).people[0]; return !!p && (surnames.get(fold(p.last))?.size ?? 0) > 1 }
  // Works that would shorten to the same "Smith et al., 2020" show as many names as it takes to tell them apart.
  const show = new Map<BibSource, number>(), min = ET_AL[id]
  if (min) for (const list of group(s => `${fold(contributors(s).people[0]?.last ?? '')}|${s.year ?? ''}`).values()) {
    const long = list.filter(s => contributors(s).people.length >= min)
    for (const s of long) {
      const mine = contributors(s).people.map(p => fold(p.last)); let need = 1
      for (const o of long) if (o !== s && keys.get(o) !== keys.get(s)) { const other = contributors(o).people.map(p => fold(p.last)); let k = 0; while (k < mine.length && mine[k] === other[k]) k++; need = Math.max(need, Math.min(k + 1, mine.length)) }
      if (need > 1) show.set(s, need)
    }
  }
  const seen = new Set<BibSource>()
  return {
    cite(code) {
      if (isForeignStyle(style)) return null
      const items: Cited[] = []
      for (const item of code.items) {
        const source = byTag.get(item.tag.toLowerCase())
        if (!source) return null
        items.push({ item, source, number: numbers.get(source) ?? 0, suffix: suffixes.get(source) ?? '', showNames: show.get(source) ?? 1, sameSurname: sameSurname(source), sharesAuthor: !!shared.get(source), authorKey: keys.get(source) ?? source.tag, first: !seen.has(source) })
        seen.add(source)
      }
      // Reference order inside one citation, unless the writer ordered it with a prefix or suffix.
      const free = items.length > 1 && !items.some(c => c.item.prefix || c.item.suffix)
      if (free && format.compare === 'number') items.sort((a, b) => a.number - b.number)
      else if (free && id === 'apa') items.sort((a, b) => compareSources(id, a.source, b.source))
      else if (free && id === 'harvard') items.sort((a, b) => (Number(a.source.year) || 9999) - (Number(b.source.year) || 9999) || compareSources(id, a.source, b.source))
      return format.cite(items)
    },
    entries() {
      const list = format.compare === 'number' ? [...real].sort((a, b) => numbers.get(a)! - numbers.get(b)!) : sorted
      return list.map((s, i) => { const runs = format.entry(s, { number: numbers.get(s)!, suffix: suffixes.get(s) ?? '', sameAuthor: i > 0 && !keys.get(s)!.startsWith('t:') && keys.get(list[i - 1]) === keys.get(s) }); return { tag: s.tag, runs, text: plain(runs) } })
    }
  }
}
const letters = (i: number): string => (i >= 26 ? letters(Math.floor(i / 26) - 1) : '') + String.fromCharCode(97 + i % 26)
export const headingFor = (style: string): string => BIB_STYLES.find(s => s.id === style)?.heading ?? 'Bibliography'

/** Formatted citations keep plain text in the field result and their italics as ranges in `format`: "i0-6,12-18". */
export function runsToResult(runs: readonly Run[]): { result: string; format: string | null } {
  let at = 0; const ranges: string[] = []
  for (const r of runs) { if (r.italic) ranges.push(`${at}-${at + r.text.length}`); at += r.text.length }
  return { result: plain(runs), format: ranges.length ? `i${ranges.join(',')}` : null }
}
export function resultToRuns(result: string, format: string | null | undefined): Run[] {
  const m = /^i(\d+-\d+(?:,\d+-\d+)*)$/.exec(format ?? '')
  if (!m) return [{ text: result }]
  const out: Run[] = []; let at = 0
  for (const part of m[1].split(',')) { const [from, to] = part.split('-').map(Number); if (from < at || to > result.length) return [{ text: result }]; if (from > at) out.push({ text: result.slice(at, from) }); out.push({ text: result.slice(from, to), italic: true }); at = to }
  if (at < result.length) out.push({ text: result.slice(at) })
  return out
}
