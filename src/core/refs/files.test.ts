import { describe, expect, it } from 'vitest'
import { latexToText, sourcesFromBibtex, sourcesToBibtex } from './bibtex'
import { looksLikeRis, sourcesFromRis, sourcesToRis } from './ris'

const BIB = `% comment
@string{cup = "Cambridge University Press"}
@comment{ignored @book{x, title={y}}}
@article{knuth:1984, author = {Knuth, Donald E.}, title = "Literate {P}rogramming", journal = {The Computer Journal}, year = 1984, volume = 27, number = 2, pages = {97--111}, month = may, doi = {10.1093/comjnl/27.2.97}}
@book{gödel, author = {Kurt G{\\"o}del and Ludwig van Beethoven and {\\'E}mile Zola}, title = {On \\emph{Undecidable} Propositions}, publisher = cup, address = {Cambridge}, edition = "2nd", year = {1931},}
@book{who, author = {{World Health Organization}}, title = {Report}, date = {2020-03-05}, url = {https://who.int/a_b}, urldate = {2021-01-09}}
@broken{oops title = }
@phdthesis{th, author={Doe, Jane}, title={Bees \\& Honey}, school={MIT}, year=2001}
@inproceedings{conf, author={Lee, A. and others}, title={Fast}, booktitle={Proc. X}, year=2010, editor={Roe, R. and Poe, P.}}`
describe('BibTeX', () => {
  it('reads names, macros, accents, dates and skips broken entries', () => {
    const [a, b, w, t, c] = sourcesFromBibtex(BIB)
    expect(a).toMatchObject({ tag: 'knuth:1984', type: 'JournalArticle', authors: [{ first: 'Donald', middle: 'E.', last: 'Knuth' }], title: 'Literate Programming', year: '1984', fields: { JournalName: 'The Computer Journal', Volume: '27', Issue: '2', Pages: '97-111', Month: 'May', DOI: '10.1093/comjnl/27.2.97' } })
    expect(b.authors).toEqual([{ first: 'Kurt', last: 'Gödel' }, { first: 'Ludwig', last: 'van Beethoven' }, { first: 'Émile', last: 'Zola' }])
    expect(b).toMatchObject({ title: 'On Undecidable Propositions', fields: { Publisher: 'Cambridge University Press', Edition: '2' } })
    expect(w).toMatchObject({ corporateAuthor: 'World Health Organization', authors: [], year: '2020', fields: { Month: 'March', Day: '5', URL: 'https://who.int/a_b', YearAccessed: '2021', MonthAccessed: 'January', DayAccessed: '9' } })
    expect(t).toMatchObject({ type: 'Report', title: 'Bees & Honey', fields: { ThesisType: 'PhD thesis', Institution: 'MIT' } })
    expect(c).toMatchObject({ type: 'ConferenceProceedings', authors: [{ last: 'Lee', first: 'A.' }], fields: { Editor: 'Roe, R.; Poe, P.', ConferenceName: 'Proc. X' } })
  })
  it('round-trips and keeps tags unique', () => {
    const first = sourcesFromBibtex(BIB), again = sourcesFromBibtex(sourcesToBibtex(first))
    expect(again).toEqual(first)
    expect(sourcesFromBibtex(BIB, ['Knuth:1984'])[0].tag).toBe('knuth:1984-2')
  })
  it('decodes LaTeX', () => { expect(latexToText("Fran\\c{c}ois Erd\\H{o}s, \\v{S}koda --- na\\\"{\\i}ve \\ss{} 5\\%")).toBe('François Erdős, Škoda — naïve ß 5%') })
})
describe('RIS', () => {
  const ris = 'TY  - JOUR\r\nAU  - Smith, John A.\r\nAU  - Lee, Bo\r\nTI  - A study\r\n  of rivers\r\nT2  - Nature\r\nPY  - 2020/03/05/\r\nVL  - 5\r\nIS  - 2\r\nSP  - 10\r\nEP  - 20\r\nDO  - 10.1/x\r\nER  - \r\n\r\nTY  - ELEC\nAU  - World Health Organization\nTI  - Causes\nUR  - https://who.int\nY2  - 2021/01/09/\nPY  - 2018\nER  -'
  it('reads records', () => {
    expect(looksLikeRis(ris)).toBe(true)
    const [a, w] = sourcesFromRis(ris)
    expect(a).toMatchObject({ tag: 'Smi20', type: 'JournalArticle', authors: [{ first: 'John', middle: 'A.', last: 'Smith' }, { first: 'Bo', last: 'Lee' }], title: 'A study of rivers', year: '2020', fields: { JournalName: 'Nature', Month: 'March', Day: '5', Pages: '10-20', DOI: '10.1/x' } })
    expect(w).toMatchObject({ corporateAuthor: 'World Health Organization', type: 'InternetSite', fields: { URL: 'https://who.int', YearAccessed: '2021', MonthAccessed: 'January', DayAccessed: '9' } })
  })
  it('round-trips', () => { const s = sourcesFromRis(ris); expect(sourcesFromRis(sourcesToRis(s))).toEqual(s) })
})
