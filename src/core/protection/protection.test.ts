import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { sha512 } from './sha512'
import { redo, undo } from 'prosemirror-history'
import type { Command, EditorState } from 'prosemirror-state'
import { createDocument, docAttrs } from '../model/document'
import { createEditorState } from '../model/state'
import { schema, type DocProtection } from '../model/schema'
import * as c from '../commands'
import { at, setup } from '../commands/testHelpers'
import { activeRestriction, editAnyway, hashPassword, legacyKey, onProtectionBlocked, setMarkedFinal, setReadOnlyRecommended, startProtection, stopProtection, verifyPassword } from './index'

const apply = (s: EditorState, cmd: Command): EditorState => { let next = s; cmd(s, tr => { next = s.apply(tr) }); return next }
const blocked = (s: EditorState, cmd: Command): string | null => { let message: string | null = null; onProtectionBlocked(m => { message = m }); const next = apply(s, cmd); onProtectionBlocked(null); if (message) expect(next.doc.eq(s.doc)).toBe(true); return message }
const form = () => createEditorState(createDocument([schema.nodes.paragraph.create({}, [schema.text('Name: '), c.createControl('text', { title: 'Name' }), c.createControl('checkbox'), c.createControl('text', { title: 'Fixed', value: 'x', contentLocked: true, locked: true })])]))
const protect = (s: EditorState, mode: DocProtection['mode']) => apply(s, startProtection({ mode }))

describe('restricted editing', () => {
  it('blocks every change in a read-only document, including undo of earlier edits', () => {
    const s = protect(apply(at(setup(), 2), c.insertText('X')), 'readOnly')
    expect(activeRestriction(s)).toBe('readOnly')
    for (const cmd of [c.insertText('no'), c.setParagraphAttrs({ align: 'center' }), c.insertTable(2, 2), undo, c.setSettings({ protection: null })]) expect(blocked(s, cmd)).toMatch(/only read it/)
    expect(blocked(s, c.updateFields())).toBeNull()
    expect(activeRestriction(apply(s, stopProtection))).toBeNull()
  })
  it('allows only comments, or only tracked changes', () => {
    const s = protect(at(setup(), 2, 7), 'comments')
    expect(blocked(s, c.addComment('Hi', 'Me'))).toBeNull(); expect(docAttrs(apply(s, c.addComment('Hi', 'Me')).doc).comments).toHaveLength(1)
    expect(blocked(s, c.insertText('no'))).toMatch(/only add comments/)
    const t = protect(at(setup(), 2, 7), 'trackedChanges'), edited = apply(t, c.insertText('New'))
    expect(docAttrs(t.doc).settings.trackChanges).toBe(true)
    expect(c.listChanges(edited.doc).map(x => x.kind).sort()).toEqual(['deletion', 'insertion'])
    for (const cmd of [c.toggleTrackChanges, c.acceptAllChanges]) expect(blocked(edited, cmd as Command)).toMatch(/all changes are tracked/)
    expect(blocked(edited, undo)).toBeNull()
  })
  it('lets forms be filled in and nothing else', () => {
    const s = protect(form(), 'forms'), [name, check, fixed] = c.listControls(s.doc)
    let filled = apply(s, c.fillControl(name.pos, 'Ada')); filled = apply(filled, c.fillControl(check.pos, true))
    expect(c.listControls(filled.doc).map(x => x.text)).toEqual(['Ada', '☒', 'x'])
    expect(c.listControls(apply(filled, undo).doc)[1].text).toBe('☐')
    for (const cmd of [c.insertText('no'), c.setControlProperties(name.pos, { title: 'Other' }), c.setSettings({ trackChanges: true })]) expect(blocked(s, cmd)).toMatch(/only fill in its forms/)
    expect(() => c.fillControl(fixed.pos, 'y')(s, () => undefined)).toThrow(/locked/)
    const tracked = protect(apply(form(), c.toggleTrackChanges as Command), 'forms'), done = apply(tracked, c.fillControl(name.pos, 'Ada'))
    expect(c.listControls(done.doc)[0].text).toBe('Ada'); expect(c.listChanges(done.doc)).toHaveLength(0)
  })
  it('keeps locked controls in an open document', () => {
    const s = form(), [, , fixed] = c.listControls(s.doc)
    expect(blocked(at(s, 2, fixed.pos + 1), c.insertText(''))).toMatch(/"Fixed" is locked/)
    expect(blocked(at(s, 2, 4), c.insertText('ok'))).toBeNull()
  })
  it('opens a recommended document read-only until Edit Anyway, and unmarks a final one', () => {
    const own = apply(setup(), setReadOnlyRecommended(true))
    expect(activeRestriction(own)).toBeNull()
    const opened = createEditorState(own.doc)
    expect(blocked(opened, c.insertText('no'))).toMatch(/read-only/)
    const editing = apply(opened, editAnyway)
    expect(blocked(editing, c.insertText('ok'))).toBeNull(); expect(docAttrs(editing.doc).settings.readOnlyRecommended).toBe(true)
    const final = apply(setup(), setMarkedFinal(true))
    expect(blocked(final, c.insertText('no'))).toMatch(/marked as final/)
    expect(docAttrs(apply(final, editAnyway).doc).settings.markedFinal).toBe(false)
  })
})

describe('passwords', () => {
  it('hashes like SHA-512', () => {
    for (const n of [0, 3, 68, 111, 112, 127, 128, 300]) { const b = new Uint8Array(n).map((_, i) => i * 7 + n); expect(Buffer.from(sha512(b)).toString('hex')).toBe(createHash('sha512').update(b).digest('hex')) }
  })
  it('computes the legacy key', () => {
    expect(legacyKey('')).toBe('00000000')
    expect(legacyKey('abcdefghijklmnopqrstuvwxyz')).toBe(legacyKey('abcdefghijklmno'))
  })
  it('accepts a password set by Word 16 and its own', async () => {
    const word: DocProtection = { mode: 'readOnly', algorithm: 'SHA-512', spinCount: 100000, hash: 'hYXXfZsE9XoC8Op9D8vJka2Wile59OYRckM5fIuRRcLkSGRyM1GsbrHPh33jT5EO4QGOyJoDcJiUiOA9zVXmDA==', salt: 'YDpEor1z79nzE4OonP+80g==' }
    expect(await verifyPassword('Secret1', word)).toBe(true)
    expect(await verifyPassword('secret1', word)).toBe(false)
    const own: DocProtection = { mode: 'forms', ...await hashPassword('é pass') }
    expect(await verifyPassword('é pass', own)).toBe(true)
    expect(await hashPassword('')).toEqual({})
  }, 60_000)
})
describe('undo and protection', () => {
  it('can undo adding a locked control', () => {
    const before = at(setup('Name'), 2), s = apply(before, c.insertInline(c.createControl('text', { title: 'Fixed', locked: true })))
    expect(s.doc.eq(before.doc)).toBe(false); expect(blocked(s, undo)).toBeNull(); expect(apply(s, undo).doc.eq(before.doc)).toBe(true)
  })
  it('does not bring protection back by undoing another setting', () => {
    let s = protect(setup('Text'), 'trackedChanges')
    s = apply(s, c.setSettings({ pageColor: '#ffeecc' })); s = apply(s, stopProtection); s = apply(s, setMarkedFinal(true)); s = apply(s, setMarkedFinal(false))
    s = apply(s, undo); expect(docAttrs(s.doc).settings.pageColor ?? null).toBeNull(); expect(activeRestriction(s)).toBeNull()
    s = apply(s, redo); expect(docAttrs(s.doc).settings.pageColor).toBe('#ffeecc'); expect(activeRestriction(s)).toBeNull()
  })
})
