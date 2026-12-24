/** Text helpers shared by the citation styles: formatted runs, names, dates, page ranges. */
import type { BibSource } from '../model/schema'
import { isPlaceholder, parsePeople, type SourceAuthor } from './sources'

export interface Run { text: string; italic?: boolean; bold?: boolean; link?: string }

const lastChar = (s: string) => s.replace(/[”’"')\]]+$/, m => m.replace(/[”’"']/g, '')).slice(-1)
/** Builds runs while keeping punctuation tidy: never "..", "?." or "?,". */
export class Line {
  runs: Run[] = []
  /** Text inserted once, after the first element (the date, when a title takes the author's place). */
  afterTitle?: string
  get text(): string { return this.runs.map(r => r.text).join('') }
  get empty(): boolean { return !this.runs.length }
  private push(text: string, italic: boolean, link?: string): this {
    if (!text) return this
    const last = this.runs[this.runs.length - 1]
    if (last && !!last.italic === italic && last.link === link) last.text += text
    else this.runs.push({ text, ...(italic ? { italic: true } : {}), ...(link ? { link } : {}) })
    return this
  }
  t(text: string): this {
    const end = lastChar(this.text)
    if (text.startsWith('.') && !text.startsWith('. .') && /[.?!]/.test(end)) text = text.slice(1)
    else if (/^[,.]/.test(text) && /[?!]/.test(end) && /[”’]$/.test(this.text)) text = text.slice(1)
    return this.push(text, false)
  }
  i(text: string): this { return this.push(text, true) }
  url(text: string, href = text): this { return this.push(text, false, /^https?:\/\//i.test(href) ? href : `https://${href}`) }
  add(runs: readonly Run[]): this { for (const r of runs) if (r.link || r.italic) this.push(r.text, !!r.italic, r.link); else this.t(r.text); return this }
  /** Close the current element with a full stop and a space. */
  stop(): this { if (this.empty) return this; this.t('. '); const after = this.afterTitle; this.afterTitle = undefined; if (after) this.t(after); return this }
  /** Final full stop, no trailing space. URLs and DOIs stay bare when `bare`. */
  finish(bare = false): Run[] {
    const last = this.runs[this.runs.length - 1]
    if (last) last.text = last.text.replace(/\s+$/, '')
    if (!(bare && this.runs[this.runs.length - 1]?.link)) this.t('.')
    return this.runs.filter(r => r.text)
  }
}
export const plain = (runs: readonly Run[]): string => runs.map(r => r.text).join('')

/** US double quotes with the punctuation inside: “Title.” Inner double quotes become single. */
export const dq = (title: string, punct = ''): string => `“${title.replace(/“/g, '‘').replace(/”/g, '’').replace(/"([^"]*)"/g, '‘$1’')}${punct && /[?!]$/.test(title) || punct === '.' && title.endsWith('.') ? '' : punct}”`
/** British single quotes, punctuation outside. */
export const sq = (title: string): string => `‘${title.replace(/‘/g, '“').replace(/’(?=\s|$|[,.;:])/g, m => m).replace(/"([^"]*)"/g, '“$1”')}’`

// ---------- people ----------
export interface Contributors { people: SourceAuthor[]; corporate?: string; /** 'editor' when the work is listed under its editor. */ role: 'author' | 'editor' }
export const people = (s: BibSource, field: string): SourceAuthor[] => s.fields[field] ? parsePeople(s.fields[field]) : []
/** Who a work is listed under: corporate author, authors, else its editors. */
export function contributors(s: BibSource): Contributors {
  if (s.corporateAuthor) return { people: [], corporate: s.corporateAuthor, role: 'author' }
  if (s.authors.length) return { people: s.authors, role: 'author' }
  const editors = ['BookSection', 'ConferenceProceedings', 'JournalArticle', 'ArticleInAPeriodical'].includes(s.type) ? [] : people(s, 'Editor')
  return editors.length ? { people: editors, role: 'editor' } : { people: [], role: 'author' }
}
export const hasNames = (c: Contributors): boolean => !!c.corporate || c.people.length > 0
export const given = (p: SourceAuthor): string => [p.first, p.middle].filter(Boolean).join(' ')
/** "John Paul" -> "J. P." (or "J.P." when tight); "Jean-Paul" -> "J.-P." */
export function initials(p: SourceAuthor, tight = false): string {
  const parts = given(p).replace(/\./g, '. ').split(/\s+/).filter(Boolean)
  return parts.map(w => w.split('-').filter(Boolean).map(x => /^\p{L}/u.test(x) ? `${[...x][0].toUpperCase()}.` : x).join('-')).join(tight ? '' : ' ')
}
export const lastInitials = (p: SourceAuthor, tight = false): string => { const g = initials(p, tight); return g ? `${p.last}, ${g}` : p.last }
export const initialsLast = (p: SourceAuthor, tight = false): string => { const g = initials(p, tight); return g ? `${g} ${p.last}` : p.last }
export const lastGiven = (p: SourceAuthor): string => given(p) ? `${p.last}, ${given(p)}` : p.last
export const givenLast = (p: SourceAuthor): string => given(p) ? `${given(p)} ${p.last}` : p.last
/** "A", "A and B", "A, B, and C" (serial comma optional). */
export function joinNames(names: string[], and = 'and', serial = true): string {
  if (names.length < 2) return names[0] ?? ''
  if (names.length === 2) return `${names[0]} ${and} ${names[1]}`
  return `${names.slice(0, -1).join(', ')}${serial ? ',' : ''} ${and} ${names[names.length - 1]}`
}

// ---------- titles ----------
const PART_TYPES = new Set(['BookSection', 'JournalArticle', 'ArticleInAPeriodical', 'ConferenceProceedings', 'Interview'])
/** Parts of larger works (articles, chapters) are quoted; whole works are italic. */
export const isPartOfWork = (s: BibSource): boolean => PART_TYPES.has(s.type) || s.type === 'SoundRecording' && !!s.fields.AlbumTitle
export const shortTitle = (s: BibSource): string => s.fields.ShortTitle || s.title.split(/\s*[:.?!]\s+/)[0].replace(/^(?:the|a|an)\s+/i, '') || s.title || s.tag
export const sortTitle = (s: BibSource): string => (s.title || s.tag).replace(/^(?:the|a|an)\s+/i, '').replace(/^[^\p{L}\p{N}]+/u, '')
export const isThesis = (s: BibSource): boolean => s.type === 'Report' && /thes|dissert/i.test(s.fields.ThesisType ?? '')
export { isPlaceholder }

// ---------- numbers, pages, dates ----------
export function ordinal(value: string): string {
  const n = /^\d+$/.test(value.trim()) ? Number(value) : NaN
  if (Number.isNaN(n)) return value.trim()
  const teen = n % 100 >= 11 && n % 100 <= 13
  return n + (teen ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')
}
/** "2" -> "2nd ed."; "Rev. ed." and "Second edition" keep their words. First editions are not named. */
export function edition(s: BibSource, word = 'ed.'): string {
  const e = s.fields.Edition?.trim()
  if (!e || e === '1' || /^1st$|^first$/i.test(e)) return ''
  return /\bed(?:n|ition)?\b\.?/i.test(e) ? e.replace(/\bed(?:n|ition)?\b\.?$/i, word) : `${ordinal(e)} ${word}`
}
/** Hyphens in number ranges become en dashes. */
export const range = (pages: string): string => pages.trim().replace(/(\w)\s*(?:--?|–|—)\s*(?=\w)/g, (m, a: string, at: number, all: string) => /\d/.test(a) || /^[ivxlc]+[-–]/i.test(all) ? `${a}–` : m)
export const isPageList = (pages: string): boolean => /^[\s\d,–—-]+$|^[ivxlcdm\s,–-]+$|^[A-Z]?\d+(?:\s*[-–]\s*[A-Z]?\d+)?$/i.test(pages.trim()) && /[\divxlcdm]/i.test(pages)
export const isMultiPage = (pages: string): boolean => /[-–—,&]/.test(pages)
/** "p. 12" / "pp. 12–15"; locators such as "ch. 3" or "para. 4" are kept as typed. */
export const pageLabel = (pages: string): string => isPageList(pages) ? `${isMultiPage(pages) ? 'pp.' : 'p.'} ${range(pages)}` : pages.trim()
/** MLA ranges: 1–20, 95–103, 103–04, 395–401, 1003–05. */
export const mlaRange = (pages: string): string => range(pages).replace(/(\d{3,})–(\d{3,})/g, (m, a: string, b: string) => a.length === b.length && a.slice(0, -2) === b.slice(0, -2) ? `${a}–${b.slice(-2)}` : m)

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const MLA_MONTHS = ['Jan.', 'Feb.', 'Mar.', 'Apr.', 'May', 'June', 'July', 'Aug.', 'Sept.', 'Oct.', 'Nov.', 'Dec.']
export function monthIndex(value: string | undefined): number {
  const v = value?.trim().toLowerCase().replace(/\.$/, '')
  if (!v) return -1
  if (/^\d{1,2}$/.test(v)) return Number(v) >= 1 && Number(v) <= 12 ? Number(v) - 1 : -1
  return v.length >= 3 ? MONTHS.findIndex(m => m.toLowerCase().startsWith(v) || v.startsWith(m.toLowerCase().slice(0, 3)) && v.length <= 4) : -1
}
const month = (value: string | undefined, short: boolean): string => { const i = monthIndex(value); return i < 0 ? value?.trim() ?? '' : (short ? MLA_MONTHS : MONTHS)[i] }
export interface DateParts { year: string; month: string; day: string }
export const published = (s: BibSource, short = false): DateParts => ({ year: s.year ?? '', month: month(s.fields.Month, short), day: s.fields.Day ?? '' })
export const accessed = (s: BibSource, short = false): DateParts => ({ year: s.fields.YearAccessed ?? '', month: month(s.fields.MonthAccessed, short), day: s.fields.DayAccessed ?? '' })
/** "March 5, 2020" */
export const usDate = (d: DateParts): string => d.month ? `${d.month}${d.day ? ` ${d.day}` : ''}${d.year ? `${d.day ? ',' : ''} ${d.year}` : ''}` : d.year
/** "5 March 2020" */
export const ukDate = (d: DateParts): string => [d.month ? d.day : '', d.month, d.year].filter(Boolean).join(' ')

// ---------- places and links ----------
export const place = (s: BibSource): string => [s.fields.City, s.fields.StateProvince].filter(Boolean).join(', ')
/** "City: Publisher", or whichever is known. */
export const imprint = (s: BibSource, publisher = s.fields.Publisher || s.fields.ProductionCompany || ''): string => [place(s), publisher].filter(Boolean).join(': ')
export const doi = (s: BibSource): string => (s.fields.DOI ?? '').trim().replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, '')
export const link = (s: BibSource): string => doi(s) ? `https://doi.org/${doi(s)}` : (s.fields.URL ?? '').trim()
