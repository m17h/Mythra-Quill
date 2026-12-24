// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { EditorView } from 'prosemirror-view'
import { TextSelection, type EditorState } from 'prosemirror-state'
import { undo } from 'prosemirror-history'
import { createEditorState } from '@core/model/state'
import { docAttrs, documentFromText, plainText } from '@core/model/document'
import { setProofing, toggleTrackChanges, listChanges } from '@core/commands'
import { DEFAULT_AUTOCORRECT } from '@core/proofing/autocorrect'
import { useSettings } from '../state/settings'
import { autoCorrectPlugin } from './autocorrect'
import { editingKeymaps } from './keymap'

let view: EditorView
function open(text = ''): void {
  const state = createEditorState(documentFromText(text), [autoCorrectPlugin(), ...editingKeymaps()])
  view = new EditorView(document.createElement('div'), { state })
  view.dispatch(view.state.tr.setSelection(TextSelection.atEnd(view.state.doc)))
}
/** What the browser would do: offer the key to the plugins, then insert the character. */
function type(keys: string): void {
  for (const ch of keys) {
    const key = ch === '\n' ? 'Enter' : ch === '\t' ? 'Tab' : null
    if (key) { const e = new KeyboardEvent('keydown', { key }); view.someProp('handleKeyDown', f => f(view, e)); continue }
    const { from, to } = view.state.selection, deflt = () => view.state.tr.insertText(ch, from, to)
    if (!view.someProp('handleTextInput', f => f(view, from, to, ch, deflt))) view.dispatch(deflt())
  }
}
const run = (cmd: (s: EditorState, d: EditorView['dispatch']) => boolean) => cmd(view.state, tr => view.dispatch(tr))
const text = () => plainText(view.state.doc)
const lastPara = () => view.state.selection.$from.parent

describe('AutoCorrect in the editor', () => {
  beforeEach(() => { useSettings.setState({ autoCorrect: DEFAULT_AUTOCORRECT }); open() })
  it('undoes only the correction, then the typing', () => {
    type('I like teh ')
    expect(text()).toBe('I like the ')
    run(undo); expect(text()).toBe('I like teh ')
    type('cat'); expect(text()).toBe('I like teh cat')
    run(undo); expect(text()).toBe('I like teh ')
  })
  it('corrects on Enter and leaves the caret in the new paragraph', () => {
    type('see teh\nnext ')
    expect(text()).toBe('See the\nNext '); expect(lastPara().textContent).toBe('Next ')
    open(); type('We saw teh\n'); run(undo); expect(text()).toBe('We saw teh\n')
  })
  it('corrects before Tab', () => { type('We saw teh\t'); expect(text()).toBe('We saw the\t') })
  it('starts and continues lists, and undo gives the marker back', () => {
    type('a) one\n')
    const def = docAttrs(view.state.doc).numbering.find(d => d.id === lastPara().attrs.numId)
    expect(def?.levels[0]).toMatchObject({ format: 'lowerLetter', text: '%1)' }); expect(text()).toBe('One\n')
    open(); type('* '); expect(lastPara().attrs.numId).toBe('bullet'); run(undo); expect(text()).toBe('* '); expect(lastPara().attrs.numId).toBeNull()
    type('x'); expect(text()).toBe('* x')
  })
  it('draws a border line', () => {
    type('---\nafter')
    const first = view.state.doc.firstChild!.firstChild!
    expect(first.content.size).toBe(0); expect(first.attrs.borders.bottom.style).toBe('single'); expect(lastPara().attrs.borders).toBeNull(); expect(text()).toBe('\nafter')
  })
  it('keeps the character after an ordinal normal', () => {
    type('The 1st of ')
    let sup = ''; view.state.doc.descendants(n => { if (n.marks.some(m => m.type.name === 'vert_align')) sup += n.text })
    expect(sup).toBe('st')
  })
  it('leaves no-proofing text and switched-off rules alone', () => {
    run(setProofing({ noProof: true })); type('teh "x" '); expect(text()).toBe('teh "x" ')
    useSettings.setState({ autoCorrect: { ...DEFAULT_AUTOCORRECT, replaceText: false, smartQuotes: false, sentences: false } })
    open(); type('teh "x" '); expect(text()).toBe('teh "x" ')
  })
  it('records nothing odd with tracked changes', () => {
    run(toggleTrackChanges); type('I like teh cat ')
    expect(text()).toBe('I like the cat '); expect(listChanges(view.state.doc).every(c => c.kind === 'insertion')).toBe(true)
  })
  it('replaces a selection with the right quote', () => {
    open('A b c'); view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 4, 5))); type('"'); expect(text()).toBe('A “ c')
  })
})
