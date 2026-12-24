/**
 * Turns Rich Text from the clipboard into content for the open document. Word's HTML leaves pictures out
 * (they are links to temporary files) and writes lists as plain text with bullets typed in; its RTF has both.
 */
import { Fragment, Slice, type Mark, type Node } from 'prosemirror-model'
import { Selection, TextSelection, type EditorState, type Transaction } from 'prosemirror-state'
import { docAttrs, newId } from '../model/document'
import type { NumberingDef } from '../model/numbering'
import type { StyleDef } from '../model/styles'
import { importRtfText } from './rtf/import'

/** Word, or a program that offers no HTML. Excel's and the browser's HTML is the better source. */
export const prefersRtf = (rtf: string | undefined | null, html: string | undefined | null): boolean =>
  !!rtf && /^\s*\{\\rtf/.test(rtf) && rtf.length < 60_000_000 && (!html?.trim() || !/data-pm-slice/.test(html) && /schemas-microsoft-com:office:word|content="?(Word\.Document|Microsoft Word)/i.test(html.slice(0, 20000)))

/** One transaction that puts the Rich Text at the selection, with the lists and styles it needs. */
export function pasteRtf(state: EditorState, rtf: string): Transaction | null {
  const { doc: source, openEnd } = importRtfText(rtf), whole = !openEnd, from = docAttrs(source), to = docAttrs(state.doc)
  const blocks: Node[] = []
  source.forEach(section => section.forEach(block => { blocks.push(block) }))
  if (!blocks.length || blocks.length === 1 && blocks[0].type.name === 'paragraph' && !blocks[0].childCount) return null

  const lists = new Map<string, string>(), styles = new Set<string>()
  const list = (id: string): string | null => { if (!from.numbering.some(d => d.id === id)) return null; if (!lists.has(id)) lists.set(id, newId('num')); return lists.get(id)! }
  const known = new Set(bookmarkNames(state.doc))
  const marks = (set: readonly Mark[]) => { for (const m of set) if (m.type.name === 'char_style') styles.add(String(m.attrs.styleId)); return set.filter(m => m.type.name !== 'comment') }
  const adapt = (n: Node): Node | null => {
    if (n.isText) return n.mark(marks(n.marks))
    if (n.type.name === 'bookmark' && (/^_(GoBack|Hlk|Toc)/.test(n.attrs.name) || known.has(n.attrs.name))) return null
    const attrs: Record<string, any> = 'id' in n.attrs && n.type.name !== 'bookmark' ? { ...n.attrs, id: null } : { ...n.attrs }
    if (typeof attrs.styleId === 'string') styles.add(attrs.styleId)
    if (attrs.numId) attrs.numId = list(attrs.numId)
    const children: Node[] = []; n.forEach(c => { const next = adapt(c); if (next) children.push(next) })
    return n.type.create(attrs, children, marks(n.marks))
  }
  const content = Fragment.from(blocks.map(b => adapt(b)!))

  const tr = state.tr
  const added: StyleDef[] = []
  for (const id of styles) for (let s = from.styles.styles.find(d => d.id === id); s && ![...to.styles.styles, ...added].some(d => d.id === s!.id); s = from.styles.styles.find(d => d.id === s!.basedOn)) added.push({ ...s, para: s.para?.numId ? { ...s.para, numId: undefined, numLevel: undefined } : s.para })
  if (added.length) tr.setDocAttribute('styles', { ...to.styles, styles: [...to.styles.styles, ...added] })
  const defs: NumberingDef[] = [...lists].map(([old, id]) => ({ ...from.numbering.find(d => d.id === old)!, id }))
  if (defs.length) tr.setDocAttribute('numbering', [...to.numbering, ...defs])

  const first = content.firstChild!, last = content.lastChild!, { $from, empty } = state.selection
  const plain = (n: Node) => n.type.name === 'paragraph'
  // Words from the middle of a paragraph join the text they are pasted into; whole paragraphs stay whole.
  if (content.childCount === 1 && plain(first) && !whole) tr.replaceSelection(new Slice(content, 1, 1))
  else if (empty && $from.parent.type.name === 'paragraph' && !$from.parent.childCount && $from.depth >= 1) {
    // Into an empty paragraph: it takes the last line's place, or stays below whole paragraphs for the cursor.
    const keep = whole || !plain(last), end = $from.before() + content.size
    tr.replaceWith($from.before(), keep ? $from.before() : $from.after(), content)
    tr.setSelection(keep ? TextSelection.create(tr.doc, end + 1) : Selection.near(tr.doc.resolve(end - 1), -1))
  } else tr.replaceSelection(new Slice(content, plain(first) ? 1 : 0, plain(last) && !whole ? 1 : 0))
  return tr.setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView()
}

function bookmarkNames(doc: Node): string[] {
  const names: string[] = []
  doc.descendants(n => { if (n.type.name === 'bookmark') names.push(n.attrs.name) })
  return names
}
