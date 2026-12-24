// @vitest-environment jsdom
import { beforeAll, describe, expect, it } from 'vitest'
import { createDocument, documentFromText } from '@core/model/document'
import { registerAllCommands } from '@renderer/commands/actions'
import { allCommands, register } from '@renderer/commands/registry'
import { commandInfo } from '@renderer/commands/commandInfo'
import { fold, matchRanges, matchScore } from './fuzzy'
import { commandItems, itemKey, rankItems, styleItems, textHits } from './items'
import { loadRecent } from './store'

beforeAll(() => registerAllCommands())
const first = (q: string, recent: string[] = []) => rankItems([...commandItems(), ...styleItems(createDocument())], q, recent, () => true).map(i => i.title)

describe('fuzzy matching', () => {
  it('prefers starts of words, forgives typos and accents, and rejects noise', () => {
    expect(matchScore('page', 'Page Number')).toBeGreaterThan(matchScore('page', 'Insert Page Break'))
    expect(matchScore('hedaer', 'Header')).toBeGreaterThan(0)
    expect(matchScore('resume', 'Résumé')).toBeGreaterThan(0)
    expect(matchScore('zzz', 'Header')).toBe(0)
    expect(fold('É')).toBe('e')
  })
  it('marks what matched', () => {
    expect(matchRanges('bre', 'Page Break').map(([a, b]) => 'Page Break'.slice(a, b))).toEqual(['Bre'])
  })
})

describe('command search', () => {
  it.each([['bold', 'Bold'], ['word count', 'Word Count…'], ['focus', 'Focus Mode'], ['strike', 'Strikethrough'], ['landscape', 'Orientation: Landscape']])('finds "%s"', (q, title) => {
    expect(first(q).slice(0, 3)).toContain(title)
  })
  it('finds a command by another word for it and by a style name', () => {
    expect(first('heading 2').some(t => /Heading 2/.test(t))).toBe(true)
    expect(first('print layout')[0]).toBe('Print Layout')
  })
  it('ranks recently used commands higher', () => {
    const items = commandItems(), some = rankItems(items, 'insert', [], () => true, 9), last = some.at(-1)!
    expect(rankItems(items, 'insert', [last.key], () => true, 9).indexOf(last)).toBeLessThan(some.length - 1)
  })
  it('shows a command another feature registers later, and never internal ones or ones without a value', () => {
    register([{ id: 'zz.new', label: 'Sprocket Wizard…', run: () => {} }, { id: 'zz.hidden', label: 'Sprocket internals', internal: true, run: () => {} }, { id: 'zz.arg', label: 'Sprocket size', needsArg: true, run: () => {} }, { id: 'zz.menu', label: 'Sprocket kind', needsArg: true, choices: () => [{ label: 'Big', arg: 'big' }], run: () => {} }])
    const titles = first('sprocket')
    expect(titles.some(t => t.startsWith('Sprocket Wizard'))).toBe(true)
    expect(titles.some(t => /internals|size/.test(t))).toBe(false)
    expect(titles.some(t => t.includes('Big'))).toBe(true)
  })
  it('every command has a readable title', () => {
    for (const def of allCommands()) { const info = commandInfo(def); if (!info.internal) expect(info.title, def.id).toMatch(/^[A-Z0-9“"<]/) }
  })
  it('has no two items with the same title', () => {
    const seen = new Map<string, string>()
    for (const i of commandItems()) { expect(seen.get(i.title), i.title).toBeUndefined(); seen.set(i.title, i.key) }
  })
  it('finds text in the document with its context', () => {
    const doc = documentFromText('The quick brown fox\nNothing here\nAnother quick one')
    expect(textHits(doc, 'quick').map(h => [h.before, h.match])).toEqual([['The ', 'quick'], ['Another ', 'quick']])
    expect(textHits(doc, 'q')).toEqual([])
  })
  it('reads recent commands defensively', () => {
    expect(loadRecent({ getItem: () => '{"a":1}' })).toEqual([])
    expect(itemKey('a.b', { x: 1 })).toBe('a.b#{"x":1}')
  })
})
