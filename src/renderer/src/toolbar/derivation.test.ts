import { describe, expect, it } from 'vitest'
import { defaultStyleSheet } from '@core/model/styles'
import { documentOutline, createDocument } from '@core/model/document'
import { schema } from '@core/model/schema'
import { bulletDef, galleryState, levelLabel, numberDef, stylePreviewCss, tableStyles, MULTILEVEL_PRESETS, NUMBER_FORMATS } from './galleries'
import { normalizeFamilies } from './fonts'
import { sliderToZoom, wordLabel, zoomToSlider } from '@renderer/statusbar/StatusBar'
import { currentHeadingIndex, visibleOutline } from '@renderer/panes/NavigationPane'
import { relativeTime, spellcheckerWorks, wordsFrom } from '@renderer/panes/RightPanes'
import { lineFromMode, lineModeOf, runDiffCommands } from '@renderer/dialogs/FormatDialogs'
import { matchIndexFrom, regexError } from '@renderer/state/find'
import { symbolsOf } from '@renderer/dialogs/InsertDialogs'
import { parseChartGrid } from '@renderer/dialogs/chartSheet'
import { initialsOf, loadSettings } from '@renderer/state/settings'
import { TEMPLATES } from '@renderer/backstage/templates'

const sheet = defaultStyleSheet()

describe('style gallery', () => {
  it('lists quick styles in priority order and marks the current one', () => {
    const g = galleryState(sheet, 'Heading1', null)
    expect(g.styles[0].id).toBe('Normal')
    expect(g.styles.map(s => s.id)).toContain('Heading1')
    expect(g.styles.every(s => s.quick && !s.hidden)).toBe(true)
    expect(g.current).toBe('Heading1')
    expect(galleryState(sheet, 'Normal', 'Strong').current).toBe('Strong')
  })
  it('previews each style with its resolved font, colour and emphasis (size clamped)', () => {
    const h1 = stylePreviewCss(sheet, sheet.styles.find(s => s.id === 'Heading1')!)
    expect(h1.fontFamily).toContain('Aptos Display')
    expect(h1.color).toBe('#0f4761')
    expect(h1.fontSize).toBe('18pt')
    const title = stylePreviewCss(sheet, sheet.styles.find(s => s.id === 'Title')!)
    expect(title.fontSize).toBe('18pt')
    const strong = stylePreviewCss(sheet, sheet.styles.find(s => s.id === 'Strong')!)
    expect(strong.fontWeight).toBe(700)
    expect(tableStyles(sheet).map(s => s.id)).toEqual(['TableGrid', 'GridTable4Accent1', 'PlainTable1'])
  })
})

describe('list libraries', () => {
  it('builds deterministic bullet / number definitions', () => {
    expect(bulletDef('•').id).toBe('bullet')
    expect(bulletDef('■').id).toBe(bulletDef('■').id)
    expect(bulletDef('■').levels[0].text).toBe('■')
    expect(numberDef('decimal')!.id).toBe('decimal')
    const roman = numberDef('num-upperRoman')!
    expect(levelLabel(roman, 0, 3)).toBe('III.')
    expect(levelLabel(numberDef('num-lowerLetter-paren')!, 0, 2)).toBe('b)')
    expect(levelLabel(MULTILEVEL_PRESETS[0].make(), 2, 1)).toBe('1.1.1.')
    expect(numberDef('nope')).toBeNull()
    expect(new Set(NUMBER_FORMATS.map(f => f.id)).size).toBe(NUMBER_FORMATS.length)
  })
})

describe('status bar + navigation derivations', () => {
  it('maps the zoom slider like Word (100% in the middle)', () => {
    expect(sliderToZoom(50)).toBe(1)
    expect(sliderToZoom(0)).toBeCloseTo(0.1)
    expect(sliderToZoom(100)).toBe(5)
    for (const z of [0.1, 0.5, 1, 2.5, 5]) expect(sliderToZoom(zoomToSlider(z))).toBeCloseTo(z)
  })
  it('labels word counts with selection', () => {
    expect(wordLabel(1, null)).toBe('1 word')
    expect(wordLabel(1200, null)).toBe(`${(1200).toLocaleString()} words`)
    expect(wordLabel(10, 3)).toBe('3 of 10 words')
  })
  it('finds the current heading and collapses outline branches', () => {
    const doc = createDocument([
      schema.nodes.paragraph.create({ styleId: 'Heading1' }, schema.text('A')),
      schema.nodes.paragraph.create({ styleId: 'Heading2' }, schema.text('A.1')),
      schema.nodes.paragraph.create(null, schema.text('body')),
      schema.nodes.paragraph.create({ styleId: 'Heading1' }, schema.text('B'))
    ])
    const outline = documentOutline(doc)
    expect(outline.map(o => o.text)).toEqual(['A', 'A.1', 'B'])
    expect(currentHeadingIndex(outline, outline[1].pos + 3)).toBe(1)
    expect(currentHeadingIndex(outline, 0)).toBe(-1)
    expect(visibleOutline(outline, new Set()).map(v => v.entry.text)).toEqual(['A', 'A.1', 'B'])
    const collapsed = visibleOutline(outline, new Set([outline[0].pos]))
    expect(collapsed.map(v => v.entry.text)).toEqual(['A', 'B'])
    expect(collapsed[0].hasChildren).toBe(true)
  })
  it('splits words for the spelling pane', () => {
    const doc = createDocument([schema.nodes.paragraph.create(null, schema.text("It's a tset of 42 words, okay"))])
    const words = wordsFrom(doc).map(w => w.word)
    expect(words).toEqual(["It's", 'tset', 'of', 'words', 'okay'])
    const w = wordsFrom(doc).find(x => x.word === 'tset')!
    expect(doc.textBetween(w.from, w.to)).toBe('tset')
  })
  it('detects an unusable spellchecker (no dictionary => every word correct)', () => {
    expect(spellcheckerWorks({ isMisspelled: () => false })).toBe(false)
    expect(spellcheckerWorks({ isMisspelled: w => w.startsWith('q') })).toBe(true)
    expect(spellcheckerWorks({ isMisspelled: () => { throw new Error('x') } })).toBe(false)
  })
  it('formats comment times', () => {
    const now = Date.parse('2026-11-10T12:00:00Z')
    expect(relativeTime('2026-11-10T11:59:30Z', now)).toBe('Just now')
    expect(relativeTime('2026-11-10T11:55:00Z', now)).toBe('5 minutes ago')
    expect(relativeTime('2026-11-10T09:00:00Z', now)).toBe('3 hours ago')
    expect(relativeTime('garbage', now)).toBe('')
  })
})

describe('dialog value parsing', () => {
  it('converts paragraph line-spacing modes', () => {
    expect(lineModeOf(1, 'auto')).toBe('single')
    expect(lineModeOf(1.5, 'auto')).toBe('1.5')
    expect(lineModeOf(1.15, 'auto')).toBe('multiple')
    expect(lineModeOf(14, 'exact')).toBe('exact')
    expect(lineFromMode('double', 0)).toEqual({ lineSpacing: 2, lineRule: 'auto' })
    expect(lineFromMode('exact', 0.1)).toEqual({ lineSpacing: 0.7, lineRule: 'exact' })
    expect(lineFromMode('multiple', 3)).toEqual({ lineSpacing: 3, lineRule: 'auto' })
  })
  it('only emits commands for changed font properties', () => {
    expect(runDiffCommands({ bold: true, fontSize: 12 }, { bold: true, fontSize: 12 })).toHaveLength(0)
    expect(runDiffCommands({ bold: false, fontSize: 12 }, { bold: true, fontSize: 14 })).toHaveLength(2)
    expect(runDiffCommands({ underline: 'none' }, { underline: 'double' })).toHaveLength(1)
  })
  it('parses pasted chart data', () => {
    expect(parseChartGrid('\tS1\tS2\nA\t1\t2\nB\t3\tx')).toEqual({ categories: ['A', 'B'], series: [{ name: 'S1', values: [1, 3] }, { name: 'S2', values: [2, 0] }] })
    expect(parseChartGrid('just one cell')).toBeNull()
    expect(symbolsOf([[0x3b1, 0x3b3]])).toEqual(['α', 'β', 'γ'])
  })
  it('finds the active match and validates regexes', () => {
    const m = [{ from: 1, to: 3 }, { from: 10, to: 12 }]
    expect(matchIndexFrom(m, 0)).toBe(0)
    expect(matchIndexFrom(m, 5)).toBe(1)
    expect(matchIndexFrom(m, 50)).toBe(0)
    expect(matchIndexFrom([], 0)).toBe(-1)
    expect(regexError('a(', true)).toBeTruthy()
    expect(regexError('a(', false)).toBeNull()
  })
})

describe('settings, fonts and templates', () => {
  it('loads persisted settings defensively', () => {
    expect(loadSettings({ getItem: () => null }).theme).toBe('light')
    expect(loadSettings({ getItem: () => '{bad json' }).qat).toEqual(['file.save', 'edit.undo', 'edit.redo'])
    expect(loadSettings({ getItem: () => JSON.stringify({ userName: 'Ada Lovelace', qat: ['file.save', 3] }) })).toMatchObject({ userName: 'Ada Lovelace', qat: ['file.save'] })
    expect(initialsOf('Ada  King Lovelace')).toBe('AKL')
  })
  it('normalizes system font families', () => {
    expect(normalizeFamilies(['Zapf', 'arial', 'Arial', '.SF NS', ' Calibri '])).toEqual(['Aptos', 'Aptos Display', 'arial', 'Calibri', 'Zapf'])
  })
  it('builds valid template documents', () => {
    for (const t of TEMPLATES) { const doc = t.build(); expect(() => doc.check()).not.toThrow(); expect(doc.textContent.length).toBeGreaterThan(20) }
  })
})
