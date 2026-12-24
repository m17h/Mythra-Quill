/** w:lang and w:noProof on runs <-> the `proofing` mark and the document language. */
import type { Mark } from 'prosemirror-model'
import { schema } from '../../model/schema'
import { all, child, on, tag, txt, val, w, type X } from './xml'

/**
 * Word marks most runs with a language, often the document's own. Those say nothing new and would split
 * text into needless runs, so they are dropped. When all text in the body shares one language that the
 * defaults do not have (common in documents typed with another keyboard), that is the document language.
 */
export function settleLanguage(body: X, trees: Iterable<X>, language: string): string {
  const used = new Set<string>()
  for (const r of all(body, 'r')) {
    if (r.children.some(c => c.name === 't' && /\p{L}/u.test(txt(c)))) used.add(val(child(r, 'rPr'), 'lang') ?? language)
    if (used.size > 1) break
  }
  const result = used.size === 1 ? [...used][0] : language
  for (const tree of trees) for (const props of all(tree, 'rPr')) props.children = props.children.filter(c => c.name !== 'lang' || c.attrs.val && c.attrs.val !== result)
  return result
}
export function readProofing(rPr?: X): Mark[] {
  const lang = val(rPr, 'lang') ?? null, noProof = on(child(rPr, 'noProof'))
  return lang || noProof ? [schema.marks.proofing.create({ lang, noProof })] : []
}
export const writeProofing = (m: Mark): string => (m.attrs.noProof ? w('noProof') : '') + (m.attrs.lang ? tag('w:lang', { 'w:val': m.attrs.lang }) : '')
