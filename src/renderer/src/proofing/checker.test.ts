// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { EditorState } from 'prosemirror-state'
import { documentFromText, plainText } from '@core/model/document'
import { schema } from '@core/model/schema'
import { proofText } from '@core/proofing/text'
import { placedIssues, proofingKey, proofingPlugin, type PlacedIssue } from '@renderer/editor/proofing'
import { DEFAULT_PROOFING, readWriting } from '@renderer/state/proofSettings'
import { checkParagraphs, fixIssues, type Engines } from './checker'
import { categoryOf, isSpellingVariant, ruleName, rulesOff, type GrammarIssue } from './rules'

const t = (text: string, marks: Record<string, Record<string, unknown>> = {}) => schema.text(text, Object.entries(marks).map(([m, a]) => schema.marks[m].create(a)))
const p = (...c: ReturnType<typeof t>[]) => ({ text: proofText(schema.nodes.paragraph.create(null, c)), plain: false })
const issue = (over: Partial<GrammarIssue>): GrammarIssue => ({ rule: 'AnA', category: 'grammar', label: 'Grammar', message: 'm', start: 0, end: 1, suggestions: [], ...over })
const engines = (wrong: string[], issues: GrammarIssue[] = []): Engines => ({ misspelled: async w => new Set(w.filter(x => wrong.includes(x))), suggest: async () => [], lint: async texts => texts.map(() => issues) })
const check = async (para: ReturnType<typeof p>, use: Engines, settings = DEFAULT_PROOFING, dialect: 'American' | 'British' = 'American') => (await checkParagraphs([para], dialect, 'en-US', settings, use)).found[0].map(f => `${f.issue.category}:${f.issue.text}`)

describe('proofing', () => {
  it('finds spelling and grammar, and leaves unchecked and foreign text alone', async () => {
    expect(await check(p(t('This is an tset.')), engines(['tset'], [issue({ start: 8, end: 10 })]))).toEqual(['grammar:an', 'spelling:tset'])
    expect(await check(p(t('Say '), t('tset', { proofing: { lang: null, noProof: true } }), t(' and '), t('tset', { proofing: { lang: 'fr-FR', noProof: false } })), engines(['tset']))).toEqual([])
  })
  it('spelling wins over an overlapping finding, and capitals can be skipped', async () => {
    expect(await check(p(t('Teh cat.')), engines(['Teh'], [issue({ start: 0, end: 7 })]))).toEqual(['spelling:Teh'])
    expect(await check(p(t('The NBKX.')), engines(['NBKX']))).toEqual([])
    expect(await check(p(t('The NBKX.')), engines(['NBKX']), { ...DEFAULT_PROOFING, ignoreUppercase: false })).toEqual(['spelling:NBKX'])
  })
  it('categories can be switched off', async () => {
    expect(await check(p(t('This is an tset.')), engines(['tset'], [issue({ start: 8, end: 10 })]), { ...DEFAULT_PROOFING, grammar: false, spelling: false })).toEqual([])
  })
  it('spelling still works when the grammar engine cannot load', async () => {
    const r = await checkParagraphs([p(t('A tset.'))], 'American', 'en-US', DEFAULT_PROOFING, { ...engines(['tset']), lint: async () => { throw new Error('no wasm') } })
    expect(r.grammarError).toBe('no wasm')
    expect(r.found[0]).toHaveLength(1)
  })
  it('fixes several issues in one transaction and follows edits', () => {
    let state = EditorState.create({ schema, doc: documentFromText(''), plugins: [proofingPlugin()] })
    state = state.apply(state.tr.insertText('teh cat and teh dog', 2))
    const at = (from: number): PlacedIssue => ({ from, to: from + 3, issue: { category: 'spelling', rule: 'Spelling', label: '', message: '', suggestions: null, text: 'teh', before: '', after: '' } })
    state = state.apply(state.tr.setMeta(proofingKey, { ranges: [{ from: 2, to: 21, issues: [at(2), at(14)] }] }))
    state = state.apply(state.tr.insertText('big ', 6))
    expect(placedIssues(state).map(i => [i.from, i.to])).toEqual([[2, 5], [18, 21]])
    let count = 0
    fixIssues(placedIssues(state), { kind: 'replace', text: 'the' })(state, tr => { count++; state = state.apply(tr) })
    expect(count).toBe(1)
    expect(plainText(state.doc)).toContain('the big cat and the dog')
  })
  it('rules', () => {
    expect(categoryOf('SpellCheck', 'Spelling')).toBe('spelling')
    expect(categoryOf('X', 'Redundancy')).toBe('style')
    expect(categoryOf('ModalOf', 'WordChoice')).toBe('grammar')
    expect(ruleName('RepeatedWords')).toBe('Repeated words')
    expect(ruleName('OxfordComma')).toBe('Oxford comma')
    expect(rulesOff({ dialect: 'American', disabled: ['A'], optional: ['OxfordComma'] })).toEqual(expect.arrayContaining(['A', 'SpellCheck', 'LongSentences']))
    expect(rulesOff({ dialect: 'British', disabled: [], optional: ['OxfordComma'] })).not.toContain('OxfordComma')
    for (const [a, b] of [['colour', 'color'], ['organise', 'organize'], ['centre', 'center'], ['travelled', 'traveled'], ['defence', 'defense']]) expect(isSpellingVariant(a, b), a).toBe(true)
    expect(isSpellingVariant('from', 'form')).toBe(false)
  })
  it('damaged settings fall back to the defaults', () => {
    const w = readWriting({ autoCorrect: { sentences: 'yes', dashes: false, entries: [{ from: 'a', to: 'b' }, { from: 3 }] }, proofing: { rate: 99, disabledRules: ['x', 4] } })
    expect(w.autoCorrect.sentences).toBe(true)
    expect(w.autoCorrect.dashes).toBe(false)
    expect(w.autoCorrect.entries).toEqual([{ from: 'a', to: 'b' }])
    expect(w.proofing).toMatchObject({ rate: 2, disabledRules: ['x'], spelling: true })
    expect(readWriting({}).proofing).toEqual(DEFAULT_PROOFING)
  })
})
