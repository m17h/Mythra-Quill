import { describe, expect, it } from 'vitest'
import { EditorState, TextSelection } from 'prosemirror-state'
import { schema } from '../model/schema'
import { defaultDocAttrs } from '../model/document'
import { computeListLabels } from '../model/numbering'
import { pasteRtf, prefersRtf } from './pasteRtf'

const PNG = '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360606060000000050001a5f645400000000049454e44ae426082'
const HEAD = '{\\rtf1\\ansi\\ansicpg1252\\deff0{\\fonttbl{\\f0 Calibri;}{\\f3\\fcharset2 Symbol;}}{\\stylesheet{\\s0 Normal;}{\\s1\\b\\outlinelevel0 heading 1;}{\\s20\\i My Style;}}{\\*\\listtable{\\list\\listtemplateid1{\\listlevel\\levelnfc23\\levelstartat1{\\leveltext\\\'01\\u-3913 ?;}{\\levelnumbers;}\\f3\\fi-360\\li720}\\listid5}}{\\*\\listoverridetable{\\listoverride\\listid5\\listoverridecount0\\ls1}}'
const para = (text: string, attrs = {}) => schema.nodes.paragraph.create(attrs, text ? schema.text(text) : [])
const state = (blocks: ReturnType<typeof para>[], at: number) => { const doc = schema.nodes.doc.create(defaultDocAttrs(), [schema.nodes.section.create(null, blocks)]); return EditorState.create({ doc, selection: TextSelection.create(doc, at) }) }
const texts = (s: EditorState) => { const out: string[] = []; s.doc.descendants(n => { if (n.type.name === 'paragraph') out.push(n.textContent) }); return out }

describe('pasting Rich Text', () => {
  it('is used for Word, not for Excel, the browser or Quill itself', () => {
    const word = '<html xmlns:w="urn:schemas-microsoft-com:office:word"><meta name=Generator content="Microsoft Word 15">'
    expect(prefersRtf('{\\rtf1 a}', word)).toBe(true)
    expect(prefersRtf('{\\rtf1 a}', '')).toBe(true)
    expect(prefersRtf('{\\rtf1 a}', '<html xmlns:x="urn:schemas-microsoft-com:office:excel">')).toBe(false)
    expect(prefersRtf('{\\rtf1 a}', word + '<p data-pm-slice="1 1 []">')).toBe(false)
    expect(prefersRtf('', word)).toBe(false)
  })
  it('joins words into the paragraph, without its styles', () => {
    const s = state([para('Before after', { styleId: 'Quote' })], 9)
    const next = s.apply(pasteRtf(s, HEAD + '\\pard\\plain {\\b bold} words}')!)
    expect(texts(next)).toEqual(['Before bold wordsafter'])
    expect(next.doc.firstChild!.firstChild!.attrs.styleId).toBe('Quote')
  })
  it('brings lists, pictures and missing styles in one step', () => {
    const s = state([para('Top'), para('')], 7)
    const tr = pasteRtf(s, `${HEAD}\\pard\\plain\\s1 Title\\par\\pard\\plain\\ls1 One\\par\\pard\\plain\\ls1 Two {\\pict\\pngblip\\picwgoal1440\\pichgoal1440 ${PNG}}\\par\\pard\\plain\\s20 Mine\\par}`)!
    const next = s.apply(tr)
    expect(texts(next)).toEqual(['Top', 'Title', 'One', 'Two ', 'Mine', ''])
    expect(next.selection.$from.parent.childCount).toBe(0)
    expect([...computeListLabels(next.doc).values()].map(l => l.label)).toEqual(['•', '•'])
    expect(next.doc.attrs.numbering).toHaveLength(s.doc.attrs.numbering.length + 1)
    let picture = ''; next.doc.descendants(n => { if (n.type.name === 'image') picture = n.attrs.src })
    expect(picture).toMatch(/^data:image\/png;base64,/)
    const mine = next.doc.firstChild!.child(4).attrs.styleId
    expect(next.doc.attrs.styles.styles.some((d: { id: string }) => d.id === mine)).toBe(true)
    expect(next.doc.firstChild!.child(1).attrs.styleId).toBe('Heading1')
    next.doc.check()
  })
  it('replaces an empty paragraph when the last line has no paragraph mark', () => {
    const s = state([para('')], 2), next = s.apply(pasteRtf(s, HEAD + '\\pard\\plain A\\par\\pard\\plain B}')!)
    expect(texts(next)).toEqual(['A', 'B'])
    expect(next.selection.$from.parentOffset).toBe(1)
  })
})
