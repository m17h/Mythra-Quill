import { describe, expect, it } from 'vitest'
import { TextSelection, type EditorState } from 'prosemirror-state'
import JSZip from 'jszip'
import { createEditorState } from '../model/state'
import { createDocument, defaultSettings, docAttrs, documentFromText, plainText } from '../model/document'
import { schema } from '../model/schema'
import { listChanges, setDocumentLanguage, setProofing, proofingAt, toggleTrackChanges, clearFormatting } from '../commands'
import { exportDocx } from '../io/docx/export'
import { importDocx } from '../io/docx/import'
import { applyAutoCorrect, applyListTrigger, borderLine, DEFAULT_AUTOCORRECT, linkIn, listTrigger, planAutoCorrect, smartQuote, type AutoCorrectContext, type AutoCorrectSettings } from './autocorrect'
import { blockNameAtCaret, captureSelection, insertBuildingBlock, readBuildingBlock, type BuildingBlock } from './buildingBlocks'
import { mapRange, proofText, proofWords, replaceProofRange } from './text'
import { sentenceRanges, syllables, textStatistics } from './readability'

const p = (...nodes: (string | ReturnType<typeof schema.text>)[]) => schema.nodes.paragraph.create(null, nodes.map(n => typeof n === 'string' ? schema.text(n) : n))
const doc = (...paras: ReturnType<typeof p>[]) => createDocument(paras)
const START = 2 // position of the first paragraph's text

/** Types `keys` into an empty paragraph the way the editor does and returns the text. */
function type(keys: string, settings: Partial<AutoCorrectSettings> = {}, ctx: Partial<AutoCorrectContext> = {}, start = ''): { text: string; state: EditorState } {
  const s = { ...DEFAULT_AUTOCORRECT, ...settings }
  let state = createEditorState(documentFromText(start))
  state = state.apply(state.tr.setSelection(TextSelection.atEnd(state.doc)))
  for (const ch of keys) {
    const para = state.selection.$from.parent, end = proofText(para).text.length
    if (ch !== '\n') state = state.apply(state.tr.insertText(ch))
    const now = proofText(state.selection.$from.parent).text
    const tr = state.tr
    if (applyAutoCorrect(tr, state.selection.$from.before(), planAutoCorrect(now, end, ch, s, { english: true, ...ctx }))) state = state.apply(tr)
  }
  return { text: plainText(state.doc), state }
}
const typed = (keys: string, settings?: Partial<AutoCorrectSettings>, ctx?: Partial<AutoCorrectContext>, start?: string) => type(keys, settings, ctx, start).text

describe('AutoCorrect', () => {
  it('replaces typos when the next character is typed and keeps their case', () => {
    expect(typed('I saw teh cat. Teh dog recieve,')).toBe('I saw the cat. The dog receive,')
    expect(typed('TEH ')).toBe('THE ')
    expect(typed('I saw teh')).toBe('I saw teh')
    expect(typed('I like fro mthe start ')).toBe('I like from the start ')
    expect(typed('x (teh ')).toBe('X (the ')
  })
  it('leaves parts of names, paths and addresses alone', () => {
    for (const s of ['X a-teh ', 'X /teh ', 'X teh@x.com ', 'X me.teh ', 'X steh ']) expect(typed(s, { links: false })).toBe(s)
  })
  it('replaces symbols at once', () => {
    expect(typed('(c)')).toBe('©'); expect(typed('X (tm)')).toBe('X ™'); expect(typed('a->b')).toBe('a→b'); expect(typed('a-->')).toBe('a→'); expect(typed('X ...')).toBe('X …'); expect(typed('f(c)')).toBe('f(c)')
  })
  it('capitalises i but not i.e.', () => {
    expect(typed("So i think i'm, i.e. ")).toBe('So I think I’m, i.e. ')
  })
  it('capitalises sentences, waiting for the space after a full stop', () => {
    expect(typed('hello there. how are you? fine ')).toBe('Hello there. How are you? Fine ')
    expect(typed('example.com is up ')).toBe('example.com is up ')
    expect(typed('We met dr. smith at approx. noon e.g. here ')).toBe('We met dr. smith at approx. noon e.g. here ')
    expect(typed('iPhone sales ')).toBe('iPhone sales ')
    expect(typed('hello ', { sentences: false })).toBe('hello ')
    expect(typed('end. ', {}, {}, 'One. ')).toBe('One. End. ')
  })
  it('uses the table cell setting for the start of a cell', () => {
    expect(typed('total ', { tableCells: false }, { inTableCell: true })).toBe('total ')
    expect(typed('total ', {}, { inTableCell: true })).toBe('Total ')
  })
  it('fixes two initial capitals, days and Caps Lock', () => {
    expect(typed('THe CDs and VMware on monday ')).toBe('The CDs and VMware on Monday ')
    expect(typed('X ABcd ', {}, { knownWord: w => w === 'ABcd' })).toBe('X ABcd ')
    expect(typed('X tHIS ', {}, { capsLock: true })).toBe('X This ')
    expect(typed('X tHIS ')).toBe('X tHIS ')
  })
  it('formats quotes, dashes, fractions and ordinals', () => {
    expect(typed('"Hi," she said. \'Yes\' it\'s ')).toBe('“Hi,” she said. ‘Yes’ it’s ')
    expect(typed('One--two ')).toBe('One—two '); expect(typed('One -- two ')).toBe('One – two '); expect(typed('One - two ')).toBe('One – two ')
    expect(typed('X 5 - 3 ')).toBe('X 5 - 3 '); expect(typed('Run --flag ')).toBe('Run --flag ')
    expect(typed('Add 1/2 cup on 1/2/2026 ')).toBe('Add ½ cup on 1/2/2026 ')
    const { state } = type('The 1st and 11st ')
    const marks: string[] = []
    state.doc.descendants(n => { if (n.marks.some(m => m.type.name === 'vert_align')) marks.push(n.text!) })
    expect(marks).toEqual(['st'])
  })
  it('links addresses after a space', () => {
    expect(linkIn('(www.example.com/a_(b)),')).toEqual({ from: 1, to: 22, href: 'https://www.example.com/a_(b)' })
    expect(linkIn('me@example.com.')?.href).toBe('mailto:me@example.com')
    expect(linkIn('http://')).toBeNull(); expect(linkIn('a.b')).toBeNull(); expect(linkIn('www.example')).toBeNull()
    const { state } = type('see https://example.com/x. ')
    let href = ''; state.doc.descendants(n => { const m = n.marks.find(m => m.type.name === 'link'); if (m) href = `${n.text} ${m.attrs.href}` })
    expect(href).toBe('https://example.com/x https://example.com/x')
  })
  it('formats *bold* and _italic_ only when asked', () => {
    expect(typed('So *very big* ')).toBe('So *very big* ')
    const { text, state } = type('So *very big* and _small_ ', { boldItalic: true })
    expect(text).toBe('So very big and small ')
    const marked: string[] = []; state.doc.descendants(n => { for (const m of n.marks) marked.push(`${m.type.name}:${n.text}`) })
    expect(marked).toEqual(['bold:very big', 'italic:small'])
  })
  it('honours user entries, removed entries and other languages', () => {
    const entries = [{ from: 'omw', to: 'on my way' }, { from: 'Teh', to: 'TEH Ltd' }]
    expect(typed('X omw. Omw ', { entries })).toBe('X on my way. On my way ')
    expect(typed('X teh ', { removed: ['teh'] })).toBe('X teh ')
    expect(typed('X teh i omw ', { entries }, { english: false })).toBe('X teh i on my way ')
  })
  it('inserts entries saved with formatting', () => {
    const { state } = type('X sig ', { entries: [{ from: 'sig', to: 'Kind regards', rich: [schema.text('Kind regards', [schema.marks.bold.create()]).toJSON()] }] })
    expect(state.doc.textContent).toBe('X Kind regards ')
    expect(state.doc.nodeAt(START + 3)!.marks[0].type.name).toBe('bold')
  })
  it('does not touch fields, and tracks corrections as the user’s own typing', () => {
    let state = createEditorState(doc(schema.nodes.paragraph.create(null, [schema.nodes.field.create({ fieldType: 'DATE', result: 'teh' }), schema.text(' ')])))
    expect(applyAutoCorrect(state.tr, 1, [{ from: 0, to: 3, text: 'the' }])).toBe(false)
    state = createEditorState(documentFromText('')); toggleTrackChanges(state, tr => { state = state.apply(tr) })
    state = state.apply(state.tr.insertText('teh ', START))
    const tr = state.tr; applyAutoCorrect(tr, 1, [{ from: 0, to: 3, text: 'the' }]); state = state.apply(tr)
    expect(listChanges(state.doc).map(c => c.text).join('')).toBe('the '); expect(listChanges(state.doc).every(c => c.kind === 'insertion')).toBe(true)
  })
  it('smart quotes open after spaces and brackets', () => {
    expect(smartQuote('"', '')).toBe('“'); expect(smartQuote('"', 'a')).toBe('”'); expect(smartQuote("'", '(')).toBe('‘'); expect(smartQuote("'", '“')).toBe('‘')
  })
})

describe('automatic lists and lines', () => {
  const list = (marker: string, before: ReturnType<typeof p>[] = [], attrs = {}) => {
    const d = createDocument([...before, p(marker)], attrs)
    const state = createEditorState(d); let pos = 0
    state.doc.descendants((n, at) => { if (n.type.name === 'paragraph') pos = at; return true })
    const tr = state.tr, trigger = listTrigger(marker)
    return { ok: trigger ? applyListTrigger(tr, pos, marker.length, trigger) : false, tr, para: tr.doc.nodeAt(pos)! }
  }
  it('recognises Word’s markers', () => {
    for (const [m, format, text] of [['*', 'bullet', '•'], ['-', 'bullet', '–'], ['1.', 'decimal', '%1.'], ['a)', 'lowerLetter', '%1)'], ['i.', 'lowerRoman', '%1.'], ['A.', 'upperLetter', '%1.'], ['(1)', 'decimal', '(%1)'], ['I)', 'upperRoman', '%1)']]) {
      const { ok, tr, para } = list(m)
      expect(ok, m).toBe(true)
      const def = docAttrs(tr.doc).numbering.find(d => d.id === para.attrs.numId)!
      expect([def.levels[0].format, def.levels[0].text]).toEqual([format, text]); expect(para.textContent).toBe('')
    }
    for (const m of ['2.', 'b.', '1999.', 'v)', 'Hi.', '1']) expect(list(m).ok, m).toBe(false)
  })
  it('continues the list above, and starts a new one at 1', () => {
    const item = schema.nodes.paragraph.create({ numId: 'decimal' }, schema.text('One'))
    expect(list('2.', [item]).para.attrs.numId).toBe('decimal')
    const fresh = list('1.', [item, p('text')])
    expect(fresh.ok).toBe(true); expect(fresh.para.attrs.numId).not.toBe('decimal')
  })
  it('knows border lines', () => { expect(borderLine('---')?.style).toBe('single'); expect(borderLine('=====')?.style).toBe('double'); expect(borderLine('--')).toBeNull(); expect(borderLine('-=-')).toBeNull() })
})

describe('paragraph text mapping', () => {
  const del = schema.marks.deletion.create({ id: '1' })
  const para = schema.nodes.paragraph.create(null, [schema.text('a te'), schema.text('XX', [del]), schema.text('h b', [schema.marks.bold.create()]), schema.nodes.tab.create(), schema.nodes.field.create({ fieldType: 'PAGE', result: '12' }), schema.nodes.footnote.create(), schema.text('\u{1F600} end')])
  it('skips deletions and notes and maps back', () => {
    expect(proofText(para).text).toBe('a teh b\t12\u{1F600} end')
    expect(mapRange(proofText(para), 2, 5)).toMatchObject({ from: 2, to: 7, editable: true, pieces: [{ from: 2, to: 4 }, { from: 6, to: 7 }] })
    expect(mapRange(proofText(para), 8, 10)!.editable).toBe(false)
  })
  it('replaces across a deletion without losing it', () => {
    const state = createEditorState(doc(para)), tr = state.tr
    expect(replaceProofRange(tr, 1, 2, 5, 'the')).toBe(true)
    expect(proofText(tr.doc.nodeAt(1)!).text.startsWith('a the b')).toBe(true); expect(tr.doc.textContent).toContain('XX')
    expect(replaceProofRange(state.tr, 1, 8, 10, 'x')).toBe(false)
  })
  it('finds words but not addresses or file names', () => {
    expect(proofWords('Don’t see www.foo.com, a.txt or me@x.org x2 end.').map(w => w.word)).toEqual(['Don’t', 'see', 'or', 'end'])
  })
})

describe('statistics', () => {
  it('counts sentences and scores readability', () => {
    const text = 'Dr. Smith went home. The cat sat on the mat! Was it 3.5 kg?'
    expect(sentenceRanges(text).map(r => text.slice(r.start, r.end).trim())).toEqual(['Dr. Smith went home.', 'The cat sat on the mat!', 'Was it 3.5 kg?'])
    expect(['cat', 'table', 'readability', 'walked', 'wanted', 'home'].map(syllables)).toEqual([1, 2, 5, 1, 2, 1])
    const s = textStatistics(documentFromText('The cat sat on the mat. The dog ran to the house and sat down by the door.'))
    expect(s.sentences).toBe(2); expect(s.readingEase!).toBeGreaterThan(95); expect(s.gradeLevel!).toBeLessThan(4)
  })
})

describe('proofing language', () => {
  it('sets language and no proofing on a selection and survives .docx', async () => {
    let state = createEditorState(documentFromText('Hello monde code'))
    const apply = (from: number, to: number, patch: Parameters<typeof setProofing>[0]) => { state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, from, to))); setProofing(patch)(state, tr => { state = state.apply(tr) }) }
    apply(START + 6, START + 11, { lang: 'fr-FR' }); apply(START + 12, START + 16, { noProof: true })
    expect(proofingAt(state)).toEqual({ lang: 'en-US', noProof: true })
    clearFormatting()(state, tr => { state = state.apply(tr) })
    const bytes = await exportDocx(state.doc), xml = await (await JSZip.loadAsync(bytes)).file('word/document.xml')!.async('string')
    expect(xml).toContain('<w:lang w:val="fr-FR"/>'); expect(xml).toContain('<w:noProof')
    const back = proofText((await importDocx(bytes)).firstChild!.firstChild!)
    expect(back.segments.map(s => [s.lang, s.noProof])).toEqual([[null, false], ['fr-FR', false], [null, false], [null, true]])
  })
  it('takes the language every run shares as the document language', async () => {
    let state = createEditorState(documentFromText('Bonjour le monde'))
    setProofing({ lang: 'fr-FR' }, { from: START, to: START + 16 })(state, tr => { state = state.apply(tr) })
    const back = await importDocx(await exportDocx(state.doc))
    expect(docAttrs(back).settings.language).toBe('fr-FR'); expect(proofText(back.firstChild!.firstChild!).segments[0].lang).toBeNull()
  })
  it('changing the document language frees text already in it', () => {
    let state = createEditorState(createDocument([p(schema.text('Salut', [schema.marks.proofing.create({ lang: 'fr-FR' })]))], { settings: defaultSettings() }))
    setDocumentLanguage('fr-FR')(state, tr => { state = state.apply(tr) })
    expect(state.doc.nodeAt(START)!.marks).toEqual([]); expect(docAttrs(state.doc).settings.language).toBe('fr-FR')
  })
})

describe('building blocks', () => {
  const block = (state: EditorState, name = 'Sign off'): BuildingBlock => ({ id: 'x', name, category: 'General', description: '', gallery: 'autoText', modified: '', ...captureSelection(state)! })
  const select = (state: EditorState, from: number, to: number) => state.apply(state.tr.setSelection(TextSelection.create(state.doc, from, to)))
  it('keeps inline formatting and inserts at the caret in one step', () => {
    const source = select(createEditorState(doc(p('Kind ', schema.text('regards', [schema.marks.bold.create(), schema.marks.comment.create({ id: 'c' })]), ' all'))), START, START + 12)
    const b = readBuildingBlock(JSON.parse(JSON.stringify(block(source))))!
    expect(b.insertAs).toBe('text')
    let target = createEditorState(documentFromText('Bye, sign off')); target = target.apply(target.tr.setSelection(TextSelection.atEnd(target.doc)))
    const hit = blockNameAtCaret(target, [b])!
    let count = 0; insertBuildingBlock(hit.block, hit)(target, tr => { count++; target = target.apply(tr) })
    expect(count).toBe(1); expect(target.doc.textContent).toBe('Bye, Kind regards')
    expect(target.doc.nodeAt(START + 10)!.marks.map(m => m.type.name)).toEqual(['bold'])
  })
  it('brings missing styles and restarts numbered lists', () => {
    const attrs = docAttrs(createDocument())
    const styles = { ...attrs.styles, styles: [...attrs.styles.styles, { id: 'Mine', name: 'Mine', type: 'paragraph' as const, basedOn: 'Normal' }] }
    const source = createEditorState(createDocument([schema.nodes.paragraph.create({ styleId: 'Mine' }, schema.text('A')), schema.nodes.paragraph.create({ numId: 'decimal' }, schema.text('B'))], { styles }))
    const b = block(select(source, START, source.doc.content.size - 2))
    expect(b.insertAs).toBe('paragraphs')
    let target = createEditorState(documentFromText('sign off')); target = target.apply(target.tr.setSelection(TextSelection.atEnd(target.doc)))
    insertBuildingBlock(b, blockNameAtCaret(target, [b])!)(target, tr => { target = target.apply(tr) })
    target.doc.check()
    expect(plainText(target.doc).trim()).toBe('A\nB'); expect(docAttrs(target.doc).styles.styles.some(s => s.id === 'Mine')).toBe(true)
    const numbered = target.doc.firstChild!.child(1).attrs.numId as string
    expect(numbered).not.toBe('decimal'); expect(docAttrs(target.doc).numbering.some(d => d.id === numbered)).toBe(true)
  })
  it('rejects damaged blocks', () => { expect(readBuildingBlock({ name: 'x', content: [{ type: 'nope' }] })).toBeNull(); expect(readBuildingBlock(null)).toBeNull() })
})
