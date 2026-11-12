import { describe, expect, it } from 'vitest'
import { EditorState, TextSelection } from 'prosemirror-state'
import { createDocument, documentStats } from '@core/model/document'
import { schema } from '@core/model/schema'
import * as core from '@core/commands'
import { commentThreads } from './commentThreads'
import { stableOutline } from './NavigationPane'
import { wordCount } from '@renderer/statusbar/StatusBar'
import { stableDocAttrs } from '@renderer/toolbar/commandState'

const para = (text: string, attrs: Record<string, unknown> | null = null) => schema.nodes.paragraph.create(attrs, text ? schema.text(text) : undefined)
const at = (state: EditorState, text: string) => {
  let pos = -1
  state.doc.descendants((n, p) => { if (pos < 0 && n.isText && n.text!.includes(text)) pos = p + n.text!.indexOf(text); return pos < 0 })
  return pos
}
const typeAt = (state: EditorState, pos: number, text: string) => state.apply(state.tr.insertText(text, pos))

describe('selector-safe snapshots', () => {
  it('wordCount matches documentStats and reuses unchanged paragraphs', () => {
    const doc = createDocument([para('One two three'), para('four — five–six'), para(''), schema.nodes.paragraph.create(null, [schema.text('del', [schema.marks.deletion.create({ id: 'r1', author: 'a', date: '' })]), schema.text(' kept')])])
    expect(wordCount(doc)).toBe(documentStats(doc).words)
    let state = EditorState.create({ doc })
    state = typeAt(state, at(state, 'three') + 5, ' more words')
    expect(wordCount(state.doc)).toBe(documentStats(state.doc).words)
  })

  it('comment threads equal listComments and keep their identity across unrelated typing', () => {
    let state = EditorState.create({ doc: createDocument([para('alpha beta gamma'), para('delta epsilon')]) })
    state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, at(state, 'beta'), at(state, 'beta') + 4)))
    core.addComment('First', 'Ann')(state, tr => { state = state.apply(tr) })
    state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, at(state, 'delta'), at(state, 'delta') + 5)))
    core.addComment('Second', 'Bo')(state, tr => { state = state.apply(tr) })
    const first = commentThreads(state.doc)
    expect(first.map(t => ({ ...t }))).toEqual(core.listComments(state.doc))
    // Typing after the last comment changes no thread: same array (no re-render).
    state = typeAt(state, at(state, 'epsilon') + 7, '!!')
    expect(commentThreads(state.doc)).toBe(first)
    // Typing before a comment moves it: a new snapshot.
    state = typeAt(state, at(state, 'alpha'), 'x')
    expect(commentThreads(state.doc)).not.toBe(first)
    expect(commentThreads(state.doc).map(t => ({ ...t }))).toEqual(core.listComments(state.doc))
    expect(commentThreads(createDocument([para('none')]))).toEqual([])
  })

  it('outline and doc attrs are stable while headings and attrs are unchanged', () => {
    let state = EditorState.create({ doc: createDocument([para('Intro', { styleId: 'Heading1' }), para('body text')]) })
    const outline = stableOutline(state.doc)
    const attrs = stableDocAttrs(state.doc)
    state = typeAt(state, at(state, 'body') + 9, ' and more')
    expect(stableOutline(state.doc)).toBe(outline)
    expect(stableDocAttrs(state.doc)).toBe(attrs)
    state = typeAt(state, at(state, 'Intro') + 5, 'duction')
    expect(stableOutline(state.doc)).not.toBe(outline)
    expect(stableOutline(state.doc)[0].text).toBe('Introduction')
  })
})
