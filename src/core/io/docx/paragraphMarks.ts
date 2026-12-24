/**
 * Where a tracked paragraph mark is recorded. Word puts an inserted mark on the paragraph it ends, so
 * rejecting it joins that paragraph with the next one. Quill records it on the paragraph the split created
 * and joins backwards. Paragraphs that are new as a whole read the same either way; only marks that
 * separate surviving text have to move by one paragraph on the way in and out.
 */
import { Fragment, type Node as PMNode } from 'prosemirror-model'

const inserted = (n: PMNode | undefined): boolean => n?.type.name === 'paragraph' && n.attrs.markRevision?.type === 'insert'
/** True when some of the paragraph's text survives rejecting insertions. */
const partial = (n: PMNode): boolean => { let keeps = false; n.forEach(c => { if (c.type.name !== 'bookmark' && !c.marks.some(m => m.type.name === 'insertion')) keeps = true }); return keeps }
const withMark = (n: PMNode, markRevision: unknown): PMNode => n.type.create({ ...n.attrs, markRevision }, n.content, n.marks)
/** A mark can only move onto a neighbouring paragraph that has no revision of its own. */
const free = (n: PMNode | undefined): boolean => n?.type.name === 'paragraph' && !n.attrs.markRevision

export function toWordMarks(blocks: readonly PMNode[]): PMNode[] {
  const out = blocks.map(n => nested(n, toWordMarks))
  for (let i = 0; i < out.length; i++) {
    if (!inserted(out[i])) continue
    let end = i, last = -1
    for (; inserted(out[end]); end++) if (partial(out[end])) last = end
    if (end === out.length) last = end - 1 // the last mark of a story, cell or section can't be removed
    if (last >= 0 && free(out[i - 1])) {
      const marks = out.slice(i, last + 1).map(n => n.attrs.markRevision)
      for (let k = i - 1; k <= last; k++) out[k] = withMark(out[k], marks[k - i + 1] ?? null)
    }
    i = end
  }
  // Likewise a deleted last paragraph: Word deletes the mark before it.
  let start = out.length
  while (start > 0 && out[start - 1].type.name === 'paragraph' && out[start - 1].attrs.markRevision?.type === 'delete') start--
  if (start < out.length && free(out[start - 1])) {
    const marks = out.slice(start).map(n => n.attrs.markRevision)
    for (let k = start - 1; k < out.length; k++) out[k] = withMark(out[k], marks[k - start + 1] ?? null)
  }
  return out
}
export function fromWordMarks(blocks: readonly PMNode[]): PMNode[] {
  const out = blocks.map(n => nested(n, fromWordMarks))
  for (let i = 0; i < out.length; i++) {
    if (!inserted(out[i])) continue
    let end = i, first = -1
    for (; inserted(out[end]); end++) if (first < 0 && partial(out[end])) first = end
    if (first >= 0 && free(out[end])) {
      const marks = out.slice(first, end).map(n => n.attrs.markRevision)
      for (let k = first; k <= end; k++) out[k] = withMark(out[k], marks[k - first - 1] ?? null)
    }
    i = end
  }
  return out
}
function nested(n: PMNode, convert: (blocks: readonly PMNode[]) => PMNode[]): PMNode {
  if (n.type.name !== 'section' && n.type.name !== 'table' && n.type.name !== 'table_row' && n.type.name !== 'table_cell') return n
  const kids: PMNode[] = []; n.forEach(c => { kids.push(c) })
  return n.copy(Fragment.fromArray(n.type.name === 'section' || n.type.name === 'table_cell' ? convert(kids) : kids.map(c => nested(c, convert))))
}
/** Whole document, section by section. */
export const mapSections = (doc: PMNode, convert: (blocks: readonly PMNode[]) => PMNode[]): PMNode => { const kids: PMNode[] = []; doc.forEach(s => { kids.push(nested(s, convert)) }); return doc.copy(Fragment.fromArray(kids)) }
