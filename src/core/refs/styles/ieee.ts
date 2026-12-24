/** IEEE Reference Guide: numbered citations in order of appearance. */
import { decorate, type CitationStyle } from '../style'
import { Line, accessed, contributors, doi, dq, edition, givenLast, imprint, initialsLast, isPlaceholder, isThesis, joinNames, link, pageLabel, people, published, usDate, monthIndex, type Run } from '../text'
import type { BibSource } from '../../model/schema'

const list = (p: BibSource['authors']): string => p.length > 6 ? `${initialsLast(p[0])} et al.` : joinNames(p.map(x => initialsLast(x)))
const monthYear = (s: BibSource): string => { const d = published(s, true); return monthIndex(s.fields.Month) >= 0 ? s.type === 'JournalArticle' ? [d.month, d.year].filter(Boolean).join(' ') : usDate(d) : d.year || 'n.d.' }

export const ieee: CitationStyle = {
  compare: 'number',
  cite(items) {
    const l = new Line()
    const bare = (i: number) => { const c = items[i]; return !!c && !isPlaceholder(c.source) && !c.item.pages && !c.item.volume && !c.item.prefix && !c.item.suffix }
    for (let i = 0; i < items.length;) {
      if (i) l.t(', ')
      let end = i
      while (bare(i) && bare(end + 1) && items[end + 1].number === items[end].number + 1) end++
      if (end - i >= 2) { l.t(`[${items[i].number}]–[${items[end].number}]`); i = end + 1; continue }
      const c = items[i], at = [c.item.volume ? `vol. ${c.item.volume}` : '', c.item.pages ? pageLabel(c.item.pages) : ''].filter(Boolean).join(', ')
      const body: Run[] = [{ text: `[${isPlaceholder(c.source) ? c.source.tag : c.number}${at ? `, ${at}` : ''}]` }]
      decorate(l, { ...c.item, suffix: c.item.suffix && ` ${c.item.suffix.replace(/^[\s,]+/, '')}` }, body)
      i++
    }
    return l.runs
  },
  entry(s, info) {
    const l = new Line(), f = s.fields, who = contributors(s), href = link(s), seen = accessed(s, true)
    l.t(`[${info.number}]\t`)
    const names = who.corporate ?? (who.people.length ? list(who.people) + (who.role === 'editor' ? who.people.length > 1 ? ', Eds.' : ', Ed.' : '') : '')
    const web = s.type === 'InternetSite' || s.type === 'DocumentFromInternetSite'
    if (names) l.t(web ? `${names}. ` : `${names}, `)
    const online = () => { if (href && !doi(s)) { if (seen.year) l.t(`Accessed: ${usDate(seen)}. `); l.t('[Online]. Available: ').url(href) } }
    if (web) {
      l.t(`${dq(s.title, '.')} `)
      if (f.InternetSiteTitle && f.InternetSiteTitle !== s.title && f.InternetSiteTitle !== who.corporate) l.t(f.InternetSiteTitle).stop()
      if (monthIndex(f.Month) >= 0 || s.year) l.t(monthYear(s)).stop()
      online()
      return l.finish(true)
    }
    const tail = (parts: string[]) => { const p = parts.filter(Boolean).join(', '); if (p) l.t(p) }
    const pages = f.Pages ? pageLabel(f.Pages) : '', vol = f.Volume ? `vol. ${f.Volume}` : ''
    switch (s.type) {
      case 'JournalArticle': case 'ArticleInAPeriodical': {
        l.t(`${dq(s.title, ',')} `); const name = f.JournalName || f.PeriodicalTitle; if (name) l.i(name).t(', ')
        tail([vol, f.Issue ? `no. ${f.Issue}` : '', pages, monthYear(s)]); break
      }
      case 'BookSection': case 'ConferenceProceedings': {
        const ed = people(s, 'Editor'), book = f.BookTitle || f.ConferenceName
        l.t(`${dq(s.title, ',')} `); if (book) l.t('in ').i(book)
        for (const part of [vol, edition(s), ed.length ? `${list(ed)}, ${ed.length > 1 ? 'Eds.' : 'Ed.'}` : '']) if (part) l.t(`, ${part}`)
        if (s.type === 'ConferenceProceedings' && !f.Publisher) { l.t(', '); tail([f.City, monthYear(s), pages]) } else { l.stop(); tail([imprint(s), monthYear(s), pages]) }
        break
      }
      case 'Report': l.t(`${dq(s.title, ',')} `); tail(isThesis(s) ? [f.ThesisType, f.Department, f.Institution, f.City, f.StateProvince, monthYear(s)] : [f.Institution !== who.corporate ? f.Institution : '', f.Publisher, f.City, f.StateProvince, f.ThesisType, f.ReportNumber, monthYear(s)]); break
      case 'Patent': l.t(`${dq(s.title, ',')} `); tail([[f.CountryRegion, 'Patent', f.PatentNumber].filter(Boolean).join(' '), monthYear(s)]); break
      case 'Film': case 'Art': case 'Performance': case 'SoundRecording': case 'Interview': case 'Case':
        l.i(s.title); { const rest = [f.AlbumTitle, f.BroadcastTitle, f.Medium, f.Institution, f.Theater, f.Court, f.CaseNumber, f.City, f.ProductionCompany || f.Distributor, people(s, 'Interviewer').length ? `interview by ${joinNames(people(s, 'Interviewer').map(p => givenLast(p)))}` : '', monthYear(s)].filter(Boolean); if (rest.length) l.t(', '); tail(rest as string[]) } break
      default: {
        l.i(s.title); const mid = [vol, edition(s)].filter(Boolean); for (const m of mid) l.t(`, ${m}`)
        l.stop(); tail([imprint(s), monthYear(s), pages])
      }
    }
    if (doi(s)) l.t(', doi: ').url(doi(s), href)
    else if (href) { l.stop(); online() }
    return l.finish(!doi(s))
  }
}
