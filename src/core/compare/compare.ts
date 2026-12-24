/**
 * Compare and Combine (Word's Review > Compare). Both produce a new document whose differences are ordinary
 * tracked changes, so the normal accept/reject commands, the Revisions pane and .docx export all apply.
 *
 * Compare: existing revisions count as accepted; accept all = the revised document, reject all = the original.
 * Combine: two reviewers' copies are merged on their common base; each keeps its own tracked changes.
 */
import { EditorState } from 'prosemirror-state'
import type { Mark, Node as PMNode } from 'prosemirror-model'
import { FORMAT_MARKS, schema, type BlockJSON, type BlockRevision, type CommentDef, type HeaderFooterSet, type SectionAttrs } from '../model/schema'
import { blocksFromJSON, docAttrs, newId, paragraphText } from '../model/document'
import { withBlockIds } from '../model/state'
import type { NumberingDef } from '../model/numbering'
import { acceptAllChanges, listChanges } from '../commands/trackChanges'
import { alignBlocks, alignSequences, segments, tidySegments, WORDS, type Alignable } from './diff'

export interface CompareOptions {
  /** Name shown on the tracked changes. */
  author: string
  caseChanges: boolean
  whiteSpace: boolean
  formatting: boolean
  tables: boolean
  headersFooters: boolean
  footnotes: boolean
  /** Mark whole words or single characters. */
  level: 'word' | 'character'
}
export const DEFAULT_COMPARE_OPTIONS: CompareOptions = { author: 'Author', caseChanges: true, whiteSpace: true, formatting: true, tables: true, headersFooters: true, footnotes: true, level: 'word' }
export interface CompareSummary { insertions: number; deletions: number; formatting: number; rows: number; moved: number; total: number; /** Differences the result can't show as tracked changes. */ notes: string[] }
export interface CompareResult { doc: PMNode; summary: CompareSummary }

const TABLE_NOTE = 'Table formatting follows the revised document.'
const FORMATS = new Set(FORMAT_MARKS)
const VOLATILE_FIELDS = new Set(['PAGE', 'NUMPAGES', 'SECTIONPAGES', 'PAGEREF'])
const NOT_COMPARED = new Set(['id', 'markRevision', 'propRevision'])
const same = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b)
const markNamed = (n: PMNode, name: string): Mark | undefined => n.marks.find(m => m.type.name === name)
const formatsOf = (marks: readonly Mark[]): unknown[] => marks.filter(m => FORMATS.has(m.type.name)).map(m => m.toJSON())
const paraProps = (attrs: Record<string, unknown>): Record<string, unknown> => Object.fromEntries(Object.entries(attrs).filter(([k]) => !NOT_COMPARED.has(k)))
const revisionOf = (n: PMNode): BlockRevision | null => (n.attrs.markRevision ?? n.attrs.revision ?? null) as BlockRevision | null

interface Token { id: number; weight: number; kind: 'word' | 'space' | 'other' | 'mark' | 'silent'; nodes: PMNode[] }
/** Text already inserted by a reviewer (Combine): not part of the base, carried over next to token `at`. */
interface Float { at: number; node?: PMNode; /** An inserted paragraph mark. */ mark?: BlockRevision }
interface Stream { tokens: Token[]; floats: Float[]; paras: PMNode[] }
/** A block of the base document. Paragraphs split by a tracked paragraph mark form one unit. */
interface Unit extends Alignable { nodes: PMNode[]; index: number; streams: Map<boolean, Stream> }
interface Side { units: Unit[]; /** Blocks a reviewer already inserted, by the unit they precede. */ floats: { at: number; node: PMNode; index: number }[] }
interface OutBlock { node: PMNode; /** Index of the revised block this comes from; -1 for deleted blocks. */ from: number }

const CHARACTERS = /\s|[^]/gu

/** Document with every existing tracked change accepted. */
export function withChangesAccepted(doc: PMNode): PMNode {
  let next = doc
  const state = EditorState.create({ doc })
  acceptAllChanges(state, tr => { next = tr.doc })
  return next
}

class Comparer {
  readonly notes = new Set<string>()
  private readonly ids = new Map<string, number>()
  private readonly date = new Date().toISOString()
  private readonly numbering: NumberingDef[]
  private readonly numberMap = new Map<string, string>()
  private readonly commentMap = new Map<string, string>()
  readonly comments: CommentDef[]

  constructor(private readonly original: PMNode, private readonly revised: PMNode, private readonly options: CompareOptions, private readonly combine: boolean) {
    this.numbering = [...docAttrs(revised).numbering]
    this.comments = [...docAttrs(revised).comments]
    for (const c of docAttrs(original).comments) {
      const twin = docAttrs(revised).comments.find(r => r.author === c.author && r.date === c.date && r.text === c.text)
      if (twin) this.commentMap.set(c.id, twin.id)
      else { const id = this.comments.some(r => r.id === c.id) ? newId('c') : c.id; this.commentMap.set(c.id, id); this.comments.push({ ...c, id }) }
    }
    for (const c of docAttrs(original).comments) if (c.parentId) { const i = this.comments.findIndex(r => r.id === this.commentMap.get(c.id)); if (this.comments[i] && !docAttrs(revised).comments.includes(this.comments[i])) this.comments[i] = { ...this.comments[i], parentId: this.commentMap.get(c.parentId) ?? c.parentId } }
  }

  run(): PMNode {
    const a = docAttrs(this.original), b = docAttrs(this.revised)
    const flat = (doc: PMNode) => { const blocks: PMNode[] = [], section: number[] = []; doc.forEach((s, _o, i) => s.forEach(n => { blocks.push(n); section.push(i) })); return { blocks, section } }
    const left = flat(this.original), right = flat(this.revised)
    const merged = this.blocks(left.blocks, right.blocks, right.section)
    const sections: PMNode[][] = [[]]
    for (const { node, from } of merged) { while (from >= 0 && right.section[from] >= sections.length) sections.push([]); sections.at(-1)!.push(node) }
    if (this.original.childCount !== this.revised.childCount) this.notes.add('Section breaks follow the revised document.')
    const attrs = sections.map((_, i) => this.section(i, i < this.original.childCount ? this.original.child(i).attrs as SectionAttrs : null, this.revised.child(i).attrs as SectionAttrs))
    const known = new Set(b.styles.styles.map(s => s.id)), extra = a.styles.styles.filter(s => !known.has(s.id))
    if (this.options.formatting && a.styles.styles.some(s => { const other = b.styles.styles.find(x => x.id === s.id); return other && !same([s.run, s.para, s.table, s.basedOn], [other.run, other.para, other.table, other.basedOn]) })) this.notes.add('Style definitions follow the revised document.')
    return withBlockIds(schema.nodes.doc.create({
      styles: extra.length ? { ...b.styles, styles: [...b.styles.styles, ...extra] } : b.styles, numbering: this.numbering, comments: this.comments,
      settings: { ...b.settings, trackChanges: false, protection: null }, metadata: b.metadata
    }, sections.map((content, i) => schema.nodes.section.create(attrs[i], content))))
  }

  // ----- shared helpers -----
  private intern(key: string): number { let id = this.ids.get(key); if (id === undefined) { id = this.ids.size + 1; this.ids.set(key, id) } return id }
  private stamp(id = newId('rev')): { id: string; author: string; date: string } { return { id, author: this.options.author, date: this.date } }

  /** Numbering definition of the original, expressed in the result (which starts from the revised document's lists). */
  private listId(id: string | null, preferred?: string | null): string | null {
    if (!id) return id
    const known = this.numberMap.get(id); if (known) return known
    const def = docAttrs(this.original).numbering.find(n => n.id === id)
    if (!def) return id
    const like = (n: NumberingDef | undefined) => Boolean(n && same([def.kind, def.levels], [n.kind, n.levels]))
    const taken = new Set(this.numberMap.values())
    const match = [preferred ? this.numbering.find(n => n.id === preferred) : undefined, this.numbering.find(n => n.id === id)].find(n => like(n) && !taken.has(n!.id))
    let target = match?.id
    if (!target) { target = this.numbering.some(n => n.id === id) ? newId('num') : id; this.numbering.push({ ...def, id: target }) }
    this.numberMap.set(id, target)
    return target
  }
  private originalAttrs(node: PMNode, preferred?: string | null): Record<string, unknown> { return { ...node.attrs, numId: this.listId(node.attrs.numId, preferred) } }

  private originalMarks(marks: readonly Mark[]): readonly Mark[] {
    return marks.map(m => m.type.name === 'comment' ? m.type.create({ id: this.commentMap.get(m.attrs.id) ?? m.attrs.id }) : m)
  }
  /** Drop revision marks a compared node must not carry over. */
  private plain(node: PMNode): PMNode { return this.combine ? node : node.mark(node.marks.filter(m => !['insertion', 'deletion', 'format_change'].includes(m.type.name))) }
  private deleted(node: PMNode, id: string): PMNode {
    const n = this.plain(node).mark(this.originalMarks(node.marks))
    return markNamed(n, 'deletion') ? n : n.mark(schema.marks.deletion.create(this.stamp(id)).addToSet(n.marks))
  }
  private inserted(node: PMNode, id: string): PMNode {
    const n = this.plain(node)
    return markNamed(n, 'insertion') ? n : n.mark(schema.marks.insertion.create(this.stamp(id)).addToSet(n.marks.filter(m => m.type.name !== 'deletion')))
  }

  // ----- blocks -----
  /** Compare two block lists. `boundaries` gives the section of each revised block; units never span two sections. */
  private blocks(left: PMNode[], right: PMNode[], boundaries?: number[]): OutBlock[] {
    const a = this.side(left), b = this.side(right, boundaries)
    let pairs = alignBlocks(a.units, b.units)
    pairs = this.pairLeftovers(a.units, b.units, pairs)
    const out: OutBlock[] = []
    const floats = (side: Side, at: number, original: boolean, emitted: string[]) => {
      for (const f of side.floats) if (f.at === at) {
        const text = f.node.textContent
        if (!original && emitted.includes(text)) continue
        emitted.push(text)
        out.push({ node: original ? this.carry(f.node) : f.node, from: original ? -1 : f.index })
      }
    }
    // Seed list mapping from matched paragraphs so unchanged lists keep the revised document's numbering.
    for (const [i, j] of pairs) { const x = a.units[i].nodes[0], y = b.units[j].nodes[0]; if (x.type.name === 'paragraph' && x.attrs.numId && y.attrs.numId) this.listId(x.attrs.numId, y.attrs.numId) }
    let i = 0, j = 0
    const usedA = new Set<number>(), usedB = new Set<number>()
    const between = (toA: number, toB: number) => {
      for (; i < toA; i++) { floats(a, i, true, []); if (!usedA.has(i)) out.push(...this.removedUnit(a.units[i])) }
      for (; j < toB; j++) { floats(b, j, false, []); if (!usedB.has(j)) out.push(...this.addedUnit(b.units[j])) }
    }
    for (let k = 0; k < pairs.length; k++) {
      const [x, y] = pairs[k]
      const group = this.widen(a, b, x, y, boundaries, pairs[k - 1], pairs[k + 1])
      between(group.a0, group.b0)
      const emitted: string[] = []
      floats(a, i, true, emitted); floats(b, j, false, emitted)
      out.push(...this.pair(a.units.slice(group.a0, group.a1), b.units.slice(group.b0, group.b1)))
      i = group.a1; j = group.b1
    }
    between(a.units.length, b.units.length)
    const tail: string[] = []
    floats(a, a.units.length, true, tail); floats(b, b.units.length, false, tail)
    return out
  }

  private side(nodes: PMNode[], boundaries?: number[]): Side {
    const units: Unit[] = [], floats: Side['floats'] = []
    nodes.forEach((node, index) => {
      if (this.combine) {
        const rev = node.type.name === 'table' ? wholeTable(node, 'insert') : revisionOf(node)?.type === 'insert' && whollyInserted(node)
        if (rev) { floats.push({ at: units.length, node, index }); return }
        const previous = units.at(-1)
        if (node.type.name === 'paragraph' && revisionOf(node)?.type === 'insert' && previous?.kind === 'paragraph' && (!boundaries || boundaries[previous.index] === boundaries[index])) {
          units[units.length - 1] = this.unit([...previous.nodes, node], previous.index)
          return
        }
      }
      units.push(this.unit([node], index))
    })
    return { units, floats }
  }

  private unit(nodes: PMNode[], index: number): Unit {
    const node = nodes[0], kind = node.type.name, streams = new Map<boolean, Stream>()
    if (kind === 'paragraph') {
      const stream = this.stream(nodes, false); streams.set(false, stream)
      const tokens = stream.tokens.filter(t => t.kind !== 'silent')
      return { nodes, index, kind, streams, key: this.intern('p|' + tokens.map(t => t.id).join(',')), words: Int32Array.from(tokens.filter(t => t.kind === 'word').map(t => t.id)).sort() }
    }
    if (kind === 'table') {
      const words: number[] = [], shape: string[] = []
      node.descendants(n => { if (n.type.name === 'paragraph') { const t = this.stream([n], false).tokens; shape.push(t.map(x => x.id).join(',')); for (const x of t) if (x.kind === 'word') words.push(x.id); return false } if (n.type.name === 'table_cell') shape.push('c' + n.attrs.colspan + 'x' + n.attrs.rowspan); if (n.type.name === 'table_row') shape.push('r'); return !n.isInline })
      return { nodes, index, kind, streams, key: this.intern('t|' + shape.join('|')), words: Int32Array.from(words).sort() }
    }
    return { nodes, index, kind, streams, key: this.intern('b|' + kind), words: new Int32Array(0) }
  }

  /** A lone changed paragraph on both sides of a gap is an edit of that paragraph (or text typed into an empty one). */
  private pairLeftovers(a: Unit[], b: Unit[], pairs: [number, number][]): [number, number][] {
    const out: [number, number][] = []
    let i = 0, j = 0
    for (const [x, y] of [...pairs, [a.length, b.length] as [number, number]]) {
      if (x - i === 1 && y - j === 1 && a[i].kind === 'paragraph' && b[j].kind === 'paragraph' && (a[i].nodes[0].attrs.styleId === b[j].nodes[0].attrs.styleId || !a[i].words.length || !b[j].words.length)) out.push([i, j])
      if (x < a.length && y < b.length) out.push([x, y])
      i = x + 1; j = y + 1
    }
    return out
  }

  /** Recognise a paragraph that was split or joined: take in the unmatched neighbours that hold its missing words. */
  private widen(a: Side, b: Side, x: number, y: number, boundaries: number[] | undefined, previous?: [number, number], next?: [number, number]): { a0: number; a1: number; b0: number; b1: number } {
    const g = { a0: x, a1: x + 1, b0: y, b1: y + 1 }
    if (a.units[x].kind !== 'paragraph' || a.units[x].key === b.units[y].key) return g
    const floatAt = (s: Side, at: number) => s.floats.some(f => f.at === at)
    const missing = (whole: Unit, parts: Unit[]): Map<number, number> => { const m = new Map<number, number>(); for (const w of whole.words) m.set(w, (m.get(w) ?? 0) + 1); for (const p of parts) for (const w of p.words) if (m.has(w)) m.set(w, m.get(w)! - 1); return m }
    const covers = (rest: Map<number, number>, part: Unit): boolean => {
      if (part.kind !== 'paragraph' || part.words.length < 2) return false
      let hit = 0; const left = new Map(rest)
      for (const w of part.words) { const n = left.get(w) ?? 0; if (n > 0) { hit++; left.set(w, n - 1) } }
      return hit / part.words.length >= 0.7
    }
    const grow = (whole: Unit, side: Side, at: number, low: number, high: number): [number, number] => {
      let from = at, to = at + 1
      const parts = () => side.units.slice(from, to)
      while (to < high && !floatAt(side, to) && covers(missing(whole, parts()), side.units[to])) to++
      while (from > low && !floatAt(side, from) && covers(missing(whole, parts()), side.units[from - 1])) from--
      return [from, to]
    }
    const [b0, b1] = grow(a.units[x], b, y, (previous?.[1] ?? -1) + 1, next?.[1] ?? b.units.length)
    if (b1 - b0 > 1 && (!boundaries || boundaries[b.units[b0].index] === boundaries[b.units[b1 - 1].index])) return { ...g, b0, b1 }
    const [a0, a1] = grow(b.units[y], a, x, (previous?.[0] ?? -1) + 1, next?.[0] ?? a.units.length)
    return a1 - a0 > 1 ? { ...g, a0, a1 } : g
  }

  private pair(a: Unit[], b: Unit[]): OutBlock[] {
    const x = a[0].nodes[0], y = b[0].nodes[0], from = b[0].index
    if (x.type.name === 'paragraph') return this.paragraphs(a, b).map((node, k) => ({ node, from: from + Math.min(k, b.reduce((n, u) => n + u.nodes.length, 0) - 1) }))
    if (x.type.name === 'table') return this.table(x, y, from)
    if (x.type.name === 'toc') return [{ node: y, from }]
    return [{ node: this.combine && !y.attrs.revision && x.attrs.revision ? x : y, from }]
  }

  private removedUnit(u: Unit): OutBlock[] {
    const out: PMNode[] = []
    for (const node of u.nodes) {
      const id = newId('rev')
      if (node.type.name === 'paragraph') out.push(this.removedParagraph(node, id))
      else if (node.type.name === 'table') { if (this.options.tables) out.push(this.wholeTable(node, 'delete')); else this.notes.add('Differences in tables were ignored.') }
      else if (node.type.name === 'toc') this.notes.add('A table of contents was removed; generated lists follow the revised document.')
      else out.push(node.type.create({ ...node.attrs, revision: node.attrs.revision ?? { ...this.stamp(id), type: 'delete' } }))
    }
    return out.map(node => ({ node, from: -1 }))
  }
  private removedParagraph(node: PMNode, id: string): PMNode {
    const content: PMNode[] = []
    node.forEach(n => { if (n.type.name !== 'bookmark' && !(this.combine && markNamed(n, 'insertion')) && this.tracks(n)) content.push(this.deleted(n, id)) })
    return schema.nodes.paragraph.create({ ...this.originalAttrs(node), id: null, propRevision: this.combine ? node.attrs.propRevision : null, markRevision: this.combine && node.attrs.markRevision ? node.attrs.markRevision : { ...this.stamp(id), type: 'delete' } }, content)
  }
  private addedUnit(u: Unit): OutBlock[] {
    return u.nodes.flatMap((node, k): OutBlock[] => {
      const id = newId('rev'), from = u.index + k
      if (node.type.name === 'paragraph') { const content: PMNode[] = []; node.forEach(n => { content.push(this.inserted(n, id)) }); return [{ from, node: schema.nodes.paragraph.create({ ...node.attrs, markRevision: { ...this.stamp(id), type: 'insert' } }, content) }] }
      if (node.type.name === 'table') { if (!this.options.tables) this.notes.add('Differences in tables were ignored.'); return [{ from, node: this.options.tables ? this.wholeTable(node, 'insert') : node }] }
      if (node.type.name === 'toc') { this.notes.add('A table of contents was added; generated lists follow the revised document.'); return [{ from, node }] }
      return [{ from, node: node.type.create({ ...node.attrs, revision: { ...this.stamp(id), type: 'insert' } }) }]
    })
  }
  /** A reviewer's own inserted block from the original side: keep it, with list and comment ids translated. */
  private carry(node: PMNode): PMNode {
    if (node.type.name !== 'paragraph') return node
    const content: PMNode[] = []; node.forEach(n => { content.push(n.mark(this.originalMarks(n.marks))) })
    return node.type.create({ ...this.originalAttrs(node), id: null }, content)
  }
  /** False for inline content whose addition or removal the options say to ignore. */
  private tracks(n: PMNode): boolean { return this.options.footnotes || n.type.name !== 'footnote' }

  // ----- paragraphs -----
  private stream(paras: PMNode[], characters: boolean): Stream {
    const tokens: Token[] = [], floats: Float[] = []
    const add = (key: string, kind: Token['kind'], nodes: PMNode[], weight: number) => { tokens.push({ id: this.intern(key), kind, nodes, weight }) }
    paras.forEach((para, k) => {
      if (k) { const rev = revisionOf(para); if (this.combine && rev?.type === 'insert') floats.push({ at: tokens.length, mark: rev }); else add('¶', 'mark', [], 6) }
      let run: PMNode[] = []
      const flush = () => {
        if (!run.length) return
        const text = run.map(n => n.text!).join('')
        let node = 0, start = 0
        for (const m of text.matchAll(characters || this.options.level === 'character' ? CHARACTERS : WORDS)) {
          const pieces: PMNode[] = []
          let from = m.index!; const to = from + m[0].length
          while (from < to) {
            while (from >= start + run[node].text!.length) { start += run[node].text!.length; node++ }
            const end = Math.min(to, start + run[node].text!.length)
            pieces.push(run[node].cut(from - start, end - start)); from = end
          }
          const space = /^\s/.test(m[0]), word = /^[\p{L}\p{N}]/u.test(m[0])
          const text = space && !this.options.whiteSpace ? ' ' : this.options.caseChanges ? m[0] : m[0].toLowerCase()
          const link = pieces.map(p => markNamed(p, 'link')?.attrs.href ?? '').filter((h, i, all) => i === 0 || h !== all[i - 1]).join('\u0001')
          add('w|' + text + (link ? '\u0001' + link : ''), space ? 'space' : word ? 'word' : 'other', pieces, characters ? 1 : space ? 1 : word ? 8 + Math.min(8, m[0].length) : 2)
        }
        run = []
      }
      para.forEach(n => {
        if (this.combine && markNamed(n, 'insertion')) { flush(); floats.push({ at: tokens.length, node: n }); return }
        if (n.isText) { run.push(n); return }
        flush()
        const { id: _id, ...attrs } = n.attrs
        switch (n.type.name) {
          case 'bookmark': add(`b|${attrs.name}|${attrs.kind}`, 'silent', [n], 0); break
          case 'footnote': add('f|' + attrs.kind, 'other', [n], 20); break
          case 'field': add(`d|${attrs.fieldType}|${attrs.instruction}|${VOLATILE_FIELDS.has(attrs.fieldType) ? '' : attrs.result}`, 'other', [n], 12); break
          case 'tab': case 'hard_break': add(this.options.whiteSpace ? `s|${n.type.name}|${attrs.type ?? ''}` : 'w| ', 'space', [n], 2); break
          default: add(`o|${n.type.name}|${JSON.stringify(attrs)}`, 'other', [n], 20)
        }
      })
      flush()
    })
    return { tokens, floats, paras }
  }

  private paragraphs(a: Unit[], b: Unit[]): PMNode[] {
    const left = a.flatMap(u => u.nodes), right = b.flatMap(u => u.nodes)
    const fine = this.combine && [...left, ...right].some(hasRevisions)
    const read = (units: Unit[], nodes: PMNode[]): Stream => units.length === 1 ? units[0].streams.get(fine) ?? this.stream(nodes, fine) : this.stream(nodes, fine)
    const A = read(a, left), B = read(b, right)
    const ids = (s: Stream) => Int32Array.from(s.tokens.map(t => t.id))
    let list = segments(alignSequences(ids(A), ids(B), i => A.tokens[i].weight), A.tokens.length, B.tokens.length)
    if (!fine) list = tidySegments(list, (s, before, after) => {
      let words = 0, letters = 0
      for (let i = s.a0; i < s.a1; i++) { const t = A.tokens[i]; if (t.kind === 'mark' || t.nodes.some(n => !n.isText)) return false; if (t.kind === 'word') { words++; letters += t.nodes.reduce((n, x) => n + x.text!.length, 0) } }
      const size = (g: typeof s) => Math.max(g.a1 - g.a0, g.b1 - g.b0)
      if (!this.options.whiteSpace && !words) return false
      return !words ? size(before) + size(after) > 2 && s.a1 - s.a0 <= 2 : this.options.level === 'word' && words === 1 && letters <= 3 && size(before) >= 3 && size(after) >= 3
    })

    const out: PMNode[] = []
    let content: PMNode[] = [], pa = 0, pb = 0
    let start: BlockRevision | null = null // set when this paragraph was opened by an inserted mark
    let run: { kind: string; id: string } | null = null, format: { before: string; id: string } | null = null
    const idFor = (kind: string): string => { if (run?.kind !== kind) run = { kind, id: newId('rev') }; return run.id }
    let openA = 0, openB = 0
    const close = (end: BlockRevision | null) => {
      const x = left[openA], y = right[openB]
      const theirs = y.attrs, mine = this.originalAttrs(x, theirs.numId)
      let markRevision = end ?? start
      let propRevision = null, attrs: Record<string, unknown> = { ...theirs }
      if (this.combine) {
        propRevision = theirs.propRevision ?? null
        if (!propRevision && x.attrs.propRevision && same(paraProps(theirs), x.attrs.propRevision.before)) { propRevision = x.attrs.propRevision; attrs = { ...mine, id: theirs.id } }
        markRevision ??= [theirs.markRevision, x.attrs.markRevision].find((r: BlockRevision | null) => r?.type === 'delete') ?? null
      }
      if (this.options.formatting && !propRevision && start?.type !== 'insert' && !same(paraProps(mine), paraProps(theirs))) propRevision = { ...this.stamp(), before: paraProps(mine) }
      // Only the first piece keeps the id; a paragraph made by a join or split gets its own.
      out.push(schema.nodes.paragraph.create({ ...attrs, id: out.length && openB === lastB ? null : theirs.id, propRevision, markRevision }, content))
      lastB = openB; content = []; run = null; format = null; openA = pa; openB = pb; start = null
    }
    let lastB = -1
    let fa = 0, fb = 0
    const float = (i: number, j: number) => {
      const texts: string[] = []
      const take = (f: Float, original: boolean) => {
        const text = f.node ? f.node.text ?? f.node.type.name : '¶'
        if (!original && texts.includes(text)) { if (f.mark) pb++; return }
        texts.push(text)
        if (f.mark) { if (original) pa++; else pb++; close(null); start = f.mark; return }
        content.push(original ? f.node!.mark(this.originalMarks(f.node!.marks)) : f.node!)
      }
      for (; fa < A.floats.length && A.floats[fa].at <= i; fa++) take(A.floats[fa], true)
      for (; fb < B.floats.length && B.floats[fb].at <= j; fb++) take(B.floats[fb], false)
    }
    for (const s of list) {
      if (s.equal) {
        for (let k = 0; k < s.a1 - s.a0; k++) {
          float(s.a0 + k, s.b0 + k); run = null
          const x = A.tokens[s.a0 + k], y = B.tokens[s.b0 + k]
          if (x.kind === 'mark') { pa++; pb++; close(null) } else format = this.kept(x, y, content, format)
        }
        continue
      }
      format = null
      for (let i = s.a0; i < s.a1; i++) {
        float(i, s.b0)
        const t = A.tokens[i]
        if (t.kind === 'mark') { pa++; close({ ...this.stamp(), type: 'delete' }); continue }
        if (t.kind === 'silent' || t.kind === 'space' && !this.options.whiteSpace || !t.nodes.every(n => this.tracks(n))) continue
        for (const n of t.nodes) content.push(this.deleted(n, idFor('deletion')))
      }
      for (let j = s.b0; j < s.b1; j++) {
        float(s.a1, j)
        const t = B.tokens[j]
        if (t.kind === 'mark') { pb++; close(null); start = { ...this.stamp(), type: 'insert' }; continue }
        if (t.kind === 'silent' || t.kind === 'space' && !this.options.whiteSpace || !t.nodes.every(n => this.tracks(n))) { content.push(...t.nodes); continue }
        for (const n of t.nodes) if (!markNamed(n, 'deletion')) content.push(this.inserted(n, idFor('insertion')))
      }
    }
    float(A.tokens.length, B.tokens.length)
    close(null)
    return out
  }

  /** Text present on both sides: the revised run, with a tracked formatting change where the formatting differs. */
  private kept(x: Token, y: Token, content: PMNode[], previous: { before: string; id: string } | null): { before: string; id: string } | null {
    const single = x.nodes.length === 1 && y.nodes.length === 1 ? y.nodes[0] : null
    if (single?.type.name === 'footnote') { content.push(this.footnote(x.nodes[0], single)); return null }
    const text = (nodes: PMNode[]) => nodes.map(n => n.text ?? '\ufffc').join('')
    if (x.kind === 'silent' || text(x.nodes).length !== text(y.nodes).length) { content.push(...y.nodes); return null }
    let last = previous, i = 0, offset = 0
    for (const node of y.nodes) {
      const length = node.isText ? node.text!.length : 1
      for (let at = 0; at < length;) {
        const source = x.nodes[i], size = source.isText ? source.text!.length : 1, take = Math.min(length - at, size - offset)
        const piece = node.isText ? node.cut(at, at + take) : node
        const r = this.reformatted(source, piece, last)
        content.push(r.node); last = r.change
        at += take; offset += take
        if (offset >= size) { i++; offset = 0 }
      }
    }
    return last
  }
  private reformatted(source: PMNode, node: PMNode, previous: { before: string; id: string } | null): { node: PMNode; change: { before: string; id: string } | null } {
    let marks = node.marks, change = previous
    const add = (m: Mark | undefined) => { if (m) marks = m.addToSet(marks) }
    for (const m of this.originalMarks(source.marks)) if (m.type.name === 'comment') add(m)
    if (this.combine) {
      if (!markNamed(node, 'deletion')) add(markNamed(source, 'deletion'))
      if (markNamed(node, 'format_change')) return { node: node.mark(marks), change: null }
      const own = markNamed(source, 'format_change')
      if (own && same(own.attrs.before, formatsOf(node.marks))) {
        for (const name of FORMAT_MARKS) marks = schema.marks[name].removeFromSet(marks)
        for (const m of source.marks) if (FORMATS.has(m.type.name)) add(m)
        add(own); return { node: node.mark(marks), change: null }
      }
    }
    const before = formatsOf(source.marks)
    if (!this.options.formatting || same(before, formatsOf(node.marks))) return { node: node.mark(marks), change: null }
    const key = JSON.stringify(before)
    if (change?.before !== key) change = { before: key, id: newId('rev') }
    add(schema.marks.format_change.create({ ...this.stamp(change.id), before }))
    return { node: node.mark(marks), change }
  }
  private footnote(x: PMNode, y: PMNode): PMNode {
    if (!this.options.footnotes) return y
    return this.story(x.attrs.content, y.attrs.content, content => schema.nodes.footnote.create({ ...y.attrs, content }, null, y.marks)) ?? y
  }
  /** Compare content stored as JSON (notes, headers, footers). Null when nothing differs. */
  private story<T>(a: BlockJSON[] | undefined, b: BlockJSON[] | undefined, build: (content: BlockJSON[]) => T): T | null {
    const strip = (blocks: BlockJSON[]) => JSON.stringify(blocks, (k, v) => k === 'id' ? undefined : v)
    if (strip(a ?? []) === strip(b ?? [])) return null
    const read = (blocks: BlockJSON[] | undefined) => blocks?.length ? blocksFromJSON(blocks) : []
    return build(this.blocks(read(a), read(b)).map(o => o.node.toJSON() as BlockJSON))
  }

  // ----- tables -----
  private wholeTable(table: PMNode, type: 'insert' | 'delete'): PMNode {
    const rows: PMNode[] = [], rev = { ...this.stamp(), type }
    table.forEach(row => rows.push(row.attrs.revision && this.combine ? row : row.type.create({ ...row.attrs, revision: rev }, this.cells(row, type))))
    return table.type.create(type === 'delete' ? { ...table.attrs, id: null } : table.attrs, rows)
  }
  /** Cells of a row taken from the original need the result's list and comment ids. */
  private cells(row: PMNode, type: 'insert' | 'delete', widths?: number[]): PMNode[] {
    const out: PMNode[] = []; let column = 0
    row.forEach(cell => {
      const content: PMNode[] = []; if (type === 'delete') cell.forEach(n => { content.push(this.carry(n)) }); else cell.forEach(n => { content.push(n) })
      const span = cell.attrs.colspan as number
      out.push(cell.type.create(widths ? { ...cell.attrs, colwidth: widths.length ? widths.slice(column, column + span) : null } : cell.attrs, content)); column += span
    })
    return out
  }
  private table(x: PMNode, y: PMNode, from: number): OutBlock[] {
    if (!this.options.tables) { if (!same(textOf(x), textOf(y))) this.notes.add('Differences in tables were ignored.'); return [{ node: y, from }] }
    const spans = (t: PMNode): boolean => { let found = false; t.forEach(r => r.forEach(c => { if (c.attrs.rowspan > 1) found = true })); return found }
    const shape = (r: PMNode): string => { const s: string[] = []; r.forEach(c => s.push(`${c.attrs.colspan}x${c.attrs.rowspan}`)); return s.join(' ') }
    const width = (r: PMNode): number => { let n = 0; r.forEach(c => { n += c.attrs.colspan }); return n }
    const rowsX: PMNode[] = [], rowsY: PMNode[] = []; x.forEach(r => { rowsX.push(r) }); y.forEach(r => { rowsY.push(r) })
    const merged = spans(x) || spans(y)
    const compatible = merged ? rowsX.length === rowsY.length && rowsX.every((r, i) => shape(r) === shape(rowsY[i]) && !r.attrs.revision && !rowsY[i].attrs.revision) : new Set([...rowsX, ...rowsY].map(width)).size === 1
    if (!compatible) return [{ node: this.wholeTable(x, 'delete'), from: -1 }, { node: this.wholeTable(y, 'insert'), from }]
    const { id: _x, ...ax } = x.attrs, { id: _y, ...ay } = y.attrs
    if (this.options.formatting && !same(ax, ay)) this.notes.add(TABLE_NOTE)
    const base = (rows: PMNode[]) => rows.map((row, index) => ({ row, index })).filter(r => !(this.combine && r.row.attrs.revision?.type === 'insert'))
    const bx = base(rowsX), by = base(rowsY)
    const align = (rows: { row: PMNode }[]): Alignable[] => rows.map(({ row }) => {
      const words: number[] = [], keys: string[] = []
      row.descendants(n => { if (n.type.name !== 'paragraph') return true; const t = this.stream([n], false).tokens; keys.push(t.map(k => k.id).join(',')); for (const k of t) if (k.kind === 'word') words.push(k.id); return false })
      return { kind: shape(row), key: this.intern('r|' + keys.join('|')), words: Int32Array.from(words).sort() }
    })
    let pairs: [number, number][]
    if (bx.length === by.length && (merged || bx.every((r, i) => shape(r.row) === shape(by[i].row)))) {
      const chain = merged ? [] : alignBlocks(align(bx), align(by), 0.5)
      // Same number of rows: only believe a shifted alignment when it explains clearly more rows.
      const shifted = chain.filter(([i, j]) => i !== j).length
      pairs = shifted > bx.length / 2 ? chain : bx.map((_, i) => [i, i])
    } else {
      const ax2 = align(bx), ay2 = align(by), chain = alignBlocks(ax2, ay2, 0.5), filled: [number, number][] = []
      let i = 0, j = 0
      for (const [p, q] of [...chain, [bx.length, by.length] as [number, number]]) { if (p - i === q - j) for (; i < p; i++, j++) if (ax2[i].kind === ay2[j].kind) filled.push([i, j]); if (p < bx.length && q < by.length) filled.push([p, q]); i = p + 1; j = q + 1 }
      pairs = filled
    }
    const widths: number[] = []; let complete = true
    rowsY[0].forEach(c => { if (Array.isArray(c.attrs.colwidth)) widths.push(...c.attrs.colwidth as number[]); else complete = false })
    const out: PMNode[] = []
    const added = (upto: number, next: { n: number }, rows: PMNode[], original: boolean) => { for (; next.n < upto; next.n++) { const row = rows[next.n]; out.push(row.attrs.revision && this.combine ? row.type.create(row.attrs, this.cells(row, original ? 'delete' : 'insert', original ? complete ? widths : [] : undefined)) : row.type.create({ ...row.attrs, revision: { ...this.stamp(), type: original ? 'delete' : 'insert' } }, this.cells(row, original ? 'delete' : 'insert', original ? complete ? widths : [] : undefined))) } }
    const i = { n: 0 }, j = { n: 0 }
    for (const [p, q] of pairs) {
      const rx = bx[p], ry = by[q]
      added(rx.index, i, rowsX, true); added(ry.index, j, rowsY, false)
      const cells: PMNode[] = []
      ry.row.forEach((cell, _o, k) => {
        const other = rx.row.child(k)
        if (this.options.formatting && !same({ ...other.attrs, colwidth: null }, { ...cell.attrs, colwidth: null })) this.notes.add(TABLE_NOTE)
        const list = (c: PMNode) => { const l: PMNode[] = []; c.forEach(n => { l.push(n) }); return l }
        cells.push(cell.type.create(cell.attrs, this.blocks(list(other), list(cell)).map(o => o.node)))
      })
      if (this.options.formatting && !same({ ...rx.row.attrs, revision: null }, { ...ry.row.attrs, revision: null })) this.notes.add(TABLE_NOTE)
      out.push(ry.row.type.create({ ...ry.row.attrs, revision: this.combine ? ry.row.attrs.revision ?? rx.row.attrs.revision : null }, cells))
      i.n++; j.n++
    }
    added(rowsX.length, i, rowsX, true); added(rowsY.length, j, rowsY, false)
    return [{ node: y.type.create(y.attrs, out), from }]
  }

  // ----- sections -----
  private section(index: number, a: SectionAttrs | null, b: SectionAttrs): SectionAttrs {
    if (!a) return b
    const { id: _a, headers: ha, footers: fa, ...pa } = a, { id: _b, headers: hb, footers: fb, ...pb } = b
    if (this.options.formatting && !same(pa, pb)) this.notes.add('Page setup follows the revised document.')
    const merge = (x: HeaderFooterSet, y: HeaderFooterSet): HeaderFooterSet => {
      const out: HeaderFooterSet = { ...y }
      // Past the first section a missing entry means "same as previous", which has no content to compare.
      for (const key of ['default', 'first', 'even'] as const) if (x?.[key] && y?.[key] || !index && (x?.[key] || y?.[key])) out[key] = this.story(x?.[key], y?.[key], c => c) ?? y?.[key]
      return out
    }
    if (!this.options.headersFooters) return b
    return { ...b, headers: merge(ha, hb), footers: merge(fa, fb) }
  }
}

const textOf = (n: PMNode): string[] => { const out: string[] = []; n.descendants(p => { if (p.type.name !== 'paragraph') return true; out.push(paragraphText(p)); return false }); return out }
const whollyInserted = (p: PMNode): boolean => { let all = true; p.forEach(n => { if (!markNamed(n, 'insertion')) all = false }); return all }
const wholeTable = (t: PMNode, type: 'insert' | 'delete'): boolean => { let all = true; t.forEach(r => { if (r.attrs.revision?.type !== type) all = false }); return all }
const hasRevisions = (p: PMNode): boolean => { let found = false; p.forEach(n => { if (n.marks.some(m => m.type.name === 'insertion' || m.type.name === 'deletion')) found = true }); return found || Boolean(p.attrs.markRevision) }

function summarise(doc: PMNode, notes: Iterable<string>): CompareSummary {
  const s: CompareSummary = { insertions: 0, deletions: 0, formatting: 0, rows: 0, moved: 0, total: 0, notes: [...notes] }
  const removed = new Map<string, number>(), changes = listChanges(doc), ids = new Set<string>()
  for (const c of changes) {
    ids.add(c.id)
    if (c.kind === 'insertion') s.insertions++
    else if (c.kind === 'deletion') { s.deletions++; if (c.text.trim().length >= 20) removed.set(c.text.trim(), (removed.get(c.text.trim()) ?? 0) + 1) }
    else if (c.kind === 'format' || c.kind === 'paragraph_format') s.formatting++
    else if (c.kind === 'row_insert' || c.kind === 'row_delete') s.rows++
  }
  for (const c of changes) if (c.kind === 'insertion') { const n = removed.get(c.text.trim()) ?? 0; if (n) { s.moved++; removed.set(c.text.trim(), n - 1) } }
  s.total = ids.size
  return s
}

/** Tracked document showing how `revised` differs from `original`. */
export function compareDocuments(original: PMNode, revised: PMNode, options: Partial<CompareOptions> = {}): CompareResult {
  const c = new Comparer(withChangesAccepted(original), withChangesAccepted(revised), { ...DEFAULT_COMPARE_OPTIONS, ...options, author: options.author?.trim() || DEFAULT_COMPARE_OPTIONS.author }, false)
  const doc = c.run(); doc.check()
  return { doc, summary: summarise(doc, c.notes) }
}

/** One document holding both reviewers' tracked changes; untracked differences are attributed to `author`. */
export function combineDocuments(original: PMNode, revised: PMNode, options: Partial<CompareOptions> = {}): CompareResult {
  const c = new Comparer(original, revised, { ...DEFAULT_COMPARE_OPTIONS, ...options, author: options.author?.trim() || DEFAULT_COMPARE_OPTIONS.author }, true)
  const doc = c.run(); doc.check()
  return { doc, summary: summarise(doc, c.notes) }
}
