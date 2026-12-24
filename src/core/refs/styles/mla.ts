/** MLA Handbook, 9th edition. */
import type { BibSource } from '../../model/schema'
import { decorate, type Cited, type CitationStyle } from '../style'
import { Line, accessed, contributors, dq, edition, givenLast, hasNames, initialsLast, initials, isMultiPage, isPageList, isPartOfWork, isPlaceholder, isThesis, joinNames, lastGiven, link, doi, mlaRange, people, published, shortTitle, ukDate, type Run } from '../text'

/** Films and performances are listed by title; the director is a contributor. */
const byTitle = (s: BibSource) => s.type === 'Film' || s.type === 'Performance' || s.type === 'Case'
const titleRuns = (s: BibSource): Run[] => isPartOfWork(s) || isWebPage(s) ? [{ text: dq(shortTitle(s)) }] : [{ text: shortTitle(s), italic: true }]
const isWebPage = (s: BibSource) => (s.type === 'InternetSite' || s.type === 'DocumentFromInternetSite') && !!s.fields.InternetSiteTitle && s.fields.InternetSiteTitle !== s.title

function authorText(c: Cited): string {
  const who = contributors(c.source)
  if (byTitle(c.source) || !hasNames(who)) return ''
  if (who.corporate) return who.corporate
  const p = who.people, first = c.sameSurname && initials(p[0]) ? initialsLast(p[0]) : p[0].last
  return p.length === 1 ? first : p.length === 2 ? `${first} and ${p[1].last}` : `${first} et al.`
}
const cap = (s: string) => s && s[0].toUpperCase() + s.slice(1)

export const mla: CitationStyle = {
  compare: 'title',
  cite(items) {
    const l = new Line(); l.t('(')
    items.forEach((c, i) => {
      if (i) l.t('; ')
      const at = c.item.pages ? isPageList(c.item.pages) ? mlaRange(c.item.pages) : c.item.pages.trim() : '', numeric = !!at && isPageList(c.item.pages!)
      const locator = c.item.volume ? at ? `${c.item.volume}: ${at}` : `vol. ${c.item.volume}` : at
      if (isPlaceholder(c.source)) { decorate(l, c.item, [{ text: [c.source.tag, locator].filter(Boolean).join(' ') }]); return }
      const b = new Line(), name = authorText(c), needTitle = !name || c.sharesAuthor
      if (name && !c.item.suppressAuthor) b.t(name)
      if (needTitle && !c.item.suppressTitle || b.empty && !locator) { if (!b.empty) b.t(', '); b.add(titleRuns(c.source)) }
      if (locator) b.t(`${b.empty ? '' : numeric || c.item.volume && at ? ' ' : ', '}${locator}`)
      decorate(l, c.item, b.runs)
    })
    return l.t(')').runs
  },
  entry(s, info) {
    const l = new Line(), f = s.fields, who = contributors(s)
    if (!byTitle(s) && hasNames(who)) {
      if (info.sameAuthor) l.t('---')
      else if (who.corporate) l.t(who.corporate)
      else l.t(who.people.length === 1 ? lastGiven(who.people[0]) : who.people.length === 2 ? `${lastGiven(who.people[0])}, and ${givenLast(who.people[1])}` : `${lastGiven(who.people[0])}, et al`)
      if (who.role === 'editor') l.t(who.people.length > 1 ? ', editors' : ', editor')
      l.stop()
    }
    const part = isPartOfWork(s) || isWebPage(s)
    if (part) l.t(`${dq(s.title, '.')} `); else l.i(s.title || s.tag).stop()
    const elements: Run[][] = []
    const el = (text: string | undefined, italic = false) => { if (text) elements.push([italic ? { text, italic } : { text }]) }
    const names = (field: string) => { const p = people(s, field); return p.length > 2 ? `${givenLast(p[0])} et al.` : joinNames(p.map(givenLast)) }
    const by = (verb: string, field: string) => { const n = names(field); if (n) el(`${verb} ${n}`) }
    const container = f.BookTitle || f.ConferenceName || f.JournalName || f.PeriodicalTitle || (isWebPage(s) ? f.InternetSiteTitle : '') || f.AlbumTitle || f.BroadcastTitle
    if (s.type === 'Interview' && names('Interviewer')) l.t(`Interview by ${names('Interviewer')}`).stop()
    el(container, true)
    if (byTitle(s) && s.type !== 'Case' && who.people.length) el(s.type === 'Film' ? `directed by ${joinNames(who.people.map(givenLast))}` : `performance by ${joinNames(who.people.map(givenLast))}`)
    by('by', 'Writer'); if (s.type !== 'Film') by('directed by', 'Director')
    by('translated by', 'Translator')
    if (who.role !== 'editor') by('edited by', 'Editor')
    el(edition(s)); if (f.Version) el(`version ${f.Version}`)
    if (f.Volume) el(`vol. ${f.Volume}`); if (f.Issue) el(`no. ${f.Issue}`)
    const date = ukDate(published(s, true)), pages = f.Pages ? `${isPageList(f.Pages) ? isMultiPage(f.Pages) ? 'pp. ' : 'p. ' : ''}${mlaRange(f.Pages)}` : ''
    if (isThesis(s)) { el(date); if (elements.length) { flush(); l.stop() } el([f.Institution, f.ThesisType].filter(Boolean).join(', ')) } else {
      if (s.type === 'Report') { if (f.Institution !== who.corporate) el(f.Institution); el(f.ReportNumber) }
      if (s.type === 'Patent') el([f.CountryRegion, 'patent', f.PatentNumber].filter(Boolean).join(' '))
      if (s.type === 'Case') { el(f.Court); el(f.CaseNumber || f.AbbreviatedCaseNumber) }
      const publisher = f.Publisher || f.ProductionCompany || f.Distributor || f.Broadcaster
      if (publisher !== who.corporate && publisher !== container && !['JournalArticle', 'ArticleInAPeriodical'].includes(s.type)) el(publisher)
      el(date); el(pages)
      if (s.type === 'Art') el([f.Institution, f.City].filter(Boolean).join(', '))
      if (s.type === 'Performance') el([f.Theater, f.City].filter(Boolean).join(', '))
    }
    const href = link(s), seen = ukDate(accessed(s, true))
    if (href) elements.push([doi(s) ? { text: href, link: href } : { text: href.replace(/^https?:\/\//i, ''), link: /^https?:/i.test(href) ? href : `https://${href}` }])
    flush()
    if (href && !doi(s) && seen) { l.stop(); l.t(`Accessed ${seen}`) }
    return l.finish()
    function flush(): void {
      elements.splice(0).forEach((runs, i) => {
        if (i) l.t(', ')
        else if (!part && !runs[0].italic && !runs[0].link) runs = [{ ...runs[0], text: cap(runs[0].text) }]
        for (const r of runs) if (r.link) l.url(r.text, r.link); else l.add([r])
      })
    }
  }
}
