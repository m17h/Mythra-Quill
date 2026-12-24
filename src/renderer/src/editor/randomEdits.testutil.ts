/** Seeded random documents and edits for the "incremental result = full rebuild" tests. */
import { Fragment, Slice, type Node as PMNode } from 'prosemirror-model'
import { TextSelection, type EditorState, type Transaction } from 'prosemirror-state'
import { undo, redo } from 'prosemirror-history'
import { schema } from '@core/model/schema'
import { docAttrs } from '@core/model/document'

export function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}
type Rand = () => number
const pick = <T>(r: Rand, list: readonly T[]): T => list[Math.floor(r() * list.length)]
const WORDS = 'alpha beta gamma delta epsilon zeta eta theta iota kappa'.split(' ')
const words = (r: Rand, n: number) => Array.from({ length: n }, () => pick(r, WORDS)).join(' ') + ' '
let seq = 0

export function randomParagraph(r: Rand, id = true): PMNode {
  const inline: PMNode[] = []
  const n = 1 + Math.floor(r() * 4)
  for (let i = 0; i < n; i++) {
    const k = r()
    const marks = k < 0.12 ? [schema.marks.comment.create({ id: `c${Math.floor(r() * 3)}` })] : k < 0.2 ? [schema.marks.char_style.create({ styleId: 'Emphasis' })] : k < 0.26 ? [schema.marks.insertion.create({ id: 'r1', author: 'A' })] : k < 0.32 ? [schema.marks.run_off.create({ props: ['bold', 'underline'] })] : []
    inline.push(schema.text(words(r, 1 + Math.floor(r() * 6)), marks))
    if (r() < 0.12) inline.push(schema.nodes.tab.create())
    if (r() < 0.12) inline.push(schema.nodes.footnote.create({ id: `n${seq++}`, kind: r() < 0.3 ? 'endnote' : 'footnote', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'note' }] }] }))
    if (r() < 0.05) inline.push(schema.nodes.field.create({ fieldType: 'PAGE' }))
  }
  return schema.nodes.paragraph.create({ ...(id ? { id: `x${seq++}` } : {}), ...randomParagraphAttrs(r) }, r() < 0.08 ? [] : inline)
}
export function randomParagraphAttrs(r: Rand): Record<string, unknown> {
  const k = r()
  if (k < 0.3) return { numId: pick(r, ['decimal', 'bullet', 'multilevel', 'missing']), numLevel: Math.floor(r() * 3), styleId: 'ListParagraph' }
  if (k < 0.45) return { styleId: pick(r, ['Heading1', 'Heading2', 'Quote', 'Title']), numId: null }
  if (k < 0.55) return { shading: '#ffeeaa', borders: { top: { style: 'single', width: 1, color: '#000000', space: 1 }, bottom: { style: 'single', width: 1, color: '#000000', space: 1 } } }
  if (k < 0.6) return { markRevision: { type: 'insert', id: 'm', author: 'B', date: '' } }
  return { styleId: 'Normal', numId: null, shading: null, borders: null, markRevision: null }
}
export function randomTable(r: Rand): PMNode {
  const cols = 1 + Math.floor(r() * 3)
  return schema.nodes.table.create({ id: `x${seq++}` }, Array.from({ length: 1 + Math.floor(r() * 3) }, (_, i) =>
    schema.nodes.table_row.create({ header: i === 0 }, Array.from({ length: cols }, () => schema.nodes.table_cell.create(null, Array.from({ length: 1 + Math.floor(r() * 2) }, () => randomParagraph(r)))))))
}
export function randomBlocks(r: Rand, n: number): PMNode[] {
  return Array.from({ length: n }, () => { const k = r(); return k < 0.1 ? randomTable(r) : k < 0.13 ? schema.nodes.page_break.create() : k < 0.15 ? schema.nodes.toc.create({ id: `x${seq++}` }) : randomParagraph(r) })
}

/** Paragraph positions in document order. */
function paragraphs(doc: PMNode): { pos: number; node: PMNode }[] {
  const out: { pos: number; node: PMNode }[] = []
  doc.descendants((node, pos) => { if (node.type.name === 'paragraph') { out.push({ pos, node }); return false } return true })
  return out
}

/** One random edit as the editor makes them; null when it does not apply. */
export function randomEdit(state: EditorState, r: Rand): Transaction | null {
  const tr = state.tr
  const paras = paragraphs(state.doc)
  const p = pick(r, paras)
  const at = p.pos + 1 + Math.floor(r() * (p.node.content.size + 1))
  const blocks: { pos: number; node: PMNode }[] = []
  state.doc.forEach((sec, sp) => sec.forEach((node, off) => blocks.push({ pos: sp + 1 + off, node })))
  const b = pick(r, blocks)
  const k = Math.floor(r() * 17)
  try {
    switch (k) {
      case 0: case 1: case 2: return tr.setSelection(TextSelection.create(tr.doc, at)).insertText(words(r, 1), at)
      case 3: { const to = Math.min(p.pos + 1 + p.node.content.size, at + 1 + Math.floor(r() * 8)); return to > at ? tr.delete(at, to) : null }
      case 4: case 5: return tr.split(at) // the new paragraph copies the id
      case 6: return tr.join(p.pos)
      case 7: { for (const x of paras.slice(paras.indexOf(p), paras.indexOf(p) + 3)) tr.setNodeMarkup(x.pos, null, { ...x.node.attrs, ...randomParagraphAttrs(r) }); return tr }
      case 8: return tr.insert(b.pos, randomBlocks(r, 1 + Math.floor(r() * 3)))
      case 9: { // copy and paste blocks (duplicate ids)
        const i = blocks.indexOf(b)
        return tr.insert(pick(r, blocks).pos, blocks.slice(i, i + 3).map(x => x.node))
      }
      case 10: { const i = blocks.indexOf(b), last = blocks[Math.min(blocks.length - 1, i + 2)]; return tr.deleteRange(b.pos, last.pos + last.node.nodeSize) }
      case 11: { // cut and paste elsewhere (moved nodes keep their identity)
        if (blocks.length < 3) return null
        tr.delete(b.pos, b.pos + b.node.nodeSize)
        return tr.insert(tr.mapping.map(pick(r, blocks).pos), b.node)
      }
      case 12: { // paste part of a paragraph up to part of another one
        const q = pick(r, paras), from = Math.min(p.pos, q.pos) + 1, to = Math.max(p.pos + p.node.nodeSize, q.pos + q.node.nodeSize) - 1
        return tr.replaceRange(at, at, state.doc.slice(from, to))
      }
      case 13: return r() < 0.5 ? tr.setDocAttribute('settings', { ...docAttrs(state.doc).settings, pageColor: pick(r, ['#ffffff', '#eeeeee', null]) })
        : tr.setDocAttribute('numbering', docAttrs(state.doc).numbering.map(d => ({ ...d, levels: d.levels.map(l => ({ ...l, start: l.format === 'bullet' ? l.start : 1 + Math.floor(r() * 4) })) })))
      case 14: { // section break or section attributes
        const $p = state.doc.resolve(b.pos)
        if (r() < 0.4 && $p.parentOffset > 0) return tr.split(b.pos)
        return tr.setNodeMarkup($p.before(1), null, { ...$p.parent.attrs, pageWidth: 500 + Math.floor(r() * 100), columns: { count: 1 + Math.floor(r() * 2), space: 36, separator: false } })
      }
      case 15: { // a missing id, or an inserted fragment without ids
        if (r() < 0.5) return tr.setNodeMarkup(p.pos, null, { ...p.node.attrs, id: null })
        return tr.replace(at, at, new Slice(Fragment.from([randomParagraph(r, false), randomParagraph(r, false)]), 1, 1))
      }
      default: { let out: Transaction | null = null; (r() < 0.7 ? undo : redo)(state, t => { out = t }); return out }
    }
  } catch { return null }
}
