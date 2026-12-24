import { describe, expect, it } from 'vitest'
import { buildIndex, buildIndexMark, parseIndexMark, type IndexMark, type MarkedEntry } from './indexEntries'
import { listCode, parseListCode } from './listCodes'
const m = (path: string, page: number, extra: Partial<IndexMark> = {}): MarkedEntry => ({ mark: { path: path.split(':'), ...extra }, at: { page, label: String(page) } })
const show = (l: ReturnType<typeof buildIndex>) => l.map(e => `${e.heading ? '# ' : '  '.repeat(e.level - 1)}${e.runs ? e.runs.map(r => r.bold ? `**${r.text}**` : r.italic ? `*${r.text}*` : r.text).join('') : e.text}${e.pages && !e.runs ? ` | ${e.pages}` : ''}`)
describe('index', () => {
  it('sorts, nests, merges pages and adds cross-references', () => {
    const marks = [m('dogs', 9), m('Cats', 3), m('cats', 3), m('Cats', 4), m('Cats', 5), m('Cats', 8), m('Cats:Siamese', 7), m('Cats:Manx', 6, { bold: true }), m('Felines', 1, { crossReference: 'See Cats' }), m('3D printing', 2), m('Dogs', 12, { italic: true })]
    expect(show(buildIndex(marks, { headings: true }))).toEqual(['# #', '3D printing, 2', '# C', 'Cats, 3–5, 8', '  Manx, **6**', '  Siamese, 7', '# D', 'dogs, 9, *12*', '# F', 'Felines. *See* Cats'])
    expect(show(buildIndex(marks, { runIn: true }))[1]).toBe('Cats, 3–5, 8: Manx, **6**; Siamese, 7')
    expect(show(buildIndex(marks, { rightAlign: true }))[1]).toBe('Cats | 3–5, 8')
  })
  it('keeps two neighbouring pages apart and swallows pages inside a bookmark range', () => {
    expect(buildIndex([m('A', 1), m('A', 2)])[0].text).toBe('A, 1, 2')
    expect(buildIndex([{ mark: { path: ['A'] }, at: { page: 2, label: '2', endPage: 6, endLabel: '6' } }, m('A', 4), m('A', 9)])[0].text).toBe('A, 2–6, 9')
  })
  it('round-trips XE codes with colons and quotes', () => {
    const mark: IndexMark = { path: ['Ratio 1:2', 'the "big" one'], crossReference: 'See Scale', bold: true, italic: true, bookmark: 'range1' }
    expect(parseIndexMark(buildIndexMark(mark))).toEqual(mark)
    expect(parseIndexMark(' XE "Main:Sub" \\t "See Other" ')).toEqual({ path: ['Main', 'Sub'], crossReference: 'See Other' })
    expect(parseIndexMark('XE word \\b')).toEqual({ path: ['word'], bold: true }); expect(parseIndexMark('REF x')).toBeNull(); expect(parseIndexMark('XE ""')).toBeNull()
  })
})
it('maps generated lists to Word field codes and back', () => {
  const base = { levels: 3, hyperlinks: true, showPageNumbers: true, leader: 'dot' }
  const codes = [
    [{ ...base, kind: 'toc' as const, options: null }, 'TOC \\o "1-3" \\h \\z \\u'],
    [{ ...base, kind: 'toc' as const, options: { from: 2, styleLevels: { MyStyle: 1 }, outline: false } }, 'TOC \\o "2-3" \\h \\z \\t "MyStyle,1"'],
    [{ ...base, levels: 1, kind: 'figures' as const, options: { label: 'Map Item' } }, 'TOC \\h \\z \\c "Map_Item"'],
    [{ ...base, levels: 9, hyperlinks: false, kind: 'index' as const, options: { columns: 2, rightAlign: true, headings: true } }, 'INDEX \\e "\t" \\h "A" \\c "2" \\z "1033"']
  ] as const
  for (const [attrs, code] of codes) { expect(listCode(attrs)).toBe(code); const { leader: _l, ...rest } = attrs; expect(parseListCode(code)).toEqual(rest) }
  expect(parseListCode('TOC \\o')).toMatchObject({ levels: 9 }); expect(parseListCode('TOC \\o "1-3" \\n "2-3" \\u')).toMatchObject({ showPageNumbers: false }); expect(parseListCode('SEQ x')).toBeNull()
})
