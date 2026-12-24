/** Harvard as set out in Cite Them Right (the variant UK universities teach). */
import type { BibSource } from '../../model/schema'
import { decorate, hasExtras, type Cited, type CitationStyle } from '../style'
import { Line, accessed, contributors, edition, hasNames, imprint, initialsLast, initials, isPartOfWork, isPlaceholder, isThesis, joinNames, lastInitials, link, pageLabel, people, published, shortTitle, sq, ukDate, type Run } from '../text'

const yearText = (s: BibSource, suffix: string): string => s.year ? s.year + suffix : `no date${suffix ? ` ${suffix}` : ''}`
function names(list: string[], show = 0): Run[] {
  if (list.length <= 3 || show >= list.length) return [{ text: joinNames(list, 'and', false) }]
  return [{ text: `${list.slice(0, Math.max(1, show)).join(', ')} ` }, { text: 'et al.', italic: true }]
}
function authorText(c: Cited): Run[] {
  const who = contributors(c.source)
  if (who.corporate) return [{ text: who.corporate }]
  if (!hasNames(who)) return c.item.suppressTitle ? [] : [{ text: shortTitle(c.source), italic: true }]
  return names(who.people.map((p, i) => i === 0 && c.sameSurname && initials(p) ? initialsLast(p, true) : p.last), c.showNames)
}
const locator = (c: Cited): string => [c.item.volume ? `vol. ${c.item.volume}` : '', c.item.pages ? pageLabel(c.item.pages) : ''].filter(Boolean).join(', ')

export const harvard: CitationStyle = {
  compare: 'year',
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
      decorate(l, c.item, b.empty ? authorText({ ...c, item: { ...c.item, suppressTitle: false } }) : b.runs)
    })
    return l.t(')').runs
  },
  entry(s, info) {
    const l = new Line(), f = s.fields, who = contributors(s), film = s.type === 'Film' || s.type === 'Performance' || s.type === 'Case'
    const year = `(${yearText(s, info.suffix)})`, part = isPartOfWork(s), date = published(s)
    if (hasNames(who) && !film) {
      if (who.corporate) l.t(who.corporate); else l.add(names(who.people.map(p => lastInitials(p, true))))
      if (who.role === 'editor') l.t(who.people.length > 1 ? ' (eds)' : ' (ed.)')
      l.t(` ${year} `)
      if (part) l.t(sq(s.title)); else l.i(s.title || s.tag)
    } else { if (part) l.t(sq(s.title)); else l.i(s.title || s.tag); l.t(` ${year}`) }
    const dated = [date.month ? date.day : '', date.month].filter(Boolean).join(' ')
    switch (s.type) {
      case 'JournalArticle': case 'ArticleInAPeriodical': {
        const name = f.JournalName || f.PeriodicalTitle
        if (name) l.t(', ').i(name)
        if (s.type === 'ArticleInAPeriodical' && dated) l.t(`, ${dated}`)
        if (f.Volume) l.t(`, ${f.Volume}${f.Issue ? `(${f.Issue})` : ''}`); else if (f.Issue) l.t(`, (${f.Issue})`)
        if (f.Pages) l.t(`, ${pageLabel(f.Pages)}`)
        break
      }
      case 'BookSection': case 'ConferenceProceedings': {
        const book = f.BookTitle || f.ConferenceName, ed = people(s, 'Editor')
        if (book || ed.length) { l.t(', in '); if (ed.length) l.add(names(ed.map(p => initialsLast(p, true)))).t(` ${ed.length > 1 ? '(eds)' : '(ed.)'} `); if (book) l.i(book) }
        if (edition(s, 'edn')) l.t(`. ${edition(s, 'edn')}`)
        if (imprint(s)) l.t(`. ${imprint(s)}`)
        if (f.Pages) l.t(`, ${pageLabel(f.Pages)}`)
        break
      }
      case 'Report':
        if (isThesis(s)) l.t(`. ${[f.ThesisType, f.Institution].filter(Boolean).join('. ')}`)
        else { if (f.ReportNumber) l.t(`. ${f.ReportNumber}`); const at = imprint(s, f.Publisher || (f.Institution !== s.corporateAuthor ? f.Institution : '') || ''); if (at) l.t(`. ${at}`) }
        break
      case 'InternetSite': case 'DocumentFromInternetSite': { const site = f.InternetSiteTitle; if (site && site !== who.corporate && site !== s.title) l.t(', ').i(site); if (dated) l.t(`, ${dated}`); break }
      case 'Film': l.t(who.people.length ? ` Directed by ${joinNames(who.people.map(p => initialsLast(p, true)), 'and', false)}` : '').t(` [${f.Medium || 'Film'}]`); { const at = imprint(s, f.Distributor || f.ProductionCompany || ''); if (at) l.t(`. ${at}`) } break
      case 'Performance': { const by = people(s, 'Writer'); if (by.length) l.t(` by ${joinNames(by.map(givenName), 'and', false)}`); const dir = people(s, 'Director'); if (dir.length) l.t(`. Directed by ${joinNames(dir.map(givenName), 'and', false)}`); const at = [f.Theater, f.City].filter(Boolean).join(', '); if (at) l.t(` [${at}${ukDate({ ...date, year: '' }) ? `. ${ukDate({ ...date, year: '' })}` : ''}]`); break }
      case 'Art': if (f.Medium) l.t(` [${f.Medium}]`); { const at = [f.Institution, f.City].filter(Boolean).join(', '); if (at) l.t(`. ${at}`) } break
      case 'SoundRecording': if (f.AlbumTitle) l.t(', ').i(f.AlbumTitle); l.t(` [${f.Medium || 'Recording'}]`); { const at = imprint(s); if (at) l.t(`. ${at}`) } break
      case 'Interview': { const by = people(s, 'Interviewer'); l.t(`. Interview${by.length ? ` by ${joinNames(by.map(p => initialsLast(p, true)), 'and', false)}` : ''}`); if (f.BroadcastTitle) l.t(' for ').i(f.BroadcastTitle); if (dated) l.t(`, ${dated}`); break }
      case 'Patent': if (f.PatentNumber) l.t(`. ${[f.CountryRegion, 'Patent no.', f.PatentNumber].filter(Boolean).join(' ')}`); break
      case 'Case': { const at = [f.Court, f.CaseNumber || f.AbbreviatedCaseNumber, f.Reporter].filter(Boolean).join('. '); if (at) l.t(` ${at}`); break }
      default: {
        const trans = people(s, 'Translator'), bits = [trans.length ? `Translated by ${joinNames(trans.map(p => initialsLast(p, true)), 'and', false)}` : '', who.role === 'author' && people(s, 'Editor').length ? `Edited by ${joinNames(people(s, 'Editor').map(p => initialsLast(p, true)), 'and', false)}` : '', edition(s, 'edn'), f.Volume ? `Vol. ${f.Volume}` : '', imprint(s)].filter(Boolean)
        if (bits.length) l.t(`${hasNames(who) ? '. ' : ' '}${bits.join('. ').replace(/\.\. /g, '. ')}`)
      }
    }
    const href = link(s), seen = accessed(s)
    if (href) { l.t('. Available at: ').url(href); if (seen.year && !f.DOI) l.t(` (Accessed: ${ukDate(seen)})`) }
    return l.finish(true)
  }
}
const givenName = (p: BibSource['authors'][number]): string => [p.first, p.middle, p.last].filter(Boolean).join(' ')
