/** The Chicago Manual of Style, 17th edition: author-date, and notes and bibliography. */
import type { BibSource } from '../../model/schema'
import { decorate, hasExtras, type Cited, type CitationStyle } from '../style'
import { Line, accessed, contributors, dq, edition, givenLast, hasNames, imprint, initials, initialsLast, isPartOfWork, isPlaceholder, isThesis, joinNames, lastGiven, link, monthIndex, people, published, range, shortTitle, usDate, type Run } from '../text'

const isWeb = (s: BibSource) => s.type === 'InternetSite' || s.type === 'DocumentFromInternetSite'
const quoted = (s: BibSource) => isPartOfWork(s) || isWeb(s) || isThesis(s)
const byTitle = (s: BibSource) => s.type === 'Case'
const yearText = (s: BibSource, suffix: string) => s.year ? s.year + suffix : `n.d.${suffix ? `-${suffix}` : ''}`
const nameList = (s: BibSource, field: string) => { const p = people(s, field); return p.length > 3 ? `${givenLast(p[0])} et al.` : joinNames(p.map(givenLast)) }

/** Bibliography author element: "Smith, John, Jane Doe, and Bob Lee"; more than ten authors list seven. */
function listAuthors(s: BibSource): string {
  const who = contributors(s)
  if (byTitle(s)) return ''
  if (who.corporate) return who.corporate
  const p = who.people
  if (!p.length) return ''
  const names = p.map((x, i) => i ? givenLast(x) : lastGiven(x))
  const text = p.length === 1 ? names[0] : p.length > 10 ? `${names.slice(0, 7).join(', ')}, et al.` : `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]}`
  const role = who.role === 'editor' ? p.length > 1 ? 'eds.' : 'ed.' : s.type === 'Film' ? 'dir.' : ''
  return role ? `${text}, ${role}` : text
}
const publisherOf = (s: BibSource): string => { const f = s.fields; const who = contributors(s).corporate; const p = [f.Publisher, f.Institution, f.ProductionCompany, f.Distributor].find(x => x && x !== who); return imprint(s, p ?? '') }
const access = (s: BibSource) => { const a = accessed(s); return a.year ? usDate(a) : '' }

/** Everything after author/date. `year` is set for the notes-bibliography form, where the date comes late. */
function bibliographyBody(l: Line, s: BibSource, notes: boolean): void {
  const f = s.fields, dated = usDate({ ...published(s) }), year = s.year || 'n.d.'
  const title = () => { if (quoted(s)) l.t(`${dq(s.title, '.')} `); else l.i(s.title || s.tag).stop() }
  const imprintEnd = (extra = '') => { const at = [publisherOf(s), extra].filter(Boolean); if (notes) l.t([at.join('. '), year].filter(Boolean).join(', ')).stop(); else if (at.length) l.t(at.join('. ')).stop() }
  title()
  switch (s.type) {
    case 'JournalArticle': {
      if (f.JournalName) l.i(f.JournalName)
      if (notes) { if (f.Volume) l.t(` ${f.Volume}`); if (f.Issue) l.t(`${f.Volume ? ',' : ''} no. ${f.Issue}`); l.t(` (${usDate({ ...published(s), day: '', year })})`); if (f.Pages) l.t(`: ${range(f.Pages)}`) }
      else { if (f.Volume) l.t(` ${f.Volume}`); if (f.Issue) l.t(f.Volume ? ` (${f.Issue})` : `, no. ${f.Issue}`); if (f.Pages) l.t(`${f.Volume && !f.Issue ? ':' : f.Volume || f.Issue ? ': ' : ', '}${range(f.Pages)}`) }
      l.stop(); break
    }
    case 'ArticleInAPeriodical': if (f.PeriodicalTitle) l.i(f.PeriodicalTitle); if (dated && (notes || monthIndex(f.Month) >= 0)) l.t(`${f.PeriodicalTitle ? ', ' : ''}${dated}`); else if (notes) l.t(`${f.PeriodicalTitle ? ', ' : ''}${year}`); l.stop(); break
    case 'BookSection': case 'ConferenceProceedings': {
      const book = f.BookTitle || f.ConferenceName, ed = nameList(s, 'Editor'), more = [edition(s), f.Volume ? `vol. ${f.Volume}` : ''].filter(Boolean)
      if (book) l.t('In ').i(book); for (const m of more) l.t(`, ${m}`); if (ed) l.t(`${book ? ', edited' : 'Edited'} by ${ed}`); if (f.Pages) l.t(`, ${range(f.Pages)}`); if (book || ed) l.stop(); imprintEnd(); break
    }
    case 'InternetSite': case 'DocumentFromInternetSite': {
      const site = f.InternetSiteTitle || f.ProductionCompany || f.Publisher
      if (site && site !== contributors(s).corporate && site !== s.title) l.t(site).stop()
      if (s.year && (notes || monthIndex(f.Month) >= 0)) l.t(dated).stop(); else if (!s.year && access(s)) l.t(`Accessed ${access(s)}`).stop()
      break
    }
    case 'Report': if (isThesis(s)) l.t([f.ThesisType, f.Institution, notes ? year : ''].filter(Boolean).join(', ')).stop(); else { if (f.ThesisType || f.ReportNumber) l.t([f.ThesisType, f.ReportNumber].filter(Boolean).join(' ')).stop(); imprintEnd() } break
    case 'Interview': { const by = nameList(s, 'Interviewer'); l.t(by ? `Interview by ${by}` : 'Interview').stop(); if (f.BroadcastTitle) l.i(f.BroadcastTitle).t(dated && monthIndex(f.Month) >= 0 || notes ? `, ${dated || year}` : '').stop(); else if (notes || monthIndex(f.Month) >= 0) l.t(dated || year).stop(); break }
    case 'Patent': l.t([f.CountryRegion, 'Patent', f.PatentNumber].filter(Boolean).join(' ')); if (notes || monthIndex(f.Month) >= 0) l.t(`, issued ${dated || year}`); l.stop(); break
    case 'Case': l.t([f.Reporter, f.CaseNumber || f.AbbreviatedCaseNumber].filter(Boolean).join(' ') + ` (${[f.Court, year].filter(Boolean).join(' ')})`).stop(); break
    case 'Art': case 'Film': case 'Performance': case 'SoundRecording': { const at = [f.AlbumTitle, f.Theater, s.type === 'Art' ? [f.Medium, f.Institution, f.City].filter(Boolean).join('. ') : publisherOf(s), s.type === 'Art' ? '' : f.Medium].filter(Boolean).join('. '); if (notes) l.t([at, monthIndex(f.Month) >= 0 ? dated : year].filter(Boolean).join(', ')).stop(); else if (at) l.t(at).stop(); break }
    default: {
      if (edition(s)) l.t(cap(edition(s))).stop()
      if (nameList(s, 'Translator')) l.t(`Translated by ${nameList(s, 'Translator')}`).stop()
      if (contributors(s).role === 'author' && nameList(s, 'Editor')) l.t(`Edited by ${nameList(s, 'Editor')}`).stop()
      if (f.Volume) l.t(`Vol. ${f.Volume}`).stop()
      imprintEnd()
    }
  }
  const href = link(s)
  if (href) l.url(href)
}
const cap = (s: string) => s && s[0].toUpperCase() + s.slice(1)

function shortAuthor(c: Cited): string {
  const who = contributors(c.source)
  if (byTitle(c.source) || !hasNames(who)) return ''
  if (who.corporate) return who.corporate
  const p = who.people, names = p.map((x, i) => i === 0 && c.sameSurname && initials(x) ? initialsLast(x) : x.last)
  return p.length <= 3 || c.showNames >= p.length ? joinNames(names) : `${names.slice(0, Math.max(1, c.showNames)).join(', ')} et al.`
}
const titleRuns = (s: BibSource, punct = ''): Run[] => quoted(s) ? [{ text: dq(shortTitle(s), punct) }] : [{ text: shortTitle(s), italic: true }, ...(punct ? [{ text: punct }] : [])]
const locator = (c: Cited): string => { const p = c.item.pages ? range(c.item.pages) : ''; return c.item.volume ? p ? `${c.item.volume}:${p}` : `vol. ${c.item.volume}` : p }

export const chicago: CitationStyle = {
  compare: 'year',
  cite(items) {
    const l = new Line(); l.t('(')
    items.forEach((c, i) => {
      const prev = items[i - 1], grouped = !!prev && prev.authorKey === c.authorKey && !hasExtras(prev.item) && !c.item.prefix && !c.item.suppressAuthor && !prev.item.suppressAuthor && !c.item.suppressYear && !isPlaceholder(c.source) && !isPlaceholder(prev.source)
      if (i) l.t(grouped ? ', ' : '; ')
      if (isPlaceholder(c.source)) { decorate(l, c.item, [{ text: [c.source.tag, locator(c)].filter(Boolean).join(', ') }]); return }
      const b = new Line()
      if (!c.item.suppressAuthor && !grouped) { const name = shortAuthor(c); if (name) b.t(name); else if (!c.item.suppressTitle) b.add(titleRuns(c.source)) }
      if (!c.item.suppressYear) b.t(`${b.empty ? '' : c.source.year ? ' ' : ', '}${yearText(c.source, c.suffix)}`)
      if (locator(c)) b.t(`${b.empty ? '' : ', '}${locator(c)}`)
      decorate(l, c.item, b.empty ? shortAuthor(c) ? [{ text: shortAuthor(c) }] : titleRuns(c.source) : b.runs)
    })
    return l.t(')').runs
  },
  entry(s, info) {
    const l = new Line(), names = listAuthors(s)
    if (names) l.t(names).stop().t(`${yearText(s, info.suffix)}. `); else l.afterTitle = `${yearText(s, info.suffix)}. `
    if (!names && quoted(s)) { l.t(dq(s.title, '.')).t(` ${yearText(s, info.suffix)}. `); l.afterTitle = undefined; const rest = new Line(); bibliographyBody(rest, s, false); l.add(dropTitle(rest.runs, dq(s.title, '.') + ' ')) } else bibliographyBody(l, s, false)
    return l.finish(true)
  }
}
function dropTitle(runs: Run[], title: string): Run[] { return runs[0]?.text.startsWith(title) ? [{ ...runs[0], text: runs[0].text.slice(title.length) }, ...runs.slice(1)].filter(r => r.text) : runs }

/** Full note: John Smith, *Title*, 2nd ed. (City: Publisher, 2020), 12 */
function fullNote(c: Cited): Run[] {
  const s = c.source, f = s.fields, l = new Line(), who = contributors(s), year = s.year || 'n.d.', at = locator(c), dated = usDate(published(s))
  const names = byTitle(s) || c.item.suppressAuthor ? '' : who.corporate ?? (who.people.length > 3 ? `${givenLast(who.people[0])} et al.` : joinNames(who.people.map(givenLast)))
  if (names) l.t(`${names}${who.role === 'editor' ? who.people.length > 1 ? ', eds.' : ', ed.' : s.type === 'Film' ? ', dir.' : ''}, `)
  const paren = (parts: (string | undefined)[]) => { const p = parts.filter(Boolean).join(', '); if (p) l.t(` (${p})`) }
  if (quoted(s)) l.t(dq(s.title, isThesis(s) ? '' : ',')); else l.i(s.title || s.tag)
  const page = (sep = ', ') => { if (at) l.t(`${sep}${at}`) }
  const href = link(s)
  switch (s.type) {
    case 'JournalArticle': l.t(' '); if (f.JournalName) l.i(f.JournalName); if (f.Volume) l.t(` ${f.Volume}`); if (f.Issue) l.t(`${f.Volume ? ',' : ''} no. ${f.Issue}`); l.t(` (${usDate({ ...published(s), day: '', year })})`); if (at || f.Pages) l.t(`: ${at || range(f.Pages)}`); if (href) l.t(', ').url(href); return l.runs
    case 'ArticleInAPeriodical': l.t(' '); if (f.PeriodicalTitle) l.i(f.PeriodicalTitle).t(', '); l.t(dated || year); page(); if (href) l.t(', ').url(href); return l.runs
    case 'BookSection': case 'ConferenceProceedings': { const book = f.BookTitle || f.ConferenceName; if (book) l.t(' in ').i(book); if (nameList(s, 'Editor')) l.t(`, ed. ${nameList(s, 'Editor')}`); if (edition(s)) l.t(`, ${edition(s)}`); if (f.Volume) l.t(`, vol. ${f.Volume}`); paren([publisherOf(s), year]); page(); if (href) l.t(', ').url(href); return l.runs }
    case 'InternetSite': case 'DocumentFromInternetSite': { const site = f.InternetSiteTitle || f.ProductionCompany || f.Publisher; if (site && site !== who.corporate && site !== s.title) l.t(` ${site},`); if (s.year) l.t(` ${dated}`); else if (access(s)) l.t(` accessed ${access(s)}`); else l.t(' n.d.'); page(); if (href) l.t(', ').url(href); return l.runs }
    case 'Report': if (!isThesis(s) && (f.ThesisType || f.ReportNumber)) l.t(`, ${[f.ThesisType, f.ReportNumber].filter(Boolean).join(' ')}`); paren(isThesis(s) ? [f.ThesisType, f.Institution, year] : [publisherOf(s), year]); break
    case 'Interview': { const by = nameList(s, 'Interviewer'); l.t(by ? ` interview by ${by}` : ' interview'); if (f.BroadcastTitle) l.t(', ').i(f.BroadcastTitle); l.t(`, ${dated || year}`); break }
    case 'Patent': l.t(`, ${[f.CountryRegion, 'Patent', f.PatentNumber].filter(Boolean).join(' ')}, issued ${dated || year}`); break
    case 'Case': l.t(`, ${[f.Reporter, f.CaseNumber || f.AbbreviatedCaseNumber].filter(Boolean).join(' ')}`); l.t(` (${[f.Court, year].filter(Boolean).join(' ')})`); break
    default: if (nameList(s, 'Translator')) l.t(`, trans. ${nameList(s, 'Translator')}`); if (who.role === 'author' && nameList(s, 'Editor')) l.t(`, ed. ${nameList(s, 'Editor')}`); if (edition(s)) l.t(`, ${edition(s)}`); if (f.Volume) l.t(`, vol. ${f.Volume}`); if (s.type === 'Art' && f.Medium) l.t(`, ${f.Medium}`); paren([f.AlbumTitle, f.Theater, publisherOf(s), year])
  }
  page()
  if (href && s.type !== 'Book') l.t(', ').url(href)
  return l.runs
}
/** Later mentions: Smith, *Short Title*, 12 */
function shortNote(c: Cited): Run[] {
  const l = new Line(), name = c.item.suppressAuthor ? '' : shortAuthor(c), at = locator(c)
  if (name) l.t(`${name}, `)
  if (!c.item.suppressTitle || !name) l.add(titleRuns(c.source, at ? ',' : '')); else if (!at) return [{ text: name }]
  if (at) l.t(`${/, $/.test(l.text) ? '' : ' '}${at}`)
  return l.runs
}
export const chicagoNotes: CitationStyle = {
  compare: 'title',
  cite(items) {
    const l = new Line()
    items.forEach((c, i) => { if (i) l.t('; '); decorate(l, c.item, isPlaceholder(c.source) ? [{ text: [c.source.tag, locator(c)].filter(Boolean).join(', ') }] : c.first ? fullNote(c) : shortNote(c)) })
    return l.runs
  },
  entry(s) {
    const l = new Line(), names = listAuthors(s)
    if (names) l.t(names).stop()
    bibliographyBody(l, s, true)
    return l.finish(true)
  }
}
