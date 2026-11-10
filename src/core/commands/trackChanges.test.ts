import { describe, expect, it } from 'vitest'
import { undo, redo, closeHistory } from 'prosemirror-history'
import { at, run, setup } from './testHelpers'
import { acceptAllChanges, rejectAllChanges, listChanges, toggleTrackChanges, setTrackChangesAuthor, acceptChange, rejectChange, acceptChangesInSelection } from './trackChanges'
import { insertText } from './insert'
import { plainText } from '../model/document'
describe('track changes', () => {
  it('tracks typing and paste and undo/redo without re-tracking history', () => {
    let s = run(at(setup('hello'), 7), toggleTrackChanges)
    s = s.apply(closeHistory(s.tr)); s = run(s, insertText(' new\npaste'))
    expect(listChanges(s.doc).map(c => c.text).join('')).toBe(' newpaste')
    expect(plainText(s.doc)).toBe('hello new\npaste')
    s = run(s, undo); expect(plainText(s.doc)).toBe('hello'); expect(listChanges(s.doc)).toEqual([])
    s = run(s, redo); expect(listChanges(s.doc).filter(c => c.kind === 'insertion')).toHaveLength(2)
    expect(listChanges(s.doc).some(c => c.kind === 'paragraph_insert')).toBe(true)
  })
  it('retains deleted text across marked runs and paragraphs; accept/reject are not revisions', () => {
    let s = run(at(setup('hello\nworld'), 4, 12), toggleTrackChanges)
    s = run(s, insertText('X'))
    expect(listChanges(s.doc).filter(c => c.kind === 'deletion').map(c => c.text).join('')).toBe('llowor')
    expect(listChanges(s.doc).some(c => c.kind === 'insertion' && c.text === 'X')).toBe(true)
    s = run(s, rejectAllChanges); expect(plainText(s.doc)).toBe('hello\nworld'); expect(listChanges(s.doc)).toEqual([])
  })
  it('deleting own insertion removes it, another author deletion is retained', () => {
    setTrackChangesAuthor('Ada')
    let s = run(at(setup('a'), 3), toggleTrackChanges); s = run(s, insertText('bc'))
    s = s.apply(s.tr.delete(3, 4)); expect(s.doc.textContent).toBe('ac'); expect(listChanges(s.doc).map(c => c.text)).toEqual(['c'])
    setTrackChangesAuthor('Lin'); s = s.apply(s.tr.delete(3, 4))
    expect(listChanges(s.doc)).toMatchObject([{ kind: 'deletion', author: 'Lin', text: 'c' }])
    s = run(s, acceptAllChanges); expect(s.doc.textContent).toBe('a')
    setTrackChangesAuthor('User')
  })
  it('single revision decisions and system/import bypass', () => {
    let s = run(at(setup('abc'), 3), toggleTrackChanges)
    s = s.apply(s.tr.insertText('X').setMeta('quill:origin', 'import')); expect(listChanges(s.doc)).toEqual([])
    s = run(s, insertText('Y')); let id = listChanges(s.doc)[0].id
    s = run(s, acceptChange(id)); expect(listChanges(s.doc)).toEqual([])
    s = s.apply(s.tr.delete(2, 3)); id = listChanges(s.doc)[0].id
    s = run(s, rejectChange(id)); expect(s.doc.textContent).toContain('a')
  })
  it('maps multi-step deletes and replacements without losing retained text', () => {
    let s = run(setup('abcdefgh'), toggleTrackChanges)
    s = s.apply(s.tr.insertText('X', 3, 5).insertText('Y', 6, 7))
    expect(listChanges(s.doc).filter(c => c.kind === 'deletion').map(c => c.text).join('')).toBe('bcf')
    s = run(s, rejectAllChanges); expect(s.doc.textContent).toBe('abcdefgh')
  })
  it('accepts only the intersecting part of a selected insertion and can reject the rest', () => {
    let s = run(setup(''), toggleTrackChanges); s = run(s, insertText('abcdef'))
    s = run(at(s, 4, 6), acceptChangesInSelection)
    expect(listChanges(s.doc).map(c => c.text)).toEqual(['ab', 'ef'])
    s = run(s, rejectAllChanges); expect(s.doc.textContent).toBe('cd')
  })
  it('does not re-delete an already deleted run or lose the surrounding visible text', () => {
    let s = run(setup('abcdef'), toggleTrackChanges)
    s = s.apply(s.tr.delete(3, 5)); s = s.apply(s.tr.delete(2, 7))
    expect(s.doc.textContent).toBe('abcdef')
    s = run(s, rejectAllChanges); expect(s.doc.textContent).toBe('abcdef')
  })
})

