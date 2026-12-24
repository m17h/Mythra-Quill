import { describe, expect, it } from 'vitest'
import { TextSelection } from 'prosemirror-state'
import { createEditorState } from '../model/state'
import { documentFromText } from '../model/document'
import { schema } from '../model/schema'
import { findMatches, matchDoc, replaceMatches, type FindSpec, type ReplaceSpec } from './findAdvanced'
import { compilePattern, matchText } from './findPattern'
import { run, setup } from './testHelpers'
import { setHeaderFooter } from './headerFooter'
import { insertNote } from './notes'
import { setFormat } from './format'
import { applyStyle } from './format'

const find = (text: string, query: string, spec: Partial<FindSpec> = {}): string[] => {
  const doc = setup(text).doc
  return findMatches(doc, { query, ...spec }).map(m => doc.textBetween(m.from, m.to, '¶'))
}
const replace = (text: string, query: string, spec: Partial<FindSpec>, r: ReplaceSpec | string): string => {
  const s = setup(text), full = { query, ...spec }
  const next = run(s, replaceMatches(findMatches(s.doc, full), full, typeof r === 'string' ? { text: r } : r))
  return next.doc.textBetween(0, next.doc.content.size, '¶', n => n.type.name === 'tab' ? '\t' : '|').replace(/^¶+/, '')
}
// Expected results of the first block were read from Microsoft Word 16 (Find with "Use wildcards" on the same text).
const WORD = 'looot lot lt the the cat cats Cat concat (555) 123-4567 ab12cd <tag> last, first\nsecond para end\nthird'
describe('Word wildcards', () => {
  const w = (q: string): string[] => find(WORD, q, { syntax: 'wildcards' })
  it.each<[string, string[]]>([
    ['lo@t', ['looot', 'lot']], ['lo{2,}t', ['looot']], ['lo{1,2}t', ['lot']], ['lo{2}t', []], ['<cat>', ['cat']], ['<cat', ['cat', 'cat']], ['cat>', ['cat', 'cat']],
    ['(<*>) \\1', ['the the', 'cat cat']], ['[0-9]{3}', ['555', '123', '456']], ['\\<*\\>', ['<tag>']], ['[A-Z]*>', ['Cat']], ['p?ra', ['para']], ['([a-z]@), ([a-z]@)', ['last, f']],
    ['end^13t', ['end¶t']], ['o{1,}', ['ooo', 'o', 'o', 'o']], ['[0-9]@>', ['555', '123', '4567', '12'].slice(0, 3)], ['(ab)[0-9]{1,}', ['ab12']], ['<[a-z]@>', ['looot', 'lot', 'lt', 'the', 'the', 'cat', 'cats', 'concat', 'tag', 'last', 'first', 'second', 'para', 'end', 'third']]
  ])('%s', (q, expected) => { expect(w(q)).toEqual(expected) })
  it('replaces with groups and paragraph marks', () => {
    expect(replace('last, first', '(<*>), (<*>)', { syntax: 'wildcards' }, '\\2 \\1')).toBe('first last')
    expect(replace('last, first', '([a-z]@), ([a-z]@)', { syntax: 'wildcards' }, '\\2 \\1^p')).toBe('f last¶irst')
  })
  it('explains patterns it cannot read', () => {
    for (const q of ['a[b', '(ab', 'ab)', '@a', '{2}', 'a{3,1}', '\\1', '^#']) expect(() => w(q), q).toThrow()
  })
})
describe('special characters', () => {
  it.each<[string, string[]]>([['^#^#', ['55', '12', '45', '67', '12']], ['^?at', ['cat', 'cat', 'Cat', 'cat']], ['^pt', ['¶t']], ['at^w', ['at ', 'at ', 'at ']], ['^$^$^$^$^$^$', ['concat', 'second']], ['^40^#^#^#^41', ['(555)']]])('%s', (q, expected) => { expect(find(WORD, q)).toEqual(expected) })
  it('finds tabs, breaks and objects', () => {
    const p = schema.nodes.paragraph.create(null, [schema.text('a'), schema.nodes.tab.create(), schema.text('b'), schema.nodes.hard_break.create({ type: 'line' }), schema.nodes.image.create({ src: '' }), schema.text('x^2')])
    const base = documentFromText('x'), doc = base.type.create(base.attrs, base.firstChild!.type.create(base.firstChild!.attrs, [p]))
    const at = (q: string): number[] => findMatches(doc, { query: q }).map(m => m.from - 2)
    expect(at('a^tb')).toEqual([0]); expect(at('^l')).toEqual([3]); expect(at('^g')).toEqual([4]); expect(at('x^2')).toEqual([5]); expect(at('^^')).toEqual([6])
  })
  it('replaces with special characters', () => {
    expect(replace('a, b, c', ', ', {}, '^p')).toBe('a¶b¶c')
    expect(replace('one\ntwo\nthree', '^p', {}, ' ')).toBe('one two three')
    expect(replace('a b', ' ', {}, '^t')).toBe('a\tb')
    expect(replace('cat', 'cat', {}, '[^&^&]')).toBe('[catcat]')
  })
  it('follows capitals like Word unless case matters', () => {
    expect(replace('cat Cat CAT cAt', 'cat', {}, 'dog')).toBe('dog Dog DOG dog')
    expect(replace('cat Cat', 'Cat', { caseSensitive: true }, 'dog')).toBe('cat dog')
  })
})
describe('match options', () => {
  it('matches whole words, prefixes and suffixes', () => {
    const t = 'cat cats concat'
    const n = (o: Partial<FindSpec>): number => find(t, 'cat', o).length
    expect([n({}), n({ wholeWord: true }), n({ matchPrefix: true }), n({ matchSuffix: true })]).toEqual([3, 1, 2, 2])
  })
  it('supports regular expressions with groups, alternatives and repeats', () => {
    expect(find('foo1 bar22 baz', '(foo|bar)\\d+', { syntax: 'regex' })).toEqual(['foo1', 'bar22'])
    expect(find('aXbXc', 'a.*?X', { syntax: 'regex' })).toEqual(['aX'])
    expect(find('abab ab', '(?:ab){2}', { syntax: 'regex' })).toEqual(['abab'])
    expect(find('one\ntwo', '^t\\w+$', { syntax: 'regex' })).toEqual(['two'])
    expect(replace('2026-12-24', '(\\d+)-(\\d+)-(\\d+)', { syntax: 'regex' }, '$3/$2/$1')).toBe('24/12/2026')
    expect(() => find('a', '(?=a)', { syntax: 'regex' })).toThrow()
  })
  it('never hangs on a pattern that would explode', () => {
    const p = compilePattern('(a+)+$', { syntax: 'regex' }), started = performance.now()
    expect(matchText(p, 'a'.repeat(20000) + 'b')).toEqual([])
    expect(performance.now() - started).toBeLessThan(1500)
    expect(() => matchText(compilePattern('(a+)+\\1x', { syntax: 'regex' }), 'a'.repeat(400))).toThrow('too complex')
  })
})
describe('formatting and areas', () => {
  const bold = () => { let s = setup('plain bold plain\nsecond'); s = s.apply(s.tr.setSelection(TextSelection.create(s.doc, 8, 12))); return run(s, setFormat('bold')) }
  const texts = (s: ReturnType<typeof setup>, spec: FindSpec): string[] => findMatches(s.doc, spec).map(m => matchDoc(s.doc, m).textBetween(m.from, m.to))
  it('finds formatting alone, with text, and by style', () => {
    let s = bold()
    expect(texts(s, { query: '', format: { bold: true } })).toEqual(['bold'])
    expect(texts(s, { query: 'l', format: { bold: true } })).toEqual(['l'])
    expect(texts(s, { query: 'l', format: { bold: false } })).toEqual(['l', 'l'])
    s = run(s.apply(s.tr.setSelection(TextSelection.create(s.doc, s.doc.content.size - 3))), applyStyle('Heading1'))
    expect(texts(s, { query: '', format: { styleId: 'Heading1' } })).toEqual(['second'])
    expect(texts(s, { query: 'e', format: { fontFamily: 'aptos display' } })).toEqual(['e'])
  })
  it('replaces formatting, keeping the text when there is no replacement text', () => {
    const s = bold(), spec: FindSpec = { query: '', format: { bold: true } }
    const next = run(s, replaceMatches(findMatches(s.doc, spec), spec, { text: '', format: { bold: false, italic: true, styleId: 'Heading2' } }))
    expect(next.doc.textBetween(0, 18)).toContain('plain bold plain')
    expect(findMatches(next.doc, { query: '', format: { italic: true, bold: false } }).length).toBe(1)
    expect(next.doc.firstChild!.firstChild!.attrs.styleId).toBe('Heading2')
  })
  it('limits to the selection and reaches headers and notes in one undo step', () => {
    let s = setup('red one\nred two')
    const id = s.doc.firstChild!.attrs.id as string
    s = run(s, setHeaderFooter(id, 'headers', 'default', [schema.nodes.paragraph.create(null, schema.text('Red header')).toJSON()]))
    s = run(s.apply(s.tr.setSelection(TextSelection.create(s.doc, 9))), insertNote('footnote', 'red note'))
    const n = (scope: FindSpec['scope'], range?: FindSpec['range']): number => findMatches(s.doc, { query: 'red', scope, range }).length
    expect([n('main'), n('headersFooters'), n('notes'), n('everywhere'), n('selection', { from: 1, to: 6 })]).toEqual([2, 1, 1, 4, 1])
    const spec: FindSpec = { query: 'red', scope: 'everywhere' }
    let count = 0
    const cmd = replaceMatches(findMatches(s.doc, spec), spec, { text: 'blue', format: { italic: true } })
    let next = createEditorState(s.doc)
    cmd(s, tr => { count++; next = s.apply(tr) })
    expect(count).toBe(1)
    expect(findMatches(next.doc, { ...spec, format: { italic: true }, query: 'blue' }).length).toBe(4)
    expect(JSON.stringify(next.doc.firstChild!.attrs.headers)).toContain('Blue')
  })
})
