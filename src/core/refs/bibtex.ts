/** BibTeX / BibLaTeX import and export. */
import type { BibSource } from '../model/schema'
import { formatPeople, normalizeSource, parsePerson, type SourceAuthor } from './sources'
import { monthIndex } from './text'

const ACCENTS: Record<string, string> = { '`': '\u0300', "'": '\u0301', '^': '\u0302', '~': '\u0303', '=': '\u0304', u: '\u0306', '.': '\u0307', '"': '\u0308', r: '\u030a', H: '\u030b', v: '\u030c', d: '\u0323', c: '\u0327', k: '\u0328', b: '\u0331' }
const SYMBOLS: Record<string, string> = { ss: 'ß', ae: 'æ', AE: 'Æ', oe: 'œ', OE: 'Œ', o: 'ø', O: 'Ø', l: 'ł', L: 'Ł', aa: 'å', AA: 'Å', i: 'ı', j: 'ȷ', dh: 'ð', DH: 'Ð', th: 'þ', TH: 'Þ', textendash: '–', textemdash: '—', textquoteright: '’', textquoteleft: '‘', textquotedblleft: '“', textquotedblright: '”', ldots: '…', dots: '…', textellipsis: '…', copyright: '©', textregistered: '®', texttrademark: '™', textdegree: '°', S: '§', P: '¶', pounds: '£', texteuro: '€', textbackslash: '\\', textasciitilde: '~', textunderscore: '_', textasciicircum: '^' }
/** LaTeX text to plain Unicode. Unknown commands keep their argument. */
export function latexToText(value: string): string {
  let s = value.replace(/\\([`'^~=.])\s*\{?\\?([A-Za-z])\}?/g, (_, a: string, ch: string) => (ch + ACCENTS[a]).normalize('NFC')).replace(/\\"\s*\{?\\?([A-Za-z])\}?/g, (_, ch: string) => (ch + ACCENTS['"']).normalize('NFC'))
  s = s.replace(/\\([uvHcdbrk])(?:\s*\{\\?([A-Za-z])\}|\s+([A-Za-z]))/g, (_, a: string, x: string, y: string) => ((x ?? y) + ACCENTS[a]).normalize('NFC'))
  s = s.replace(/\\([A-Za-z]+)(?:\{\}|\s+|(?![A-Za-z]))/g, (m, name: string) => SYMBOLS[name] ?? (['emph', 'textit', 'textbf', 'textsc', 'texttt', 'mbox', 'url', 'href', 'enquote', 'textsuperscript', 'textsubscript', 'it', 'bf', 'em', 'sc', 'rm'].includes(name) ? '' : m.replace(/^\\/, '')))
  return s.replace(/\\([&%$#_{}])/g, (_, c: string) => c === '{' ? '\u0001' : c === '}' ? '\u0002' : c).replace(/(^|[^\\])\$([^$]*)\$/g, '$1$2').replace(/---/g, '—').replace(/--/g, '–').replace(/``/g, '“').replace(/''/g, '”').replace(/~/g, ' ').replace(/[{}]/g, '').replace(/\u0001/g, '{').replace(/\u0002/g, '}').replace(/\\([ ,;:!/])/g, (_, c: string) => c === ' ' ? ' ' : '').replace(/\s+/g, ' ').trim()
}

interface RawEntry { type: string; key: string; fields: Record<string, string> }
/** Tolerant reader: a broken entry is skipped and parsing resumes at the next "@". */
export function parseBibtex(text: string): RawEntry[] {
  const out: RawEntry[] = [], macros: Record<string, string> = Object.fromEntries(['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].map((m, i) => [m, String(i + 1)]))
  let i = 0
  const ws = () => { while (i < text.length && /\s/.test(text[i])) i++ }
  const braced = (): string => { let depth = 0; const from = i + 1; for (; i < text.length; i++) { if (text[i] === '\\') { i++; continue } if (text[i] === '{') depth++; else if (text[i] === '}' && --depth === 0) { i++; return text.slice(from, i - 1) } } throw new Error('Unbalanced braces') }
  const quotedValue = (): string => { let depth = 0; const from = ++i; for (; i < text.length; i++) { if (text[i] === '\\') { i++; continue } if (text[i] === '{') depth++; else if (text[i] === '}') depth--; else if (text[i] === '"' && depth === 0) { i++; return text.slice(from, i - 1) } } throw new Error('Unterminated string') }
  const value = (): string => {
    let v = ''
    for (;;) {
      ws()
      if (text[i] === '{') v += braced(); else if (text[i] === '"') v += quotedValue()
      else { const m = /^[^\s,#{}()"]+/.exec(text.slice(i, i + 200)); if (!m) throw new Error('Value expected'); i += m[0].length; v += /^\d+$/.test(m[0]) ? m[0] : macros[m[0].toLowerCase()] ?? m[0] }
      ws()
      if (text[i] !== '#') return v
      i++
    }
  }
  while ((i = text.indexOf('@', i)) >= 0) {
    const head = /^@\s*([A-Za-z]+)\s*([{(])/.exec(text.slice(i, i + 80)), at = i
    if (!head) { i++; continue }
    const type = head[1].toLowerCase(), close = head[2] === '{' ? '}' : ')'
    i += head[0].length
    try {
      if (type === 'comment' || type === 'preamble') { i = at + head[0].length - 1; if (close === '}') braced(); continue }
      if (type === 'string') { ws(); const m = /^([^\s=]+)\s*=/.exec(text.slice(i, i + 200)); if (!m) throw new Error('Macro expected'); i += m[0].length; macros[m[1].toLowerCase()] = value(); continue }
      const key = /^\s*([^,\s}]*)\s*/.exec(text.slice(i, i + 400))!; i += key[0].length
      const entry: RawEntry = { type, key: key[1], fields: {} }
      while (i < text.length) {
        ws()
        if (text[i] === ',') { i++; continue }
        if (text[i] === close) { i++; break }
        const name = /^([A-Za-z][\w:.+-]*)\s*=/.exec(text.slice(i, i + 100))
        if (!name) throw new Error('Field expected')
        i += name[0].length
        entry.fields[name[1].toLowerCase()] = value()
      }
      out.push(entry)
    } catch { i = at + 1 }
  }
  return out
}
/** Split "A and B and {C and D}" on top-level "and". */
function splitAnd(value: string): string[] {
  const parts: string[] = []; let depth = 0, from = 0
  for (let i = 0; i < value.length; i++) {
    if (value[i] === '{') depth++; else if (value[i] === '}') depth--
    else if (!depth) { const m = /^\s+and\s+/i.exec(value.slice(i, i + 12)); if (m) { parts.push(value.slice(from, i)); i += m[0].length - 1; from = i + 1 } }
  }
  return [...parts, value.slice(from)].map(s => s.trim()).filter(s => s && s.toLowerCase() !== 'others')
}
function names(value: string): { people: SourceAuthor[]; corporate?: string } {
  const parts = splitAnd(value), whole = parts.length === 1 && /^\{[\s\S]*\}$/.test(parts[0]) && !/^\{[^{}]*\}[^]*\{/.test(parts[0])
  if (whole && /[\s,]/.test(latexToText(parts[0]))) return { people: [], corporate: latexToText(parts[0]) }
  return { people: parts.map(p => { if (/^\{[^{}]*\}$/.test(p)) return { last: latexToText(p) }; const jr = latexToText(p).split(',').map(s => s.trim()); return jr.length === 3 ? { ...parsePerson(`${jr[0]}, ${jr[2]}`)!, last: `${jr[0]} ${jr[1]}` } : parsePerson(jr.join(', ')) }).filter((p): p is SourceAuthor => !!p) }
}
const TYPE: Record<string, string> = { article: 'JournalArticle', book: 'Book', mvbook: 'Book', booklet: 'Book', manual: 'Book', proceedings: 'Book', collection: 'Book', inbook: 'BookSection', incollection: 'BookSection', inproceedings: 'ConferenceProceedings', conference: 'ConferenceProceedings', phdthesis: 'Report', mastersthesis: 'Report', thesis: 'Report', techreport: 'Report', report: 'Report', online: 'InternetSite', electronic: 'InternetSite', www: 'InternetSite', patent: 'Patent', movie: 'Film', video: 'Film', audio: 'SoundRecording', music: 'SoundRecording', artwork: 'Art', image: 'Art', performance: 'Performance', jurisdiction: 'Case' }

export function sourcesFromBibtex(text: string, taken: Iterable<string> = []): BibSource[] {
  const used = new Set(taken), out: BibSource[] = []
  for (const e of parseBibtex(text)) {
    const g = (...keys: string[]) => { for (const k of keys) { const v = e.fields[k]; if (v?.trim()) return latexToText(v) } return '' }
    let type = TYPE[e.type] ?? (e.fields.url || /\\url/.test(e.fields.howpublished ?? '') ? 'InternetSite' : 'Misc')
    if (e.type === 'article' && /magazine|newspaper/i.test(g('entrysubtype'))) type = 'ArticleInAPeriodical'
    const who = names(e.fields.author ?? ''), fields: Record<string, string> = {}, date = /^(\d{4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?/.exec(g('date')), seen = /^(\d{4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?/.exec(g('urldate'))
    const set = (key: string, v: string | undefined) => { if (v) fields[key] = v }
    const month = (v: string | undefined) => { const i = monthIndex(v); return i < 0 ? v : MONTH[i] }
    const editor = names(e.fields.editor ?? ''), ed = editor.corporate ?? formatPeople(editor.people), translator = names(e.fields.translator ?? '')
    set('Editor', ed); set('Translator', formatPeople(translator.people))
    set('Month', month(date?.[2] ?? g('month'))); set('Day', date?.[3]?.replace(/^0/, '') ?? g('day'))
    set('Volume', g('volume')); set('Issue', g('number', 'issue')); set('Pages', g('pages').replace(/\s*–\s*/g, '-')); set('Edition', g('edition').replace(/^(\d+)(?:st|nd|rd|th)$/, '$1'))
    set('City', g('address', 'location')); set('Publisher', g('publisher', 'organization')); set('NumberVolumes', g('volumes')); set('ShortTitle', g('shorttitle')); set('StandardNumber', g('isbn', 'issn')); set('Comments', g('annote', 'annotation')); set('ChapterNumber', g('chapter'))
    set('DOI', (e.fields.doi ?? '').replace(/[{}]/g, '').replace(/\\_/g, '_').trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, ''))
    set('URL', (e.fields.url ?? /\\url\{([^}]*)\}/.exec(e.fields.howpublished ?? '')?.[1] ?? '').replace(/[{}]/g, '').replace(/\\([_%&#~])/g, '$1').trim())
    if (seen) { set('YearAccessed', seen[1]); set('MonthAccessed', month(seen[2])); set('DayAccessed', seen[3]?.replace(/^0/, '')) }
    if (type === 'JournalArticle') set('JournalName', g('journaltitle', 'journal'))
    if (type === 'ArticleInAPeriodical') set('PeriodicalTitle', g('journaltitle', 'journal'))
    if (type === 'BookSection') set('BookTitle', g('booktitle')); if (type === 'ConferenceProceedings') set('ConferenceName', g('booktitle', 'eventtitle'))
    if (type === 'InternetSite') { set('InternetSiteTitle', g('organization', 'publisher', 'journaltitle')); delete fields.Publisher }
    if (type === 'Report') { set('Institution', g('school', 'institution')); set('ThesisType', { phdthesis: g('type') || 'PhD thesis', mastersthesis: g('type') || 'Master’s thesis' }[e.type] ?? ({ phdthesis: 'PhD thesis', mathesis: 'Master’s thesis', techreport: 'Technical report', '': e.type === 'thesis' ? 'Thesis' : '' } as Record<string, string>)[g('type').toLowerCase()] ?? g('type')); set('ReportNumber', g('number')); delete fields.Issue }
    if (type === 'Patent') { set('PatentNumber', g('number')); delete fields.Issue }
    const subtitle = g('subtitle'), title = g('title') + (subtitle ? `: ${subtitle}` : '')
    if (e.type === 'inbook' && !e.fields.booktitle) { set('BookTitle', title) }
    if (!title && !e.fields.author && !Object.keys(fields).length) continue
    const source = normalizeSource({ tag: tagFrom(e.key, used), type, authors: who.people, corporateAuthor: who.corporate, title: e.type === 'inbook' && !e.fields.booktitle && g('chapter') ? `Chapter ${g('chapter')}` : title, year: date?.[1] ?? (g('year') || undefined), fields }, used)
    used.add(source.tag); out.push(source)
  }
  return out
}
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
/** Citation keys become tags; a clash gets a number. */
export function tagFrom(key: string, used: Set<string>): string {
  const base = key.replace(/[\s"\\{},%#~]/g, '')
  if (!base) return ''
  const lower = new Set([...used].map(t => t.toLowerCase()))
  if (!lower.has(base.toLowerCase())) return base
  for (let i = 2; ; i++) if (!lower.has(`${base}-${i}`.toLowerCase())) return `${base}-${i}`
}

const EXPORT_TYPE: Record<string, string> = { Book: 'book', BookSection: 'incollection', JournalArticle: 'article', ArticleInAPeriodical: 'article', ConferenceProceedings: 'inproceedings', Report: 'techreport', Patent: 'patent' }
const latex = (s: string) => s.replace(/\\/g, '\\textbackslash{}').replace(/([&%$#_{}])/g, (m, c: string, at: number, all: string) => all.slice(0, at).endsWith('\\textbackslash') || c === '}' && all.slice(0, at).endsWith('\\textbackslash{') ? c : `\\${c}`).replace(/~/g, '\\textasciitilde{}').replace(/–/g, '--').replace(/—/g, '---')
export function sourcesToBibtex(sources: readonly BibSource[]): string {
  return sources.map(s => {
    const f = s.fields, thesis = s.type === 'Report' && /thes|dissert/i.test(f.ThesisType ?? ''), kind = thesis ? /master/i.test(f.ThesisType) ? 'mastersthesis' : 'phdthesis' : EXPORT_TYPE[s.type] ?? 'misc', web = s.type === 'InternetSite' || s.type === 'DocumentFromInternetSite'
    const rows: [string, string][] = [], add = (k: string, v: string | undefined, raw = false) => { if (v) rows.push([k, raw ? v : latex(v)]) }
    const and = (v: string | undefined) => v?.split(/\s*;\s*/).filter(Boolean).join(' and ')
    add('author', s.corporateAuthor ? `{${latex(s.corporateAuthor)}}` : and(latex(formatPeople(s.authors))), true); add('title', s.title); add('year', s.year)
    const m = monthIndex(f.Month); if (m >= 0) add('month', MONTH[m].slice(0, 3).toLowerCase(), true); else add('month', f.Month)
    add('day', f.Day); add('editor', and(f.Editor)); add('translator', and(f.Translator)); add('journal', f.JournalName || f.PeriodicalTitle); if (s.type === 'ArticleInAPeriodical') add('entrysubtype', 'magazine'); add('booktitle', f.BookTitle || f.ConferenceName)
    add('volume', f.Volume); add('number', f.Issue || f.ReportNumber || f.PatentNumber); add('pages', f.Pages?.replace(/\s*[-–]+\s*/g, '--'), true); add('edition', f.Edition); add(thesis ? 'school' : 'institution', f.Institution); add('type', f.ThesisType); add('publisher', f.Publisher); add('organization', web ? f.InternetSiteTitle : f.ProductionCompany); add('address', [f.City, f.StateProvince, f.CountryRegion].filter(Boolean).join(', '))
    add('isbn', f.StandardNumber); add('shorttitle', f.ShortTitle); add('doi', f.DOI, true); add('url', f.URL, true)
    if (f.YearAccessed) { const am = monthIndex(f.MonthAccessed); add('urldate', f.YearAccessed + (am >= 0 ? `-${String(am + 1).padStart(2, '0')}${f.DayAccessed ? `-${f.DayAccessed.padStart(2, '0')}` : ''}` : '')) }
    add('annote', f.Comments)
    return `@${web ? 'online' : kind}{${s.tag},\n${rows.map(([k, v]) => `  ${k} = ${k === 'month' && m >= 0 ? v : `{${v}}`}`).join(',\n')}\n}\n`
  }).join('\n')
}
