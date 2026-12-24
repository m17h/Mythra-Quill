/** APA Style, 7th edition. */
import type { BibSource } from '../../model/schema'
import { decorate, hasExtras, type Cited, type CitationStyle } from '../style'
import { Line, accessed, contributors, doi, dq, edition, hasNames, initialsLast, isPartOfWork, isThesis, joinNames, lastInitials, link, monthIndex, pageLabel, people, published, range, shortTitle, usDate, isPlaceholder, initials, type Run } from '../text'

const yearText = (s: BibSource, suffix: string): string => s.year ? s.year + suffix : `n.d.${suffix ? `-${suffix}` : ''}`
function authorText(c: Cited): Run[] {
  const s = c.source, who = contributors(s)
  if (!hasNames(who)) {
    if (c.item.suppressTitle) return []
    const title = shortTitle(s)
    return isPartOfWork(s) ? [{ text: dq(title) }] : [{ text: title, italic: true }]
  }
  if (who.corporate) return [{ text: who.corporate }]
  const p = who.people, first = c.sameSurname && initials(p[0]) ? initialsLast(p[0]) : p[0].last
  if (p.length === 1) return [{ text: first }]
  if (p.length === 2) return [{ text: `${first} & ${p[1].last}` }]
  const show = Math.max(1, c.showNames)
  const names = [first, ...p.slice(1).map(x => x.last)]
  return [{ text: show >= p.length - 1 && show > 1 ? joinNames(names, '&') : `${names.slice(0, show).join(', ')}${show > 1 ? ',' : ''} et al.` }]
}
function locator(c: Cited): string { return [c.item.volume ? `Vol. ${c.item.volume}` : '', c.item.pages ? pageLabel(c.item.pages) : ''].filter(Boolean).join(', ') }

/** "(2020, March 5)" for dated web pages and periodicals, "(2020)" otherwise. */
function dateElement(s: BibSource, suffix: string): string {
  const d = published(s), full = ['InternetSite', 'DocumentFromInternetSite', 'ArticleInAPeriodical', 'Interview', 'Performance'].includes(s.type)
  return `(${yearText(s, suffix)}${full && s.year && monthIndex(s.fields.Month) >= 0 ? `, ${d.month}${d.day ? ` ${d.day}` : ''}` : ''}).`
}
function authorList(s: BibSource): string {
  const who = contributors(s)
  if (who.corporate) return who.corporate
  const names = who.people.map(p => lastInitials(p))
  const text = names.length <= 1 ? names[0] ?? '' : names.length <= 20 ? `${names.slice(0, -1).join(', ')}, & ${names[names.length - 1]}` : `${names.slice(0, 19).join(', ')}, . . . ${names[names.length - 1]}`
  const many = who.people.length > 1
  const role = who.role === 'editor' ? many ? 'Eds.' : 'Ed.' : s.type === 'Film' ? many ? 'Directors' : 'Director' : ''
  return role ? `${text} (${role})` : text
}
const editors = (s: BibSource): string => { const e = people(s, 'Editor'); return e.length ? `${joinNames(e.map(p => initialsLast(p)), '&')} (${e.length > 1 ? 'Eds.' : 'Ed.'})` : '' }
const paren = (parts: string[]): string => { const p = parts.filter(Boolean); return p.length ? ` (${p.join(', ')})` : '' }

function details(l: Line, s: BibSource): void {
  const f = s.fields, trans = people(s, 'Translator'), translated = trans.length ? `${joinNames(trans.map(p => initialsLast(p)), '&')}, Trans.` : ''
  const contributorNote = [contributors(s).role === 'author' && people(s, 'Editor').length ? editors(s).replace(/ \((Eds?\.)\)$/, ', $1') : '', translated].filter(Boolean).join('; ')
  const publisher = f.Publisher || f.ProductionCompany || ''
  const vol = f.Volume ? `Vol. ${f.Volume}` : ''
  switch (s.type) {
    case 'JournalArticle': case 'ArticleInAPeriodical': {
      l.t(s.title).stop()
      const name = f.JournalName || f.PeriodicalTitle || ''
      if (name) l.i(name)
      if (f.Volume) l.t(name ? ', ' : '').i(f.Volume)
      if (f.Issue) l.t(f.Volume ? `(${f.Issue})` : `${name ? ', ' : ''}(${f.Issue})`)
      if (f.Pages) l.t(`, ${range(f.Pages)}`)
      l.stop(); return
    }
    case 'BookSection': case 'ConferenceProceedings': {
      l.t(s.title).stop()
      const book = f.BookTitle || f.ConferenceName || '', ed = editors(s) || (people(s, 'BookAuthor').length ? joinNames(people(s, 'BookAuthor').map(p => initialsLast(p)), '&') : '')
      if (book || ed) { l.t('In '); if (ed) l.t(`${ed}${book ? ', ' : ''}`); if (book) l.i(book); l.t(paren([edition(s), vol, f.Pages ? pageLabel(f.Pages) : ''])); l.stop() }
      if (publisher) l.t(publisher).stop()
      return
    }
    case 'Report': {
      l.i(s.title)
      if (isThesis(s)) l.t(` [${[f.ThesisType, f.Institution].filter(Boolean).join(', ')}]`).stop()
      else { l.t(paren([f.ReportNumber ? /\D\s/.test(f.ReportNumber) ? f.ReportNumber : `Report No. ${f.ReportNumber}` : ''])); if (f.ThesisType) l.t(` [${f.ThesisType}]`); l.stop() }
      const by = isThesis(s) ? publisher : [f.Institution, publisher].filter((x, i, a) => x && a.indexOf(x) === i && x !== s.corporateAuthor).join('; ')
      if (by) l.t(by).stop()
      return
    }
    case 'InternetSite': case 'DocumentFromInternetSite': {
      l.i(s.title); if (f.Medium) l.t(` [${f.Medium}]`); l.stop()
      const site = f.InternetSiteTitle || publisher
      if (site && site !== s.corporateAuthor && site !== s.title) l.t(site).stop()
      return
    }
    case 'SoundRecording':
      if (f.AlbumTitle) l.t(`${s.title} [${f.Medium || 'Song'}]`).stop().t('On ').i(f.AlbumTitle).stop(); else l.i(s.title).t(` [${f.Medium || 'Album'}]`).stop()
      if (publisher) l.t(publisher).stop(); return
    case 'Film': l.i(s.title).t(` [${f.Medium && !/dvd|blu/i.test(f.Medium) ? f.Medium : 'Film'}]`).stop(); { const by = f.ProductionCompany || f.Distributor; if (by) l.t(by).stop() } return
    case 'Art': l.i(s.title).t(f.Medium ? ` [${f.Medium}]` : '').stop(); { const at = [f.Institution, f.City, f.StateProvince, f.CountryRegion].filter(Boolean).join(', '); if (at) l.t(at).stop() } return
    case 'Performance': l.i(s.title).t(` [${f.Medium || 'Performance'}]`).stop(); { const at = [f.Theater, f.City, f.StateProvince, f.CountryRegion].filter(Boolean).join(', '); if (at) l.t(at).stop() } return
    case 'Interview': { l.i(s.title); const by = people(s, 'Interviewer'); l.t(` [Interview${by.length ? ` by ${joinNames(by.map(p => initialsLast(p)), '&')}` : ''}]`).stop(); if (f.BroadcastTitle) l.i(f.BroadcastTitle).stop(); const at = f.Broadcaster || f.Station || publisher; if (at) l.t(at).stop(); return }
    case 'Patent': l.i(s.title).t(paren([f.PatentNumber ? `${f.CountryRegion ? `${f.CountryRegion} ` : ''}Patent No. ${f.PatentNumber}` : ''])).stop(); return
    default: l.i(s.title).t(paren([contributorNote, edition(s), vol].filter(Boolean).length ? [[contributorNote, [edition(s), vol].filter(Boolean).join(', ')].filter(Boolean).join('; ')] : [])); if (f.Medium && s.type !== 'Book') l.t(` [${f.Medium}]`); l.stop(); if (publisher && publisher !== s.corporateAuthor) l.t(publisher).stop()
  }
}
export const apa: CitationStyle = {
  compare: 'year', undatedFirst: true,
  cite(items) {
    const l = new Line(); l.t('(')
    items.forEach((c, i) => {
      const prev = items[i - 1], grouped = !!prev && prev.authorKey === c.authorKey && !hasExtras(prev.item) && !c.item.prefix && !c.item.suppressAuthor && !prev.item.suppressAuthor && !c.item.suppressYear && !isPlaceholder(c.source) && !isPlaceholder(prev.source)
      if (i) l.t(grouped ? ', ' : '; ')
      if (isPlaceholder(c.source)) { decorate(l, c.item, [{ text: [c.source.tag, locator(c)].filter(Boolean).join(', ') }]); return }
      const b = new Line()
      if (!c.item.suppressAuthor && !grouped) b.add(authorText(c))
      if (!c.item.suppressYear) b.t(`${b.empty ? '' : ', '}${yearText(c.source, c.suffix)}`)
      const at = locator(c)
      if (at) b.t(`${b.empty ? '' : ', '}${at}`)
      if (b.runs[0]?.text.startsWith('“')) b.runs[0].text = b.runs[0].text.replace(/”, /, ',” ')
      decorate(l, c.item, b.empty ? authorText({ ...c, item: { ...c.item, suppressTitle: false } }) : b.runs)
    })
    return l.t(')').runs
  },
  entry(s, info) {
    const l = new Line(), names = authorList(s)
    if (s.type === 'Case') {
      l.i(s.title); const cite = [s.fields.Reporter, s.fields.AbbreviatedCaseNumber || s.fields.CaseNumber].filter(Boolean).join(' ')
      return l.t(`${cite ? `, ${cite}` : ''} (${[s.fields.Court, s.year || 'n.d.'].filter(Boolean).join(' ')})`).finish()
    }
    if (names) l.t(names).stop().t(`${dateElement(s, info.suffix)} `)
    else l.afterTitle = `${dateElement(s, info.suffix)} `
    if (s.title) details(l, s); else if (!names) l.t(s.tag).stop()
    const href = link(s), seen = accessed(s)
    if (href) { if (!s.year && seen.year && !doi(s)) l.t(`Retrieved ${usDate(seen)}, from `); l.url(href) }
    return l.finish(true)
  }
}
