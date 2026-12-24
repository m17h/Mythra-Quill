import { gunzipSync } from 'node:zlib'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { Thesaurus } from './lookup'
import { inflect, matchCase } from './inflect'
import { menuSynonyms } from './client'

const t = new Thesaurus(gunzipSync(readFileSync('src/renderer/src/thesaurus/wordnet.txt.gz')).toString('utf8'))
describe('thesaurus', () => {
  it('finds synonyms, opposites and definitions', () => {
    const e = t.lookup('Happy')
    expect(e.meanings[0]).toMatchObject({ pos: 'a', antonyms: ['unhappy'], definition: 'enjoying or showing or marked by joy or pleasure' })
    expect(menuSynonyms(e)).toContain('glad')
    expect(t.lookup('qzxv').meanings).toEqual([])
  })
  it('answers in the form that was asked for', () => {
    expect(t.lookup('purchased').meanings.flatMap(m => m.synonyms)).toContain('bought')
    expect(t.lookup('bought').meanings[0].synonyms).toContain('purchased')
    expect(t.lookup('children').meanings.flatMap(m => m.synonyms)).toContain('kids')
    expect(t.lookup('bigger').meanings.flatMap(m => m.synonyms)).toContain('larger')
    expect(t.lookup('quickly').meanings.flatMap(m => m.synonyms)).toContain('rapidly')
    expect(t.lookup('happiest').meanings[0].lemma).toBe('happy')
    expect(t.lookup('running').meanings.flatMap(m => m.synonyms)).toContain('operating')
  })
  it('inflects regular, irregular and compound words', () => {
    expect([inflect('stop', 'past'), inflect('try', 'past'), inflect('admit', 'ing'), inflect('visit', 'ing'), inflect('lie', 'ing'), inflect('see', 'ing'), inflect('give up', 'past'), inflect('box', 'plural'), inflect('businessman', 'plural'), inflect('point of view', 'plural')])
      .toEqual(['stopped', 'tried', 'admitting', 'visiting', 'lying', 'seeing', 'gave up', 'boxes', 'businessmen', 'points of view'])
    expect([inflect('big', 'comparative'), inflect('easy', 'superlative'), inflect('careful', 'comparative'), inflect('large', 'comparative'), inflect('good', 'superlative')]).toEqual(['bigger', 'easiest', 'more careful', 'larger', 'best'])
    expect([matchCase('Quick', 'fast'), matchCase('QUICK', 'fast'), matchCase('quick', 'fast')]).toEqual(['Fast', 'FAST', 'fast'])
  })
})
