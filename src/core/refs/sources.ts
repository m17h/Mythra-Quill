/** Bibliography sources: types, their fields (Word's b:Source names), validation and tags. */
import type { BibSource, DocSettings } from '../model/schema'

export type SourceAuthor = BibSource['authors'][number]
export interface SourceField { name: string; label: string; hint?: string }

const F = {
  City: { name: 'City', label: 'City' }, StateProvince: { name: 'StateProvince', label: 'State/Province' }, CountryRegion: { name: 'CountryRegion', label: 'Country/Region' },
  Publisher: { name: 'Publisher', label: 'Publisher' }, Edition: { name: 'Edition', label: 'Edition', hint: '2' }, Volume: { name: 'Volume', label: 'Volume' }, NumberVolumes: { name: 'NumberVolumes', label: 'Number of Volumes' },
  Issue: { name: 'Issue', label: 'Issue' }, Pages: { name: 'Pages', label: 'Pages', hint: '50-62' }, Month: { name: 'Month', label: 'Month', hint: 'March' }, Day: { name: 'Day', label: 'Day' },
  URL: { name: 'URL', label: 'URL' }, DOI: { name: 'DOI', label: 'DOI' }, StandardNumber: { name: 'StandardNumber', label: 'Standard Number', hint: 'ISBN or ISSN' }, ShortTitle: { name: 'ShortTitle', label: 'Short Title' }, Medium: { name: 'Medium', label: 'Medium' }, Comments: { name: 'Comments', label: 'Comments' },
  YearAccessed: { name: 'YearAccessed', label: 'Year Accessed' }, MonthAccessed: { name: 'MonthAccessed', label: 'Month Accessed' }, DayAccessed: { name: 'DayAccessed', label: 'Day Accessed' },
  Editor: { name: 'Editor', label: 'Editor', hint: 'Last, First; Last, First' }, Translator: { name: 'Translator', label: 'Translator', hint: 'Last, First; Last, First' }
} satisfies Record<string, SourceField>
const f = (name: string, label: string, hint?: string): SourceField => ({ name, label, ...(hint ? { hint } : {}) })
const ACCESSED = [F.YearAccessed, F.MonthAccessed, F.DayAccessed]
const WEB = [F.URL, F.DOI, ...ACCESSED]
const TAIL = [F.ShortTitle, F.StandardNumber, F.Comments]

export interface SourceTypeDef { type: string; label: string; /** Word b:Author role held in `authors`. */ role: string; authorLabel: string; fields: SourceField[]; more: SourceField[] }
const type = (id: string, label: string, fields: SourceField[], more: SourceField[] = [], role = 'Author', authorLabel = 'Author'): SourceTypeDef => ({ type: id, label, role, authorLabel, fields, more: [...more, ...TAIL.filter(t => !fields.some(x => x.name === t.name) && !more.some(x => x.name === t.name))] })
/** The source types Word offers, in Word's order. */
export const SOURCE_TYPES: SourceTypeDef[] = [
  type('Book', 'Book', [F.City, F.Publisher, F.Edition], [F.Editor, F.Translator, F.Volume, F.NumberVolumes, F.StateProvince, F.CountryRegion, F.Pages, F.Medium, ...WEB]),
  type('BookSection', 'Book Section', [f('BookTitle', 'Book Title'), F.Editor, F.Pages, F.City, F.Publisher], [f('BookAuthor', 'Book Author', 'Last, First; Last, First'), F.Edition, F.Volume, F.NumberVolumes, f('ChapterNumber', 'Chapter Number'), F.Translator, F.StateProvince, F.CountryRegion, F.Medium, ...WEB]),
  type('JournalArticle', 'Journal Article', [f('JournalName', 'Journal Name'), F.Volume, F.Issue, F.Pages, F.DOI], [F.Month, F.Day, F.Editor, F.Publisher, F.City, F.Medium, F.URL, ...ACCESSED]),
  type('ArticleInAPeriodical', 'Article in a Periodical', [f('PeriodicalTitle', 'Periodical Title'), F.Month, F.Day, F.Pages], [F.Edition, F.Volume, F.Issue, F.Editor, F.Publisher, F.City, F.Medium, ...WEB]),
  type('ConferenceProceedings', 'Conference Proceedings', [f('ConferenceName', 'Conference Publication Name'), F.Pages, F.City, F.Publisher], [F.Editor, F.Volume, F.Month, F.Day, F.StateProvince, F.CountryRegion, F.Medium, ...WEB]),
  type('Report', 'Report', [f('ThesisType', 'Report Type', 'PhD thesis, Technical report'), f('Institution', 'Institution'), F.Publisher, F.City], [f('Department', 'Department'), f('ReportNumber', 'Report Number'), F.Pages, F.StateProvince, F.CountryRegion, F.Medium, ...WEB]),
  type('InternetSite', 'Web site', [f('InternetSiteTitle', 'Name of Web Site'), F.Month, F.Day, F.URL, ...ACCESSED], [F.Editor, f('ProductionCompany', 'Production Company'), f('Version', 'Version'), F.Medium, F.DOI]),
  type('DocumentFromInternetSite', 'Document From Web site', [f('InternetSiteTitle', 'Name of Web Site'), F.Month, F.Day, F.URL, ...ACCESSED], [F.Editor, F.Publisher, f('ProductionCompany', 'Production Company'), f('Version', 'Version'), F.Medium, F.DOI]),
  type('ElectronicSource', 'Electronic Source', [f('PublicationTitle', 'Publication Title'), F.Publisher, F.City, F.Medium], [F.Editor, F.Edition, F.Volume, F.Month, F.Day, F.StateProvince, F.CountryRegion, f('ProductionCompany', 'Production Company'), ...WEB]),
  type('Art', 'Art', [f('Institution', 'Institution'), F.City, F.Medium], [f('PublicationTitle', 'Publication Title'), F.Publisher, F.Pages, F.StateProvince, F.CountryRegion, ...WEB], 'Artist', 'Artist'),
  type('SoundRecording', 'Sound Recording', [f('AlbumTitle', 'Album Title'), f('ProductionCompany', 'Production Company'), F.City, F.Medium], [f('RecordingNumber', 'Recording Number'), F.StateProvince, F.CountryRegion, ...WEB], 'Performer', 'Performer'),
  type('Performance', 'Performance', [f('Theater', 'Theater'), f('ProductionCompany', 'Production Company'), F.City, F.Month, F.Day], [f('Writer', 'Writer', 'Last, First; Last, First'), f('Director', 'Director', 'Last, First; Last, First'), F.StateProvince, F.CountryRegion, ...WEB], 'Performer', 'Performer'),
  type('Film', 'Film', [f('ProductionCompany', 'Production Company'), f('Distributor', 'Distributor'), F.Medium], [f('Writer', 'Writer', 'Last, First; Last, First'), f('Performer', 'Performer', 'Last, First; Last, First'), F.CountryRegion, ...WEB], 'Director', 'Director'),
  type('Interview', 'Interview', [f('Interviewer', 'Interviewer', 'Last, First; Last, First'), f('BroadcastTitle', 'Broadcast Title'), F.Month, F.Day], [f('Broadcaster', 'Broadcaster'), f('Station', 'Station'), F.Publisher, F.City, F.Medium, ...WEB], 'Interviewee', 'Interviewee'),
  type('Patent', 'Patent', [f('PatentNumber', 'Patent Number'), F.CountryRegion, F.Month, F.Day], [f('PatentType', 'Patent Type'), F.StateProvince, ...WEB], 'Inventor', 'Inventor'),
  type('Case', 'Case', [f('CaseNumber', 'Case Number'), f('Court', 'Court'), F.Month, F.Day], [f('AbbreviatedCaseNumber', 'Abbreviated Case Number'), f('Reporter', 'Reporter'), F.City, F.StateProvince, ...WEB]),
  type('Misc', 'Miscellaneous', [f('PublicationTitle', 'Publication Title'), F.Publisher, F.City, F.Pages], [F.Editor, F.Edition, F.Volume, F.Issue, F.Month, F.Day, F.StateProvince, F.CountryRegion, F.Medium, ...WEB])
]
export const sourceType = (id: string): SourceTypeDef => SOURCE_TYPES.find(t => t.type === id) ?? SOURCE_TYPES[SOURCE_TYPES.length - 1]
/** Fields that hold people, as "Last, First M.; Last, First". */
export const PERSON_FIELDS = new Set(['Editor', 'Translator', 'BookAuthor', 'Writer', 'Director', 'Performer', 'Interviewer', 'Composer', 'Conductor', 'Compiler', 'Counsel', 'ProducerName', 'Artist', 'Author', 'Interviewee', 'Inventor'])

/** "Last, First Middle; Last, First" (also "First Last" and "First Last and First Last") to people. */
export function parsePeople(value: string): SourceAuthor[] {
  const list = value.includes(';') ? value.split(';') : /\s(?:and|&)\s/.test(value) ? value.split(/\s+(?:and|&)\s+/) : [value]
  return list.map(s => parsePerson(s)).filter((p): p is SourceAuthor => !!p)
}
const PARTICLES = /^(?:von|van|de|der|den|del|della|di|da|du|la|le|el|al|bin|ibn|ter|ten|zu|zum|zur|dos|das)$/
export function parsePerson(value: string): SourceAuthor | null {
  const s = value.trim().replace(/\s+/g, ' ')
  if (!s) return null
  const comma = s.indexOf(',')
  if (comma > 0) {
    const last = s.slice(0, comma).trim(), given = s.slice(comma + 1).trim().split(' ').filter(Boolean)
    return { last, ...(given[0] ? { first: given[0] } : {}), ...(given.length > 1 ? { middle: given.slice(1).join(' ') } : {}) }
  }
  const parts = s.split(' ')
  if (parts.length === 1) return { last: s }
  let from = parts.length - 1
  while (from > 1 && PARTICLES.test(parts[from - 1])) from--
  const given = parts.slice(0, from)
  return { last: parts.slice(from).join(' '), first: given[0], ...(given.length > 1 ? { middle: given.slice(1).join(' ') } : {}) }
}
export const formatPeople = (people: readonly SourceAuthor[]): string => people.map(p => { const given = [p.first, p.middle].filter(Boolean).join(' '); return given ? `${p.last}, ${given}` : p.last }).join('; ')

/** A citation placeholder: a tag with nothing filled in yet. */
export const isPlaceholder = (s: BibSource): boolean => !s.title && !s.authors.length && !s.corporateAuthor && !s.year && !Object.entries(s.fields).some(([k, v]) => v && k !== 'Guid' && k !== 'LCID')

const TAG_RE = /[^\p{L}\p{N}]/gu
/** Word-style tag: three letters of the author (or title) and two digits of the year, made unique. */
export function makeTag(source: Pick<BibSource, 'authors' | 'corporateAuthor' | 'title' | 'year'>, taken: Iterable<string>): string {
  const base = (source.authors[0]?.last || source.corporateAuthor || source.title || 'Source').replace(TAG_RE, '').slice(0, 3) || 'Src'
  const stem = base[0].toUpperCase() + base.slice(1) + (/\d{2}(?!.*\d)/.exec(source.year ?? '')?.[0] ?? '')
  return uniqueTag(stem, taken)
}
export function uniqueTag(stem: string, taken: Iterable<string>): string {
  const used = new Set([...taken].map(t => t.toLowerCase()))
  if (!used.has(stem.toLowerCase())) return stem
  for (let i = 1; ; i++) if (!used.has(`${stem}${i}`.toLowerCase())) return `${stem}${i}`
}
/** Clean up a source from a dialog, a file or a tool: known shape, trimmed strings, no empty fields. */
export function normalizeSource(input: Partial<BibSource> & { type?: string }, taken: Iterable<string> = []): BibSource {
  const str = (v: unknown) => typeof v === 'string' || typeof v === 'number' ? String(v).replace(/\s+/g, ' ').trim() : ''
  const fields: Record<string, string> = {}
  for (const [k, v] of Object.entries(input.fields ?? {})) { if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(k)) throw new Error(`Invalid source field name: ${k}`); const s = str(v); if (s) fields[k] = s }
  const authors = (input.authors ?? []).map(a => ({ ...(str(a.first) ? { first: str(a.first) } : {}), ...(str(a.middle) ? { middle: str(a.middle) } : {}), last: str(a.last) || str(a.first) })).filter(a => a.last)
  const source: BibSource = { tag: str(input.tag).replace(/[\s"\\]/g, ''), type: SOURCE_TYPES.some(t => t.type === input.type) ? input.type! : 'Misc', authors, title: str(input.title), fields }
  if (str(input.corporateAuthor)) source.corporateAuthor = str(input.corporateAuthor)
  if (str(input.year)) source.year = str(input.year)
  if (!source.tag) source.tag = makeTag(source, taken)
  return source
}
export const sourceAuthorText = (s: BibSource): string => s.corporateAuthor || formatPeople(s.authors)
/** One line for lists: "Smith, John; Title (2020)". */
export const sourceLabel = (s: BibSource): string => isPlaceholder(s) ? s.tag : [sourceAuthorText(s), s.title].filter(Boolean).join('; ') + (s.year ? ` (${s.year})` : '')
/** Every search word must appear in the tag, people, title, year or any field. */
export function matchesSource(s: BibSource, query: string): boolean {
  const hay = [s.tag, sourceAuthorText(s), s.title, s.year ?? '', ...Object.values(s.fields)].join(' ').toLowerCase()
  return query.toLowerCase().split(/\s+/).filter(Boolean).every(q => hay.includes(q))
}

export type StyleId = 'apa' | 'mla' | 'chicago' | 'chicago-notes' | 'ieee' | 'harvard'
export interface BibStyleDef { id: StyleId; label: string; /** Default title of the generated list. */ heading: string; /** Numbered lists use tabs and brackets. */ numbered?: boolean }
export const BIB_STYLES: BibStyleDef[] = [
  { id: 'apa', label: 'APA (7th edition)', heading: 'References' },
  { id: 'chicago', label: 'Chicago Author-Date (17th edition)', heading: 'References' },
  { id: 'chicago-notes', label: 'Chicago Notes and Bibliography (17th edition)', heading: 'Bibliography' },
  { id: 'harvard', label: 'Harvard (Cite Them Right)', heading: 'References' },
  { id: 'ieee', label: 'IEEE', heading: 'References', numbered: true },
  { id: 'mla', label: 'MLA (9th edition)', heading: 'Works Cited' }
]
export const DEFAULT_BIB_STYLE: StyleId = 'apa'
export const isKnownStyle = (id: string): id is StyleId => BIB_STYLES.some(s => s.id === id)
/** Styles Word documents use that Quill cannot format: kept as `word:<xsl>|<name>|<version>`. */
export const isForeignStyle = (id: string): boolean => id.startsWith('word:')
export const styleLabel = (id: string): string => BIB_STYLES.find(s => s.id === id)?.label ?? (isForeignStyle(id) ? id.slice(5).split('|')[1] || 'Word style' : id)
export const bibliographyOf = (settings: DocSettings): { style: string; sources: BibSource[] } => settings.bibliography ?? { style: DEFAULT_BIB_STYLE, sources: [] }
