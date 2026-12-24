// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { EditorState } from 'prosemirror-state'
import { documentFromText } from '@core/model/document'
import { schema } from '@core/model/schema'
import { pickVoice, sentencesOf, speakable } from './readAloud'

const para = (...c: Parameters<typeof schema.nodes.paragraph.create>[1][]) => schema.nodes.paragraph.create(null, c.flat() as never)
function docOf(...paras: ReturnType<typeof para>[]): EditorState {
  const state = EditorState.create({ schema, doc: documentFromText('') })
  return state.apply(state.tr.replaceWith(1, state.doc.content.size - 1, paras))
}
const voice = (name: string, lang: string, isDefault = false) => ({ name, voiceURI: name, lang, default: isDefault, localService: true }) as SpeechSynthesisVoice

describe('read aloud', () => {
  it('reads sentences without deleted text', () => {
    const state = docOf(para(schema.text('One two. '), schema.text('gone ', [schema.marks.deletion.create()]), schema.text('Three four.')))
    expect(sentencesOf(state, 1).map(s => s.text.trim())).toEqual(['One two.', 'Three four.'])
  })
  it('skips empty paragraphs in both directions', () => {
    const state = docOf(para(schema.text('First.')), para(), para(schema.text('***')), para(schema.text('Last.')))
    const last = speakable(state, 1, 1)!
    expect(state.doc.nodeAt(last)!.textContent).toBe('Last.')
    expect(speakable(state, last, -1)).toBe(1)
    expect(speakable(state, last, 1)).toBeNull()
  })
  it('matches the voice to the language', () => {
    const voices = [voice('US', 'en-US', true), voice('UK', 'en-GB'), voice('FR', 'fr_FR')]
    expect(pickVoice(voices, 'en-GB', '')?.name).toBe('UK')
    expect(pickVoice(voices, 'en-AU', '')?.name).toBe('US')
    expect(pickVoice(voices, 'fr-CA', 'US')?.name).toBe('FR')
    expect(pickVoice(voices, 'en-GB', 'US')?.name).toBe('US')
    expect(pickVoice(voices, 'de-DE', '')).toBeNull()
  })
})
