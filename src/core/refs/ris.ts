/** RIS import and export (EndNote, Zotero, Mendeley, library databases). */
import type { BibSource } from '../model/schema'
import { formatPeople, normalizeSource, parsePerson, parsePeople, type SourceAuthor } from './sources'
import { monthIndex } from './text'
import { tagFrom } from './bibtex'

const TYPE: Record<string, string> = { JOUR: 'JournalArticle', EJOUR: 'JournalArticle', INPR: 'JournalArticle', ABST: 'JournalArticle', MGZN: 'ArticleInAPeriodical', NEWS: 'ArticleInAPeriodical', BOOK: 'Book', EBOOK: 'Book', EDBOOK: 'Book', WHOLE: 'Book', CHAP: 'BookSection', ECHAP: 'BookSection', CONF: 'ConferenceProceedings', CPAPER: 'ConferenceProceedings', THES: 'Report', RPRT: 'Report', GOVDOC: 'Report', ELEC: 'InternetSite', WEB: 'InternetSite', BLOG: 'InternetSite', ICOMM: 'InternetSite', VIDEO: 'Film', MPCT: 'Film', SOUND: 'SoundRecording', MUSIC: 'SoundRecording', ART: 'Art', PAT: 'Patent', CASE: 'Case', COMP: 'ElectronicSource', DATA: 'ElectronicSource' }
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const monthName = (v: string | undefined) => { const i = monthIndex(v?.replace(/^0/, '')); return i < 0 ? v ?? '' : MONTH[i] }

export function sourcesFromRis(text: string, taken: Iterable<string> = []): BibSource[] {
  const used = new Set(taken), out: BibSource[] = []
  let record: Map<string, string[]> | null = null, last = ''
  const finish = () => { if (record) { const s = toSource(record, used); if (s) { used.add(s.tag); out.push(s) } } record = null }
  for (const line of text.replace(/^\uFEFF/, '').split(/\r\n?|\n/)) {
    const m = /^([A-Z][A-Z0-9])\s{1,2}-(?:\s(.*))?$/.exec(line.trimEnd())
    if (!m) { if (record && last && line.trim()) { const l = (record as Map<string, string[]>).get(last)!; l[l.length - 1] += ` ${line.trim()}` } continue }
    const [, tag, value = ''] = m
    if (tag === 'TY') { finish(); record = new Map() }
    if (tag === 'ER') { finish(); last = ''; continue }
    if (!record) continue
    const rec: Map<string, string[]> = record, l = rec.get(tag) ?? []
    l.push(value.trim()); rec.set(tag, l); last = tag
  }
  finish()
  return out
}
function people(values: string[]): { people: SourceAuthor[]; corporate?: string } {
  // RIS names are "Last, First, Suffix"; a lone name without a comma is an organisation.
  const list = values.map(v => v.trim()).filter(Boolean)
  if (list.length === 1 && (!/,\s*\S/.test(list[0])) && /\s/.test(list[0].replace(/,$/, ''))) return { people: [], corporate: list[0].replace(/,$/, '') }
  return { people: list.map(v => { const p = v.split(/\s*,\s*/).filter(Boolean); return p.length === 3 ? { ...parsePerson(`${p[0]}, ${p[1]}`)!, last: `${p[0]} ${p[2]}` } : parsePerson(p.join(', ')) }).filter((p): p is SourceAuthor => !!p) }
}
function toSource(r: Map<string, string[]>, used: Set<string>): BibSource | null {
  const g = (...tags: string[]) => { for (const t of tags) { const v = r.get(t)?.find(Boolean); if (v) return v } return '' }
  const ty = g('TY').toUpperCase(), type = TYPE[ty] ?? (g('UR') ? 'InternetSite' : 'Misc'), who = people([...(r.get('AU') ?? []), ...(r.get('A1') ?? [])]), fields: Record<string, string> = {}
  const set = (k: string, v: string) => { if (v) fields[k] = v }
  const date = g('DA', 'PY', 'Y1').split('/').map(s => s.trim()), seen = g('Y2').split('/').map(s => s.trim()), iso = /^(\d{4})-(\d{2})(?:-(\d{2}))?/.exec(g('DA'))
  const year = iso?.[1] ?? (/\d{4}/.exec(g('PY', 'Y1', 'DA'))?.[0] ?? g('PY', 'Y1'))
  if (ty !== 'BOOK' || date[2]) { set('Month', monthName(iso?.[2] ?? date[1])); set('Day', (iso?.[3] ?? date[2] ?? '').replace(/^0/, '')) }
  const series = type === 'BookSection' || type === 'ConferenceProceedings' ? [...(r.get('A2') ?? []), ...(r.get('ED') ?? [])] : [...(r.get('ED') ?? []), ...(ty === 'EDBOOK' ? [] : r.get('A2') ?? [])]
  const ed = people(series); set('Editor', ed.corporate ?? formatPeople(ed.people)); if (r.has('A4')) set('Translator', formatPeople(people(r.get('A4')!).people))
  const container = g('T2', 'JF', 'JO', 'BT', 'JA', 'J2')
  if (type === 'JournalArticle') set('JournalName', container); else if (type === 'ArticleInAPeriodical') set('PeriodicalTitle', container); else if (type === 'BookSection') set('BookTitle', container); else if (type === 'ConferenceProceedings') set('ConferenceName', container || g('C3')); else if (type === 'InternetSite') set('InternetSiteTitle', container || g('PB')); else if (type === 'SoundRecording') set('AlbumTitle', container)
  set('Volume', g('VL')); set('Issue', type === 'Report' || type === 'Patent' ? '' : g('IS')); const sp = g('SP'), ep = g('EP'); set('Pages', sp && ep && !/[-–]/.test(sp) && ep !== sp ? `${sp}-${ep}` : sp || ep)
  if (type === 'Report') { set('Institution', g('PB')); set('ThesisType', g('M3') || (ty === 'THES' ? 'Thesis' : '')); set('ReportNumber', g('SN', 'IS', 'M1')) } else if (type === 'Film' || type === 'SoundRecording') set('ProductionCompany', g('PB')); else if (type !== 'InternetSite') set('Publisher', g('PB'))
  if (type === 'Patent') set('PatentNumber', g('IS', 'M1', 'SN')); if (type !== 'Report' && type !== 'Patent') set('StandardNumber', g('SN'))
  set('City', g('CY', 'PP')); set('Edition', g('ET').replace(/^(\d+)(?:st|nd|rd|th)?(?:\s+ed\.?)?$/i, '$1')); set('ShortTitle', g('ST') === g('TI', 'T1') ? '' : g('ST')); set('DOI', g('DO').replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '')); set('URL', g('UR', 'L2')); set('Comments', g('N1'))
  if (/^\d{4}$/.test(seen[0] ?? '')) { set('YearAccessed', seen[0]); set('MonthAccessed', monthName(seen[1])); set('DayAccessed', (seen[2] ?? '').replace(/^0/, '')) }
  const title = g('TI', 'T1', 'CT') || (type === 'Book' ? g('BT') : '')
  if (!title && !who.people.length && !who.corporate) return null
  return normalizeSource({ tag: tagFrom(g('ID').length <= 40 ? g('ID') : '', used), type, authors: who.people, corporateAuthor: who.corporate, title, year: year || undefined, fields }, used)
}

const EXPORT: Record<string, string> = { JournalArticle: 'JOUR', ArticleInAPeriodical: 'MGZN', Book: 'BOOK', BookSection: 'CHAP', ConferenceProceedings: 'CPAPER', Report: 'RPRT', InternetSite: 'ELEC', DocumentFromInternetSite: 'ELEC', ElectronicSource: 'COMP', Film: 'MPCT', SoundRecording: 'SOUND', Art: 'ART', Patent: 'PAT', Case: 'CASE' }
export function sourcesToRis(sources: readonly BibSource[]): string {
  return sources.map(s => {
    const f = s.fields, rows: string[] = [], add = (tag: string, v: string | undefined) => { if (v) rows.push(`${tag}  - ${v}`) }
    const thesis = s.type === 'Report' && /thes|dissert/i.test(f.ThesisType ?? '')
    add('TY', thesis ? 'THES' : EXPORT[s.type] ?? 'GEN')
    if (s.corporateAuthor) add('AU', `${s.corporateAuthor}${/\s/.test(s.corporateAuthor) ? '' : ','}`); else for (const p of s.authors) add('AU', formatPeople([p]))
    for (const p of parsePeople(f.Editor ?? '')) add(s.type === 'BookSection' || s.type === 'ConferenceProceedings' ? 'A2' : 'ED', formatPeople([p])); for (const p of parsePeople(f.Translator ?? '')) add('A4', formatPeople([p]))
    add('TI', s.title); add('T2', f.JournalName || f.PeriodicalTitle || f.BookTitle || f.ConferenceName || f.InternetSiteTitle || f.AlbumTitle); add('PY', s.year)
    const m = monthIndex(f.Month); if (s.year && f.Month) add('DA', `${s.year}/${m < 0 ? '' : String(m + 1).padStart(2, '0')}/${f.Day ? f.Day.padStart(2, '0') : ''}/${m < 0 ? f.Month : ''}`)
    add('VL', f.Volume); add('IS', f.Issue || f.PatentNumber); const pages = /^(\S+?)\s*[-–—]\s*(\S+)$/.exec(f.Pages ?? ''); add('SP', pages?.[1] ?? f.Pages); add('EP', pages?.[2])
    add('PB', s.type === 'Report' ? f.Institution || f.Publisher : f.Publisher || f.ProductionCompany); add('CY', f.City); add('ET', f.Edition); add('SN', f.StandardNumber || f.ReportNumber); add('M3', f.ThesisType); add('ST', f.ShortTitle); add('DO', f.DOI); add('UR', f.URL); add('N1', f.Comments)
    if (f.YearAccessed) { const am = monthIndex(f.MonthAccessed); add('Y2', `${f.YearAccessed}/${am < 0 ? '' : String(am + 1).padStart(2, '0')}/${f.DayAccessed ? f.DayAccessed.padStart(2, '0') : ''}/`) }
    add('ID', s.tag)
    return `${rows.join('\r\n')}\r\nER  - \r\n`
  }).join('\r\n')
}
/** Read a bibliography file by its content (extensions lie). */
export function looksLikeRis(text: string): boolean { return /^\s*\uFEFF?TY {1,2}- /m.test(text) }
