import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { checkable, createChecker, createSpellHandler, normalizeWord, type Checker, type SpellResponse } from './engine'

const dir = join(process.cwd(), 'node_modules', 'dictionary-en')
const aff = readFileSync(join(dir, 'index.aff'), 'utf8')
const dic = readFileSync(join(dir, 'index.dic'), 'utf8')

let checker: Checker
beforeAll(() => { checker = createChecker(aff, dic, ['Quillish']) }, 30000)

describe('Hunspell engine (bundled en-US dictionary)', () => {
  it('accepts correct words and flags misspellings (unlike the native Windows checker)', () => {
    for (const w of ['the', 'document', 'Paragraph', 'color', 'running', "don't", 'don’t', "children's", 'well-known']) expect(checker.correct(w), w).toBe(true)
    for (const w of ['teh', 'documnet', 'recieve', 'qzxjvwq', 'colour']) expect(checker.correct(w), w).toBe(false)
  })
  it('suggests corrections', () => {
    expect(checker.suggest('teh')).toContain('the')
    expect(checker.suggest('recieve')).toContain('receive')
    expect(checker.suggest('Documnet')[0]).toMatch(/^Document/)
  })
  it('skips acronyms, words with digits and single letters; honours the custom dictionary', () => {
    expect(checkable('NASA')).toBe(false)
    expect(checkable('abc123')).toBe(false)
    expect(checkable('a')).toBe(false)
    expect(checker.correct('XYZQ')).toBe(true)
    expect(checker.correct('Quillish')).toBe(true)
    expect(checker.correct('frobnicatorz')).toBe(false)
    checker.add('frobnicatorz')
    expect(checker.correct('frobnicatorz')).toBe(true)
    checker.remove('frobnicatorz')
    expect(checker.correct('frobnicatorz')).toBe(false)
    expect(normalizeWord('’tis’')).toBe('tis')
  })
  it('worker protocol: queues requests until the dictionary is loaded, then answers check/suggest', () => {
    const out: SpellResponse[] = []
    const handle = createSpellHandler(r => out.push(r))
    handle({ type: 'check', id: 1, words: ['hello', 'wrld', 'hello', 'wrld'] })
    expect(out).toEqual([])
    handle({ type: 'init', aff, dic, custom: [] })
    expect(out[0].type).toBe('ready')
    expect(out[1]).toEqual({ type: 'checked', id: 1, misspelled: ['wrld'] })
    handle({ type: 'suggest', id: 2, word: 'wrld' })
    const s = out[2] as Extract<SpellResponse, { type: 'suggestions' }>
    expect(s.id).toBe(2)
    expect(s.suggestions).toContain('world')
    handle({ type: 'add', word: 'wrld' })
    handle({ type: 'check', id: 3, words: ['wrld'] })
    expect(out[3]).toEqual({ type: 'checked', id: 3, misspelled: [] })
  })
})
