import { describe, expect, it } from 'vitest'
import { EditorState } from 'prosemirror-state'
import type { Mark, Node as PMNode } from 'prosemirror-model'
import { schema, type BlockJSON } from '../model/schema'
import { createDocument, defaultSectionAttrs, docAttrs, documentFromText, plainText } from '../model/document'
import { createEditorState } from '../model/state'
import { bulletLevels, defaultNumbering, orderedLevels } from '../model/numbering'
import { acceptAllChanges, listChanges, rejectAllChanges, toggleTrackChanges, setTrackChangesAuthor, acceptChange, rejectChange } from '../commands/trackChanges'
import { exportDocx, importDocument } from '../io'
import { combineDocuments, compareDocuments } from '.'

const { paragraph, table, table_row, table_cell, page_break, horizontal_rule, footnote, image, section, doc: docType } = schema.nodes
const p = (content: string | PMNode[], attrs = {}): PMNode => paragraph.create(attrs, typeof content === 'string' ? content ? [schema.text(content)] : [] : content)
const t = (text: string, ...marks: Mark[]): PMNode => schema.text(text, marks)
const bold = schema.marks.bold.create(), italic = schema.marks.italic.create()
const grid = (rows: string[][]): PMNode => table.create(null, rows.map(r => table_row.create(null, r.map(c => table_cell.create(null, [p(c)])))))

const resolve = (doc: PMNode, accept: boolean): PMNode => {
  const state = createEditorState(doc); let next = state
  ;(accept ? acceptAllChanges : rejectAllChanges)(state, tr => { next = state.apply(tr) })
  next.doc.check(); expect(listChanges(next.doc)).toEqual([])
  return next.doc
}
/** Structure, text and formatting without ids; lists are spelled out because their ids may be renamed. */
function normal(doc: PMNode, sectionsToo = true): unknown {
  const lists = new Map(docAttrs(doc).numbering.map(n => [n.id, JSON.stringify([n.kind, n.levels])]))
  const clean = (v: unknown): unknown => Array.isArray(v) ? v.map(clean) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k]) => !['id', 'colwidth', 'header'].includes(k)).map(([k, x]) => [k, k === 'numId' && x ? lists.get(x as string) : clean(x)])) : v
  const blocks: unknown[] = []
  doc.forEach(s => { const own: unknown[] = []; s.forEach(b => { own.push(clean(b.toJSON())) }); if (sectionsToo) blocks.push(own); else blocks.push(...own) })
  return blocks
}
function check(a: PMNode, b: PMNode): PMNode {
  const { doc } = compareDocuments(a, b, { author: 'Reviewer' })
  expect(normal(resolve(doc, true))).toEqual(normal(b))
  expect(normal(resolve(doc, false), a.childCount === b.childCount)).toEqual(normal(a, a.childCount === b.childCount))
  expect(listChanges(doc).every(c => c.author === 'Reviewer')).toBe(true)
  return doc
}
const marked = (doc: PMNode, name: string): string[] => listChanges(doc).filter(c => c.kind === name).map(c => c.text)

describe('compareDocuments', () => {
  it('marks changed words, not whole paragraphs', () => {
    const doc = check(documentFromText('The quick brown fox jumps over the lazy dog.'), documentFromText('The quick red fox leaps over the lazy dog.'))
    expect(marked(doc, 'deletion')).toEqual(['brown', 'jumps']); expect(marked(doc, 'insertion')).toEqual(['red', 'leaps'])
  })
  it('finds nothing in identical documents', () => { const a = documentFromText('One\nTwo\n\nThree'); expect(compareDocuments(a, a).summary.total).toBe(0) })
  it('inserts, deletes and moves paragraphs', () => {
    const doc = check(documentFromText('Alpha paragraph text here\nBeta paragraph sits second\nGamma closes the list'), documentFromText('Beta paragraph sits second\nGamma closes the list\nAlpha paragraph text here'))
    expect(listChanges(doc).map(c => c.kind).sort()).toEqual(['deletion', 'insertion', 'paragraph_delete', 'paragraph_insert'])
    expect(compareDocuments(documentFromText('Alpha paragraph text here\nBeta gamma delta epsilon zeta eta theta'), documentFromText('Beta gamma delta epsilon zeta eta theta\nAlpha paragraph text here')).summary.moved).toBe(1)
  })
  it('recognises a split and a joined paragraph', () => {
    const one = documentFromText('First sentence stays here. Second sentence moves down.'), two = documentFromText('First sentence stays here.\nSecond sentence moves down.')
    const split = check(one, two); expect(listChanges(split).filter(c => c.kind === 'paragraph_insert')).toHaveLength(1); expect(marked(split, 'insertion')).toEqual([])
    const join = check(two, one); expect(listChanges(join).filter(c => c.kind === 'paragraph_delete')).toHaveLength(1); expect(marked(join, 'deletion')).toEqual([])
  })
  it('tracks run and paragraph formatting, or ignores it', () => {
    const a = createDocument([p([t('plain and '), t('bold', bold)])]), b = createDocument([p([t('plain', italic), t(' and bold')], { align: 'center' })])
    const doc = check(a, b); expect(listChanges(doc).map(c => c.kind).sort()).toEqual(['format', 'format', 'paragraph_format'])
    expect(compareDocuments(a, b, { formatting: false }).summary.total).toBe(0)
  })
  it('honours case and white space options', () => {
    const a = documentFromText('Hello  World again'), b = documentFromText('hello world again ')
    expect(compareDocuments(a, b, { caseChanges: false, whiteSpace: false }).summary.total).toBe(0)
    const doc = compareDocuments(a, b, { caseChanges: false }).doc; expect(plainText(resolve(doc, true))).toBe('hello world again '); expect(marked(doc, 'insertion').join('').trim()).toBe('')
    check(a, b)
  })
  it('compares table cells and tracks rows', () => {
    const a = createDocument([p('Intro'), grid([['Item', 'Cost'], ['Paper', '10'], ['Ink', '25']]), p('End')]), b = createDocument([p('Intro'), grid([['Item', 'Cost'], ['Paper', '12'], ['Toner cartridge', '90'], ['Ink', '25']]), p('End')])
    const doc = check(a, b); expect(listChanges(doc).filter(c => c.kind === 'row_insert')).toHaveLength(1); expect(marked(doc, 'deletion')).toEqual(['10'])
    check(b, a)
    const none = compareDocuments(a, b, { tables: false }); expect(none.summary.total).toBe(0); expect(none.summary.notes.join()).toContain('tables')
  })
  it('replaces a table whose columns changed', () => { check(createDocument([grid([['a', 'b'], ['c', 'd']]), p('x')]), createDocument([grid([['a', 'b', 'new'], ['c', 'd', 'e']]), p('x')])) })
  it('compares footnotes, headers and block objects', () => {
    const note = (text: string) => footnote.create({ content: [p(text).toJSON() as BlockJSON] })
    const make = (n: string, h: string, rest: PMNode[]) => docType.create(createDocument().attrs, [section.create({ ...defaultSectionAttrs(), headers: { default: [p(h).toJSON() as BlockJSON] } }, [p([t('Body'), note(n)]), ...rest])])
    const a = make('Old note text', 'Draft header', [page_break.create(), p('After')]), b = make('New note text', 'Final header', [p('After'), horizontal_rule.create(), p('End')])
    const doc = check(a, b), stories = listChanges(doc).filter(c => c.story)
    expect(new Set(stories.map(c => c.story))).toEqual(new Set(['footnote', 'header']))
    const header = (d: PMNode) => JSON.stringify(d.child(0).attrs.headers)
    expect(header(resolve(doc, true))).toContain('Final'); expect(header(resolve(doc, true))).not.toContain('Draft'); expect(header(resolve(doc, false))).toContain('Draft')
    const one = stories.find(c => c.kind === 'deletion' && c.story === 'footnote')!; let state = createEditorState(doc); rejectChange(one.id)(state, tr => { state = state.apply(tr) }); expect(listChanges(state.doc).some(c => c.id === one.id)).toBe(false)
    const quiet = compareDocuments(a, b, { footnotes: false, headersFooters: false }); expect(listChanges(quiet.doc).some(c => c.story)).toBe(false)
  })
  it('treats changed links and images as replaced', () => {
    const link = (href: string) => schema.marks.link.create({ href }), pic = (alt: string) => image.create({ src: 'data:image/png;base64,AA==', alt })
    check(createDocument([p([t('see '), t('here', link('https://a.example')), pic('a')])]), createDocument([p([t('see '), t('here', link('https://b.example')), pic('b')])]))
  })
  it('merges sections, comments, styles and lists from the original', () => {
    const list = (id: string) => ({ id, kind: 'ordered' as const, levels: orderedLevels() }), dots = { id: 'x', kind: 'bullet' as const, levels: bulletLevels() }
    const a = createDocument([p('One', { numId: 'x' }), p('Gone entirely from here', { numId: 'x' }), p('Three')], { numbering: [...defaultNumbering(), dots], comments: [{ id: 'c1', author: 'Ann', date: '2026-01-01', text: 'Why?', resolved: false }] })
    const b = createDocument([p('One', { numId: 'x' }), p('Three')], { numbering: [...defaultNumbering(), list('x')] })
    const doc = check(a, b); expect(docAttrs(doc).comments).toHaveLength(1)
    const two = docType.create(createDocument().attrs, [section.create(defaultSectionAttrs(), [p('First part')]), section.create(defaultSectionAttrs(), [p('Brand new part of the text')])])
    check(createDocument([p('First part')]), two); check(two, createDocument([p('First part')]))
  })
  it('counts existing revisions as accepted', () => {
    let state = createEditorState(documentFromText('Alpha beta')); toggleTrackChanges(state, tr => { state = state.apply(tr) }); state = state.apply(state.tr.insertText('X ', 2))
    const { doc } = compareDocuments(documentFromText('Alpha beta'), state.doc); expect(plainText(resolve(doc, false))).toBe('Alpha beta'); expect(marked(doc, 'insertion').join('').trim()).toBe('X')
  })

  // ----- properties -----
  const random = (seed: number) => () => { seed = seed + 0x6d2b79f5 | 0; let x = Math.imul(seed ^ seed >>> 15, 1 | seed); x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x; return ((x ^ x >>> 14) >>> 0) / 4294967296 }
  const words = 'the a report budget Team team plan review of and 2024 costs, rising. (draft) naïve 東京 it’s end'.split(' ')
  function generator(next: () => number) {
    const pick = <T,>(l: T[]): T => l[Math.floor(next() * l.length)], chance = (n: number) => next() < n
    const inline = (): PMNode[] => {
      const out: PMNode[] = []
      for (let n = Math.floor(next() * 14); n > 0; n--) {
        const marks = [chance(.15) ? bold : null, chance(.1) ? italic : null, chance(.04) ? schema.marks.link.create({ href: pick(['https://x.example', 'https://y.example']) }) : null].filter((m): m is Mark => m !== null)
        out.push(t(pick(words) + (chance(.9) ? ' ' : ''), ...marks))
        if (chance(.04)) out.push(schema.nodes.tab.create()); if (chance(.03)) out.push(schema.nodes.hard_break.create())
        if (chance(.03)) out.push(image.create({ src: 'data:image/png;base64,AA==', alt: pick(words) })); if (chance(.03)) out.push(footnote.create({ content: [p(pick(words) + ' ' + pick(words)).toJSON() as BlockJSON] }))
        if (chance(.02)) out.push(schema.nodes.field.create({ fieldType: 'DATE', instruction: 'DATE', result: pick(words) }))
      }
      return out
    }
    const para = () => p(inline(), { styleId: pick(['Normal', 'Normal', 'Heading1', 'Quote']), align: pick([null, null, 'center']), numId: pick([null, null, null, 'bullet', 'decimal']) })
    const tbl = (cols = 1 + Math.floor(next() * 3)) => table.create(null, Array.from({ length: 1 + Math.floor(next() * 4) }, () => table_row.create({ header: chance(.2) }, Array.from({ length: cols }, () => table_cell.create(null, chance(.1) ? [para(), para()] : [para()])))))
    const block = (): PMNode => chance(.1) ? tbl() : chance(.05) ? page_break.create() : chance(.05) ? horizontal_rule.create() : para()
    const editPara = (n: PMNode): PMNode => {
      const kids: PMNode[] = []; n.forEach(c => { if (chance(.1)) return; if (chance(.1)) kids.push(...inline().slice(0, 2)); kids.push(c.isText && chance(.1) ? c.mark(bold.isInSet(c.marks) ? bold.removeFromSet(c.marks) : bold.addToSet(c.marks)) : c) })
      return n.type.create({ ...n.attrs, ...(chance(.1) ? { align: pick([null, 'right']) } : {}) }, kids)
    }
    const edit = (n: PMNode): PMNode[] => {
      if (chance(.08)) return []
      if (chance(.08)) return [block(), n]
      if (n.type.name === 'paragraph') {
        if (chance(.08) && n.content.size > 2) { const cut = 1 + Math.floor(next() * (n.content.size - 1)); return [n.cut(0, cut), n.cut(cut)] }
        return chance(.4) ? [editPara(n)] : [n]
      }
      if (n.type.name === 'table' && chance(.6)) {
        const rows: PMNode[] = [], cols = n.child(0).childCount
        n.forEach(r => { if (chance(.15)) return; if (chance(.15)) rows.push(table_row.create(null, Array.from({ length: cols }, () => table_cell.create(null, [para()])))); const cells: PMNode[] = []; r.forEach(c => { const content: PMNode[] = []; c.forEach(x => { content.push(x.type.name === 'paragraph' && chance(.3) ? editPara(x) : x) }); cells.push(c.type.create(c.attrs, content)) }); rows.push(r.type.create(r.attrs, cells)) })
        return rows.length ? [n.type.create(n.attrs, rows)] : []
      }
      return [n]
    }
    return { block, edit, chance }
  }
  const normalDoc = (blocks: PMNode[]) => createDocument(blocks.length ? blocks : [p('')])
  it('accept all gives the revised document and reject all the original (random edits)', () => {
    for (let seed = 1; seed <= 400; seed++) {
      const g = generator(random(seed)), blocks = Array.from({ length: 1 + seed % 14 }, g.block), edited = blocks.flatMap(g.edit)
      try { check(normalDoc(blocks), normalDoc(edited)) } catch (e) { throw new Error(`seed ${seed}: ${(e as Error).message}`, { cause: e }) }
    }
  }, 60000)
  it('holds for unrelated documents, sections and per-character marking', () => {
    for (let seed = 1; seed <= 150; seed++) {
      const g = generator(random(seed * 7919)), many = (n: number) => Array.from({ length: n }, g.block)
      const sections = () => docType.create(createDocument().attrs, Array.from({ length: 1 + seed % 3 }, () => section.create(defaultSectionAttrs(), many(1 + seed % 4))))
      const a = sections(), b = sections(), { doc } = compareDocuments(a, b, { level: seed % 2 ? 'word' : 'character' })
      try { expect(normal(resolve(doc, true))).toEqual(normal(b)); expect(normal(resolve(doc, false), false)).toEqual(normal(a, false)) } catch (e) { throw new Error(`seed ${seed}: ${(e as Error).message}`, { cause: e }) }
    }
  }, 60000)

  it('compares a 100-page document in a few seconds', () => {
    const next = random(42), vocabulary = Array.from({ length: 3000 }, (_, i) => 'word' + i.toString(36)), sentence = (n: number) => Array.from({ length: n }, () => vocabulary[Math.floor(next() ** 2 * 3000)]).join(' ') + '.'
    const lines = Array.from({ length: 1400 }, () => sentence(15 + Math.floor(next() * 50)))
    const light = lines.flatMap((l, i) => i % 17 === 0 ? [] : i % 11 === 0 ? [l, sentence(20)] : i % 3 === 0 ? [l.replace(/ \S+/, ' changed').replace(/\S+\.$/, 'finish.')] : [l])
    const heavy = lines.map(l => l.replace(/ (\S+) (\S+)/, ' edit $2 more'))
    const a = documentFromText(lines.join('\n'))
    for (const other of [light, heavy]) {
      const b = documentFromText(other.join('\n')), start = performance.now(), { doc } = compareDocuments(a, b), ms = performance.now() - start
      expect(ms).toBeLessThan(5000)
      expect(plainText(resolve(doc, true))).toBe(plainText(b)); expect(plainText(resolve(doc, false))).toBe(plainText(a))
    }
  }, 60000)

  it('survives a .docx round trip', async () => {
    const a = createDocument([p('Title here', { styleId: 'Heading1' }), p('First sentence stays here. Second sentence moves down.'), page_break.create(), p('The quick brown fox jumps.'), grid([['a', 'b'], ['one two', 'd']]), p('Deleted closing paragraph with words')])
    const b = createDocument([p('Title here', { styleId: 'Heading2' }), p('First sentence stays here.'), p('Second sentence moves down.'), p('The quick red fox jumps.'), grid([['a', 'b'], ['new row', 'x'], ['one two', 'd']]), horizontal_rule.create(), p('End of it')])
    const back = await importDocument(await exportDocx(compareDocuments(a, b).doc), 'docx')
    expect(plainText(resolve(back, true))).toBe(plainText(b)); expect(plainText(resolve(back, false))).toBe(plainText(a))
    const kinds = (d: PMNode) => { const out: string[] = []; d.child(0).forEach(n => { out.push(n.type.name) }); return out }
    expect(kinds(resolve(back, true))).toEqual(kinds(b)); expect(kinds(resolve(back, false))).toEqual(kinds(a))
  })
})

describe('combineDocuments', () => {
  const edit = (text: string, who: string, change: (s: EditorState) => EditorState): PMNode => {
    let s = createEditorState(documentFromText(text)); toggleTrackChanges(s, tr => { s = s.apply(tr) }); setTrackChangesAuthor(who); s = change(s); setTrackChangesAuthor('User'); return s.doc
  }
  const base = 'The quick brown fox.\nSecond paragraph stays.\nThird one ends.'
  const ann = edit(base, 'Ann', s => s.apply(s.tr.insertText('very ', 6))), bob = edit(base, 'Bob', s => { const e = s.doc.content.size - 3; let n = s.apply(s.tr.delete(12, 18)); n = n.apply(n.tr.insertText(' soon', e)); return n })
  it('keeps both reviewers’ changes on the shared base', () => {
    const { doc } = combineDocuments(ann, bob, { author: 'Combined' })
    expect(new Set(listChanges(doc).map(c => c.author))).toEqual(new Set(['Ann', 'Bob']))
    expect(plainText(resolve(doc, false))).toBe(base)
    expect(plainText(resolve(doc, true))).toBe('The very quick fox.\nSecond paragraph stays.\nThird one ends soon.')
  })
  it('keeps tracked splits and new paragraphs, and lists a shared edit once', () => {
    const split = edit(base, 'Ann', s => s.apply(s.tr.split(12))), added = edit(base, 'Bob', s => s.apply(s.tr.insert(1, p('Brand new opening'))))
    const { doc } = combineDocuments(split, added)
    expect(plainText(resolve(doc, false))).toBe(base); expect(plainText(resolve(doc, true))).toBe('Brand new opening\nThe quick \nbrown fox.\nSecond paragraph stays.\nThird one ends.')
    const twice = combineDocuments(ann, ann).doc; expect(plainText(resolve(twice, true))).toBe(plainText(resolve(ann, true))); expect(plainText(resolve(twice, false))).toBe(base)
  })
  it('attributes untracked differences to the label', () => {
    const { doc } = combineDocuments(ann, documentFromText(base.replace('stays', 'goes')), { author: 'Combined' })
    expect(new Set(listChanges(doc).map(c => c.author))).toEqual(new Set(['Ann', 'Combined'])); expect(plainText(resolve(doc, false))).toBe(base)
  })
})
void acceptChange
