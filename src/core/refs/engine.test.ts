import { describe, expect, it } from 'vitest'
import type { BibSource } from '../model/schema'
import { createBibliography, resultToRuns, runsToResult } from './engine'
import { parseCitation, buildCitation } from './citation'
import { parsePeople } from './sources'
import type { Run } from './text'

const src = (tag: string, type: string, who: string, title: string, year: string | undefined, fields: Record<string, string> = {}, corporateAuthor?: string): BibSource => ({ tag, type, authors: who ? parsePeople(who) : [], title, ...(year ? { year } : {}), ...(corporateAuthor ? { corporateAuthor } : {}), fields })
/** *italic* notation. */
const md = (runs: Run[] | null) => runs?.map(r => r.italic ? `*${r.text}*` : r.text).join('') ?? null
const list = (style: string, sources: BibSource[], cited: string[] = []) => createBibliography(style, sources, cited).entries().map(e => md(e.runs))
const cite = (style: string, sources: BibSource[], ...codes: string[]) => {
  const parsed = codes.map(c => parseCitation(`CITATION ${c}`)!), bib = createBibliography(style, sources, parsed.flatMap(p => p.items.map(i => i.tag)))
  return parsed.map(p => md(bib.cite(p)))
}

const book = src('Jac19', 'Book', 'Jackson, Lynn M.', 'The psychology of prejudice: From attitudes to social action', '2019', { Edition: '2', City: 'Washington', Publisher: 'American Psychological Association', DOI: '10.1037/0000168-000' })
const journal = src('Gra19', 'JournalArticle', 'Grady, Jennifer S.; Her, Melody; Moreno, Gabriela; Perez, Cassandra; Yelinek, Jacqueline', 'Emotions in storybooks', '2019', { JournalName: 'Psychology of Popular Media Culture', Volume: '8', Issue: '3', Pages: '207-217', DOI: 'https://doi.org/10.1037/ppm0000185' })
const chapter = src('Aro19', 'BookSection', 'Aron, Lewis; Botella, Mario; Lubart, Todd', 'Culinary arts', '2019', { Editor: 'Runco, Mark A.', BookTitle: 'The Palgrave handbook of creativity', Pages: '271-304', Publisher: 'Palgrave', City: 'London' })
const smith = src('Smi20', 'Book', 'Smith, John', 'First Book', '2020', { City: 'New York', Publisher: 'Norton' })
const jones = src('Jon19', 'Book', 'Jones, Ann; Lee, Bo', 'Second Book', '2019', { City: 'Boston', Publisher: 'Beacon' })

describe('APA 7', () => {
  it('formats reference list entries like the Publication Manual', () => {
    expect(list('apa', [book, journal, chapter])).toEqual([
      'Aron, L., Botella, M., & Lubart, T. (2019). Culinary arts. In M. A. Runco (Ed.), *The Palgrave handbook of creativity* (pp. 271–304). Palgrave.',
      'Grady, J. S., Her, M., Moreno, G., Perez, C., & Yelinek, J. (2019). Emotions in storybooks. *Psychology of Popular Media Culture*, *8*(3), 207–217. https://doi.org/10.1037/ppm0000185',
      'Jackson, L. M. (2019). *The psychology of prejudice: From attitudes to social action* (2nd ed.). American Psychological Association. https://doi.org/10.1037/0000168-000'
    ])
  })
  it('handles web pages, theses, films, reports and works without author or date', () => {
    const web = src('Fag19', 'InternetSite', 'Fagan, Jillian', 'Nursing clinical brain', undefined, { InternetSiteTitle: 'OER Commons', YearAccessed: '2019', MonthAccessed: 'September', DayAccessed: '17', URL: 'https://www.oercommons.org/nursing' })
    const dated = src('WHO18', 'InternetSite', '', 'The top 10 causes of death', '2018', { Month: 'May', Day: '24', InternetSiteTitle: 'World Health Organization', URL: 'https://www.who.int/top-10' }, 'World Health Organization')
    const thesis = src('Har14', 'Report', 'Harris, Lisa', 'Instructional leadership perceptions', '2014', { ThesisType: 'Doctoral dissertation', Institution: 'University of Virginia' })
    const none = src('Mer', 'Book', '', 'Merriam-Webster’s collegiate dictionary', '2003', { Edition: '11', Publisher: 'Merriam-Webster' })
    expect(list('apa', [web, dated, thesis, none])).toEqual([
      'Fagan, J. (n.d.). *Nursing clinical brain*. OER Commons. Retrieved September 17, 2019, from https://www.oercommons.org/nursing',
      'Harris, L. (2014). *Instructional leadership perceptions* [Doctoral dissertation, University of Virginia].',
      '*Merriam-Webster’s collegiate dictionary* (11th ed.). (2003). Merriam-Webster.',
      'World Health Organization. (2018, May 24). *The top 10 causes of death*. https://www.who.int/top-10'
    ])
    expect(cite('apa', [web, dated, none], 'Fag19', 'WHO18', 'Mer \\p 12')).toEqual(['(Fagan, n.d.)', '(World Health Organization, 2018)', '(*Merriam-Webster’s collegiate dictionary*, 2003, p. 12)'])
  })
  it('uses & for two authors, et al. from three, pages, prefixes and suppressed parts', () => {
    expect(cite('apa', [smith, jones, journal], 'Smi20', 'Jon19 \\p "10-12"', 'Gra19', 'Smi20 \\p 12 \\f "see " \\s "emphasis added"', 'Smi20 \\n', 'Smi20 \\y', 'Smi20 \\n \\y \\p 4', 'Smi20 \\m Jon19'))
      .toEqual(['(Smith, 2020)', '(Jones & Lee, 2019, pp. 10–12)', '(Grady et al., 2019)', '(see Smith, 2020, p. 12, emphasis added)', '(2020)', '(Smith)', '(p. 4)', '(Jones & Lee, 2019; Smith, 2020)'])
  })
  it('adds a/b, initials and extra names to tell works apart', () => {
    const a = src('A', 'Book', 'Smith, John', 'Zebra', '2020'), b = src('B', 'Book', 'Smith, John', 'The Apple', '2020')
    expect(cite('apa', [a, b], 'A', 'B', 'A \\m B')).toEqual(['(Smith, 2020b)', '(Smith, 2020a)', '(Smith, 2020a, 2020b)'])
    expect(list('apa', [a, b])[0]).toBe('Smith, J. (2020a). *The Apple*.')
    const other = src('C', 'Book', 'Smith, Mary', 'Other', '2018')
    expect(cite('apa', [a, other], 'A', 'C')).toEqual(['(J. Smith, 2020)', '(M. Smith, 2018)'])
    const k1 = src('K1', 'Book', 'Kapoor, A; Bloom, B; Montez, C; Warner, D; Hill, E', 'One', '2017'), k2 = src('K2', 'Book', 'Kapoor, A; Bloom, B; Zucker, C; Hill, E; Day, F', 'Two', '2017')
    expect(cite('apa', [k1, k2], 'K1', 'K2')).toEqual(['(Kapoor, Bloom, Montez, et al., 2017)', '(Kapoor, Bloom, Zucker, et al., 2017)'])
    const n1 = src('N1', 'Book', 'Doe, Jo', 'B', undefined), n2 = src('N2', 'Book', 'Doe, Jo', 'A', undefined)
    expect(cite('apa', [n1, n2], 'N1')).toEqual(['(Doe, n.d.-b)'])
  })
  it('shortens lists of more than twenty authors', () => {
    const many = src('M', 'Book', Array.from({ length: 22 }, (_, i) => `N${String.fromCharCode(65 + i)}, X`).join('; '), 'Big', '2020')
    const entry = list('apa', [many])[0]!
    expect(entry).toContain('NS, X., . . . NV, X. (2020)'); expect(entry).not.toContain('&')
  })
})
describe('MLA 9', () => {
  it('formats works cited', () => {
    const article = src('Bal94', 'JournalArticle', 'Baron, Naomi S.', 'Redefining Reading: The Impact of Digital Communication Media', '2013', { JournalName: 'PMLA', Volume: '128', Issue: '1', Month: 'January', Pages: '193-200' })
    const web = src('Lun', 'InternetSite', 'Lundman, Susan', 'How to Make Vegetarian Chili', undefined, { InternetSiteTitle: 'eHow', URL: 'https://www.ehow.com/how_10727.html', YearAccessed: '2020', MonthAccessed: 'July', DayAccessed: '6' })
    const film = src('Whe', 'Film', 'Wilder, Billy', 'Some Like It Hot', '1959', { ProductionCompany: 'United Artists' })
    expect(list('mla', [article, web, film, jones, chapter])).toEqual([
      'Aron, Lewis, et al. “Culinary arts.” *The Palgrave handbook of creativity*, edited by Mark A. Runco, Palgrave, 2019, pp. 271–304.',
      'Baron, Naomi S. “Redefining Reading: The Impact of Digital Communication Media.” *PMLA*, vol. 128, no. 1, Jan. 2013, pp. 193–200.',
      'Jones, Ann, and Bo Lee. *Second Book*. Beacon, 2019.',
      'Lundman, Susan. “How to Make Vegetarian Chili.” *eHow*, www.ehow.com/how_10727.html. Accessed 6 July 2020.',
      '*Some Like It Hot*. Directed by Billy Wilder, United Artists, 1959.'
    ])
  })
  it('cites by page and adds a short title for repeated authors', () => {
    const second = src('Smi21', 'JournalArticle', 'Smith, John', 'On Rivers: A Study', '2021', { JournalName: 'J', Pages: '103-104' })
    expect(cite('mla', [smith, jones, journal], 'Smi20 \\p 12', 'Jon19 \\p "103-104"', 'Gra19', 'Smi20 \\n \\p 12', 'Smi20 \\p "ch. 3"')).toEqual(['(Smith 12)', '(Jones and Lee 103–04)', '(Grady et al.)', '(12)', '(Smith, ch. 3)'])
    expect(cite('mla', [smith, second], 'Smi20 \\p 3', 'Smi21 \\p 104')).toEqual(['(Smith, *First Book* 3)', '(Smith, “On Rivers” 104)'])
    expect(list('mla', [smith, second])).toEqual(['Smith, John. *First Book*. Norton, 2020.', '---. “On Rivers: A Study.” *J*, 2021, pp. 103–04.'])
  })
})
describe('Chicago 17', () => {
  const pollan = src('Pol06', 'Book', 'Pollan, Michael', 'The Omnivore’s Dilemma: A Natural History of Four Meals', '2006', { City: 'New York', Publisher: 'Penguin' })
  const keng = src('Ken17', 'JournalArticle', 'Keng, Shao-Hsun; Lin, Chun-Hung; Orazem, Peter F.', 'Expanding College Access in Taiwan, 1978–2014: Effects on Graduate Quality and Income Inequality', '2017', { JournalName: 'Journal of Human Capital', Volume: '11', Issue: '1', Month: 'Spring', Pages: '1–34', DOI: '10.1086/690235' })
  const thoreau = src('Tho16', 'BookSection', 'Thoreau, Henry David', 'Walking', '2016', { BookTitle: 'The Making of the American Essay', Editor: 'D’Agata, John', Pages: '167-195', City: 'Minneapolis', Publisher: 'Graywolf Press' })
  it('author-date, as in the Manual’s quick guide', () => {
    expect(list('chicago', [pollan, keng, thoreau])).toEqual([
      'Keng, Shao-Hsun, Chun-Hung Lin, and Peter F. Orazem. 2017. “Expanding College Access in Taiwan, 1978–2014: Effects on Graduate Quality and Income Inequality.” *Journal of Human Capital* 11 (1): 1–34. https://doi.org/10.1086/690235',
      'Pollan, Michael. 2006. *The Omnivore’s Dilemma: A Natural History of Four Meals*. New York: Penguin.',
      'Thoreau, Henry David. 2016. “Walking.” In *The Making of the American Essay*, edited by John D’Agata, 167–195. Minneapolis: Graywolf Press.'
    ])
    expect(cite('chicago', [pollan, keng, thoreau, journal], 'Pol06 \\p "99-100"', 'Ken17 \\p 9', 'Gra19', 'Tho16 \\m Pol06')).toEqual(['(Pollan 2006, 99–100)', '(Keng, Lin, and Orazem 2017, 9)', '(Grady et al. 2019)', '(Thoreau 2016; Pollan 2006)'])
  })
  it('notes and bibliography: full first note, short later notes', () => {
    expect(cite('chicago-notes', [pollan, keng, thoreau], 'Pol06 \\p "99-100"', 'Pol06 \\p 3', 'Tho16 \\p "177-178"', 'Tho16 \\p 182', 'Ken17 \\p "9-10"', 'Ken17')).toEqual([
      'Michael Pollan, *The Omnivore’s Dilemma: A Natural History of Four Meals* (New York: Penguin, 2006), 99–100',
      'Pollan, *Omnivore’s Dilemma*, 3',
      'Henry David Thoreau, “Walking,” in *The Making of the American Essay*, ed. John D’Agata (Minneapolis: Graywolf Press, 2016), 177–178',
      'Thoreau, “Walking,” 182',
      'Shao-Hsun Keng, Chun-Hung Lin, and Peter F. Orazem, “Expanding College Access in Taiwan, 1978–2014: Effects on Graduate Quality and Income Inequality,” *Journal of Human Capital* 11, no. 1 (Spring 2017): 9–10, https://doi.org/10.1086/690235',
      'Keng, Lin, and Orazem, “Expanding College Access in Taiwan, 1978–2014”'
    ])
    expect(list('chicago-notes', [pollan, keng, thoreau])).toEqual([
      'Keng, Shao-Hsun, Chun-Hung Lin, and Peter F. Orazem. “Expanding College Access in Taiwan, 1978–2014: Effects on Graduate Quality and Income Inequality.” *Journal of Human Capital* 11, no. 1 (Spring 2017): 1–34. https://doi.org/10.1086/690235',
      'Pollan, Michael. *The Omnivore’s Dilemma: A Natural History of Four Meals*. New York: Penguin, 2006.',
      'Thoreau, Henry David. “Walking.” In *The Making of the American Essay*, edited by John D’Agata, 167–195. Minneapolis: Graywolf Press, 2016.'
    ])
  })
  it('puts the title before the year without an author', () => {
    const t = src('T', 'InternetSite', '', 'Privacy Policy', '2017', { InternetSiteTitle: 'Privacy & Terms', Month: 'April', Day: '17', URL: 'https://example.org/p' })
    expect(list('chicago', [t])).toEqual(['“Privacy Policy.” 2017. Privacy & Terms. April 17, 2017. https://example.org/p'])
  })
})
describe('Harvard', () => {
  it('follows Cite Them Right', () => {
    const web = src('Bur', 'InternetSite', 'Burton, P. A.', 'Castles of Spain', '2012', { URL: 'http://www.castlesofspain.co.uk/', YearAccessed: '2015', MonthAccessed: 'October', DayAccessed: '14' })
    expect(list('harvard', [book, journal, chapter, web, jones])).toEqual([
      'Aron, L., Botella, M. and Lubart, T. (2019) ‘Culinary arts’, in M.A. Runco (ed.) *The Palgrave handbook of creativity*. London: Palgrave, pp. 271–304.',
      'Burton, P.A. (2012) *Castles of Spain*. Available at: http://www.castlesofspain.co.uk/ (Accessed: 14 October 2015).',
      'Grady, J.S. *et al.* (2019) ‘Emotions in storybooks’, *Psychology of Popular Media Culture*, 8(3), pp. 207–217. Available at: https://doi.org/10.1037/ppm0000185',
      'Jackson, L.M. (2019) *The psychology of prejudice: From attitudes to social action*. 2nd edn. Washington: American Psychological Association. Available at: https://doi.org/10.1037/0000168-000',
      'Jones, A. and Lee, B. (2019) *Second Book*. Boston: Beacon.'
    ])
    expect(cite('harvard', [journal, chapter, jones, smith], 'Gra19 \\p 210', 'Aro19', 'Jon19', 'Smi20 \\m Jon19')).toEqual(['(Grady *et al.*, 2019, p. 210)', '(Aron, Botella and Lubart, 2019)', '(Jones and Lee, 2019)', '(Jones and Lee, 2019; Smith, 2020)'])
  })
})
describe('IEEE', () => {
  it('numbers by first citation and merges ranges', () => {
    const all = [book, journal, chapter, smith, jones]
    expect(cite('ieee', all, 'Smi20 \\p 12', 'Jon19', 'Gra19', 'Gra19 \\m Smi20 \\m Jon19', 'Jon19 \\m Gra19', 'Smi20')).toEqual(['[1, p. 12]', '[2]', '[3]', '[1]–[3]', '[2], [3]', '[1]'])
    expect(list('ieee', all, ['Smi20', 'Jon19', 'Gra19'])).toEqual([
      '[1]\tJ. Smith, *First Book*. New York: Norton, 2020.',
      '[2]\tA. Jones and B. Lee, *Second Book*. Boston: Beacon, 2019.',
      '[3]\tJ. S. Grady, M. Her, G. Moreno, C. Perez, and J. Yelinek, “Emotions in storybooks,” *Psychology of Popular Media Culture*, vol. 8, no. 3, pp. 207–217, 2019, doi: 10.1037/ppm0000185.',
      '[4]\tL. Aron, M. Botella, and T. Lubart, “Culinary arts,” in *The Palgrave handbook of creativity*, M. A. Runco, Ed. London: Palgrave, 2019, pp. 271–304.',
      '[5]\tL. M. Jackson, *The psychology of prejudice: From attitudes to social action*, 2nd ed. Washington: American Psychological Association, 2019, doi: 10.1037/0000168-000.'
    ])
  })
  it('formats web pages', () => {
    const web = src('W', 'InternetSite', 'Doe, Jane', 'Home page', '2021', { InternetSiteTitle: 'Example', URL: 'https://example.org', YearAccessed: '2022', MonthAccessed: 'March', DayAccessed: '5' })
    expect(list('ieee', [web])).toEqual(['[1]\tJ. Doe. “Home page.” Example. 2021. Accessed: Mar. 5, 2022. [Online]. Available: https://example.org'])
  })
})
it('placeholders show their tag and stay out of the list', () => {
  const p = src('Later', 'Misc', '', '', undefined)
  expect(cite('apa', [p, smith], 'Later \\p 3', 'Smi20')).toEqual(['(Later, p. 3)', '(Smith, 2020)'])
  expect(list('apa', [p, smith])).toHaveLength(1)
  expect(cite('apa', [smith], 'Gone')).toEqual([null])
})
it('round-trips citation codes and italic ranges', () => {
  const code = 'CITATION Smi20 \\p "12-13" \\f "see " \\s "a \\"b\\"" \\m Jon19 \\n \\y \\t \\l 1033'
  expect(buildCitation(parseCitation(code)!)).toBe(code)
  expect(parseCitation('CITATION Smi20 \\p 12 \\l 1033 ')).toEqual({ items: [{ tag: 'Smi20', pages: '12' }], lcid: '1033' })
  const runs = [{ text: '(' }, { text: 'Title', italic: true }, { text: ', 2020)' }], { result, format } = runsToResult(runs)
  expect(result).toBe('(Title, 2020)'); expect(resultToRuns(result, format)).toEqual(runs)
})
