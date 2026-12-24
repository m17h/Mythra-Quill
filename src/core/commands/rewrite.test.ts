import { describe, expect, it } from 'vitest'
import type { EditorState } from 'prosemirror-state'
import type { Mark, Node as PMNode } from 'prosemirror-model'
import { schema } from '../model/schema'
import { createDocument, plainText } from '../model/document'
import { createEditorState, ORIGIN } from '../model/state'
import { acceptAllChanges, listChanges, rejectAllChanges, toggleTrackChanges } from './trackChanges'
import { markdownBlocks, readPassage, replaceParagraphs, rewriteDiff, rewritePassage, wholeParagraphs, insertBelow, matchSurroundings, plainParagraphs } from './rewrite'

const { paragraph, table, table_row, table_cell, footnote, image, hard_break } = schema.nodes
const t = (s: string, ...m: Mark[]) => schema.text(s, m), p = (...c: (string | PMNode)[]) => paragraph.create(null, c.map(x => typeof x === 'string' ? t(x) : x))
const bold = schema.marks.bold.create(), comment = schema.marks.comment.create({ id: 'c1' }), link = schema.marks.link.create({ href: 'https://a.example' })
const open = (...blocks: PMNode[]) => createEditorState(createDocument(blocks))
const all = (s: EditorState): [number, number] => [1, s.doc.content.size - 1]
const rewrite = (s: EditorState, text: string, range = all(s)): EditorState => { const tr = s.tr; rewritePassage(tr, ...range, text); const next = s.apply(tr.setMeta(ORIGIN, 'claude')); next.doc.check(); return next }
const track = (s: EditorState) => { toggleTrackChanges(s, tr => { s = s.apply(tr) }); return s }
const decide = (s: EditorState, accept: boolean) => { (accept ? acceptAllChanges : rejectAllChanges)(s, tr => { s = s.apply(tr) }); return s }

describe('rewritePassage', () => {
  it('keeps formatting, links, comments, notes and pictures of unchanged text', () => {
    const s = open(p('This are a ', t('very important', bold), ' point', footnote.create({ content: [] }), ', see ', t('the site', link), image.create({ src: 'x' }), t(' for more', comment), '.'))
    expect(readPassage(s.doc, ...all(s))).toMatchObject({ text: 'This are a very important point⟦1⟧, see the site⟦2⟧ for more.', objects: ['footnote reference', 'picture'] })
    const next = rewrite(s, 'This is a very vital point⟦1⟧, see the site⟦2⟧ for more.'), para = next.doc.child(0).child(0)
    expect(para.textContent).toBe('This is a very vital point, see the site for more.')
    const marks = (text: string) => { let m: string[] = []; para.forEach(n => { if (n.text?.includes(text)) m = n.marks.map(x => x.type.name) }); return m }
    expect(marks('vital')).toEqual(['bold']); expect(marks('the site')).toEqual(['link']); expect(marks('for more')).toEqual(['comment'])
    let objects = 0; para.forEach(n => { if (!n.isText) objects++ }); expect(objects).toBe(2)
  })
  it('keeps objects whose marker is missing, and ignores invented markers', () => {
    const next = rewrite(open(p('One', image.create({ src: 'x' }), ' two', hard_break.create(), 'three')), 'One 2 ⟦7⟧↵three'); let kinds = ''; next.doc.child(0).child(0).forEach(n => { kinds += n.type.name + ' ' })
    expect(kinds).toContain('image'); expect(kinds).toContain('hard_break'); expect(next.doc.textContent).not.toContain('⟦')
  })
  it('splits and joins paragraphs', () => {
    expect(plainText(rewrite(open(p('First part. Second part.')), 'First part.\nSecond part, longer.').doc)).toBe('First part.\nSecond part, longer.')
    expect(plainText(rewrite(open(p('One thing here.'), p('Another thing there.')), 'One thing here. Another thing there.').doc)).toBe('One thing here. Another thing there.')
    expect(plainText(rewrite(open(p('Alpha beta'), p(), p('Gamma delta')), 'Alpha beta\nNew middle line\nAnd one more\nGamma delta').doc)).toBe('Alpha beta\nNew middle line\nAnd one more\nGamma delta')
  })
  it('works in part of a paragraph and across table cells', () => {
    expect(plainText(rewrite(open(p('Keep this. Change that thing. Keep end.')), 'Alter that object.', [12, 32]).doc)).toContain('Keep this. ')
    const grid = () => open(p('Top'), table.create(null, [table_row.create(null, [table_cell.create(null, [p('cell one')]), table_cell.create(null, [p('cell two')])])]), p('End'))
    expect(plainText(rewrite(grid(), 'Top\ncell 1\ncell two!\nEnd').doc)).toBe('Top\ncell 1\ncell two!\nEnd')
    expect(() => rewrite(grid(), 'Something else entirely')).toThrow('crosses a table')
  })
  it('leaves a word alone when formatting or a comment starts inside it', () => {
    const s = track(open(p('We w', t('ill spend less on tr', comment), 'avel, much more on ', t('tr', bold), 'aining.'))), next = rewrite(s, 'We will spend less on travel, more on training.')
    expect(listChanges(next.doc)).toHaveLength(1); expect(plainText(decide(next, true).doc)).toBe('We will spend less on travel, more on training.')
  })
  it('drafted text takes on the look of the body text around it, and headings keep theirs', () => {
    const size = schema.marks.font_size.create({ size: 9 }), body = paragraph.create({ align: 'justify' }, [t('Body in small print.', size)]), s = open(body, p()), at = s.doc.content.size - 2
    const [head, text] = matchSurroundings(s.doc, at, markdownBlocks(s.tr, '# Title\n\nNew **text**.'))
    expect(text.attrs.align).toBe('justify'); text.forEach(n => expect(size.isInSet(n.marks)).toBe(true)); expect(text.child(1).marks.map(m => m.type.name)).toContain('bold')
    expect(head.attrs.styleId).toBe('Heading1'); expect(head.attrs.align).not.toBe('justify'); head.forEach(n => expect(n.marks).toHaveLength(0))
  })
  it('records only the real changes as Claude’s tracked changes', () => {
    const before = 'The report are finished and ready.\nSend it tomorrow please.', after = 'The report is finished and ready.\nPlease send it tomorrow.\nThanks a lot.'
    const s = track(open(...before.split('\n').map(x => p(x)))), next = rewrite(s, after), changes = listChanges(next.doc)
    expect(new Set(changes.map(c => c.author))).toEqual(new Set(['Claude'])); expect(changes.some(c => c.text.includes('finished'))).toBe(false)
    expect(plainText(decide(next, true).doc)).toBe(after); expect(plainText(decide(next, false).doc)).toBe(before)
  })
  it('gives the result for random rewrites, tracked or not', () => {
    let seed = 5; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647, words = 'one two three four, five. six'.split(' ')
    const line = () => Array.from({ length: 1 + Math.floor(rnd() * 8) }, () => words[Math.floor(rnd() * words.length)]).join(' ')
    for (let i = 0; i < 300; i++) {
      const a = Array.from({ length: 1 + Math.floor(rnd() * 4) }, line).join('\n'), b = rnd() < .5 ? Array.from({ length: 1 + Math.floor(rnd() * 4) }, line).join('\n') : a.split('\n').map(l => rnd() < .5 ? l.replace(/\w+/, 'new') : l).filter((_, k) => !k || rnd() < .9).join('\n')
      expect(plainText(rewrite(open(...a.split('\n').map(x => p(x))), b).doc)).toBe(b)
      const tracked = rewrite(track(open(...a.split('\n').map(x => p(x)))), b)
      expect(plainText(decide(tracked, true).doc)).toBe(b); expect(plainText(decide(tracked, false).doc)).toBe(a)
    }
  })
  it('previews the difference', () => { expect(rewriteDiff('a big dog', 'a small dog')).toEqual([{ type: 'same', text: 'a ' }, { type: 'remove', text: 'big' }, { type: 'add', text: 'small' }, { type: 'same', text: ' dog' }]) })
  it('turns Markdown into real lists and tables, without pictures or unsafe links', () => {
    const s = open(p('apples and pears'), p('after')), tr = s.tr, blocks = markdownBlocks(tr, '- apples\n- pears\n\n1. x\n\n[a](javascript:alert(1)) ![pic](https://t.example/x.png)')
    expect(blocks[0].attrs.numId).toBe('bullet'); expect(blocks[2].attrs.numId).toMatch(/^num/)
    replaceParagraphs(tr, 2, 4, blocks); const doc = s.apply(tr).doc; doc.check()
    expect(plainText(doc)).toContain('apples\npears'); let unsafe = false; doc.descendants(n => { if (n.type.name === 'image' || n.marks.some(m => m.type.name === 'link')) unsafe = true }); expect(unsafe).toBe(false)
    expect(wholeParagraphs(s.doc, 4, 5)).toEqual({ from: 2, to: 18 })
  })
  it('inserts below in the same style', () => {
    const s = open(paragraph.create({ align: 'center' }, t('x')), p('y')), tr = s.tr; insertBelow(tr, 2, plainParagraphs(tr.doc, 2, 'new\nlines')); const doc = s.apply(tr).doc
    expect(plainText(doc)).toBe('x\nnew\nlines\ny'); expect(doc.child(0).child(1).attrs.align).toBe('center')
  })
})
