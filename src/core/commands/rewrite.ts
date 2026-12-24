/**
 * Applying rewritten text to a passage as the smallest set of edits, so the formatting, links, comments, notes
 * and pictures of everything that did not change stay exactly as they were (and Track Changes records only
 * real changes). Used by Claude's quick actions, comment requests and the rewrite_text tool.
 */
import type { Mark, Node as PMNode } from 'prosemirror-model'
import type { Transaction } from 'prosemirror-state'
import { canSplit } from 'prosemirror-transform'
import { schema } from '../model/schema'
import { docAttrs, newId } from '../model/document'
import { importMarkdown } from '../io/markdown'
import { alignBlocks, alignSequences, segments, tidySegments, WORDS } from '../compare/diff'
import { upsertNumbering } from './format'

/** Objects that can't be written as text are shown to Claude as numbered markers. */
const MARKER = /⟦(\d+)⟧/g
const LINE_BREAK = '↵'
interface Unit { key: string; from: number; to: number; /** Marker number, for objects. */ object?: number; node?: PMNode; /** Node holding the end of a word that spans several. */ last?: PMNode }
interface Line { node: PMNode; pos: number; units: Unit[] }

export interface Passage {
  /** One line per paragraph; objects appear as ⟦1⟧, line breaks as ↵. Text already marked deleted is left out. */
  text: string
  /** What each marker stands for. */
  objects: string[]
  paragraphs: number
}

const describe = (n: PMNode): string => {
  switch (n.type.name) {
    case 'image': return n.attrs.alt ? `picture: ${n.attrs.alt}` : 'picture'
    case 'footnote': return `${n.attrs.kind} reference`
    case 'field': return `automatic text, now showing "${String(n.attrs.result).slice(0, 80)}"`
    case 'equation': return `equation ${String(n.attrs.latex).slice(0, 80)}`
    case 'content_control': return 'form field'
    default: return n.type.name
  }
}
function readLines(doc: PMNode, from: number, to: number): Line[] {
  const lines: Line[] = []; let objects = 0
  doc.nodesBetween(from, to, (node, pos) => {
    if (node.type.name !== 'paragraph') return true
    const units: Unit[] = []
    // Words are read across neighbouring text nodes: formatting or a comment may start in the middle of one.
    let run: { text: string; from: number; nodes: { node: PMNode; end: number }[] } | null = null
    const flush = () => {
      if (run) { const r = run, at = (i: number) => r.nodes.find(x => i < x.end)!.node; for (const m of r.text.matchAll(WORDS)) units.push({ key: m[0], from: r.from + m.index!, to: r.from + m.index! + m[0].length, node: at(m.index!), last: at(m.index! + m[0].length - 1) }) }
      run = null
    }
    node.forEach((n, offset) => {
      const start = pos + 1 + offset, a = Math.max(start, from), b = Math.min(start + n.nodeSize, to)
      if (a >= b || n.type.name === 'bookmark' || n.marks.some(m => m.type.name === 'deletion')) return
      if (run && run.from + run.text.length !== a) flush()
      if (n.isText) { run ??= { text: '', from: a, nodes: [] }; run.text += n.text!.slice(a - start, b - start); run.nodes.push({ node: n, end: run.text.length }); return }
      flush()
      if (n.type.name === 'tab') units.push({ key: '\t', from: a, to: b, node: n })
      else if (n.type.name === 'hard_break') units.push({ key: LINE_BREAK, from: a, to: b, node: n })
      else { objects++; units.push({ key: `⟦${objects}⟧`, from: a, to: b, object: objects, node: n }) }
    })
    flush()
    // A selection that only touches the edge of a paragraph does not include it.
    if (units.length || pos + 1 >= from && pos + 1 + node.content.size <= to) lines.push({ node, pos, units })
    return false
  })
  return lines
}
export function readPassage(doc: PMNode, from: number, to: number): Passage {
  const lines = readLines(doc, from, to)
  return { text: lines.map(l => l.units.map(u => u.key).join('')).join('\n'), objects: lines.flatMap(l => l.units).filter(u => u.object).map(u => describe(u.node!)), paragraphs: lines.length }
}

const splitKeys = (text: string): string[] => {
  const out: string[] = []; let at = 0
  const words = (s: string) => { for (const m of s.matchAll(WORDS)) out.push(m[0]) }
  for (const m of text.matchAll(MARKER)) { words(text.slice(at, m.index)); out.push(m[0]); at = m.index! + m[0].length }
  words(text.slice(at)); return out
}
const cleanResult = (text: string): string[] => text.replace(/\r\n?/g, '\n').replace(/^\n+|\s+$/g, '').split(/\n+/)
const weigh = (key: string): number => key === '\n' ? 6 : /^\s/.test(key) ? 1 : /^[\p{L}\p{N}⟦]/u.test(key) ? 8 + Math.min(8, key.length) : 2
function diffKeys(a: string[], b: string[]) {
  const ids = new Map<string, number>(), id = (k: string) => { let n = ids.get(k); if (n === undefined) { n = ids.size; ids.set(k, n) } return n }
  const list = segments(alignSequences(a.map(id), b.map(id), i => weigh(a[i])), a.length, b.length)
  return tidySegments(list, (s, before, after) => {
    const keys = a.slice(s.a0, s.a1)
    if (keys.some(k => k === '\n' || k.startsWith('⟦'))) return false
    const words = keys.filter(k => /^[\p{L}\p{N}]/u.test(k)), size = (g: typeof s) => Math.max(g.a1 - g.a0, g.b1 - g.b0)
    return !words.length ? keys.length <= 2 : words.length === 1 && words[0].length <= 3 && size(before) >= 3 && size(after) >= 3
  })
}

export interface DiffPart { type: 'same' | 'add' | 'remove'; text: string }
/** Word-level difference for the preview card. */
export function rewriteDiff(original: string, result: string): DiffPart[] {
  const a = splitKeys(original), b = splitKeys(cleanResult(result).join('\n')), out: DiffPart[] = []
  const push = (type: DiffPart['type'], text: string) => { if (!text) return; const p = out.at(-1); if (p?.type === type) p.text += text; else out.push({ type, text }) }
  for (const s of diffKeys(a, b)) { if (s.equal) push('same', a.slice(s.a0, s.a1).join('')); else { push('remove', a.slice(s.a0, s.a1).join('')); push('add', b.slice(s.b0, s.b1).join('')) } }
  return out
}

/** Marks for new text: those of the text it replaces, or shared by its surroundings. Never revision marks. */
function marksFor(removed: PMNode[], before: PMNode | null | undefined, after: PMNode | null | undefined): readonly Mark[] {
  const usable = (n: PMNode) => n.marks.filter(m => !['insertion', 'deletion', 'format_change'].includes(m.type.name))
  const annotation = (m: Mark) => m.type.name === 'link' || m.type.name === 'comment'
  const texts = removed.filter(n => n.isText)
  if (texts.length) return usable(texts[0]).filter(m => !annotation(m) || texts.every(n => m.isInSet(n.marks)))
  const near = before?.isText ? before : after?.isText ? after : null
  if (!near) return []
  return usable(near).filter(m => !annotation(m) || Boolean(before && after && m.isInSet(before.marks) && m.isInSet(after.marks)))
}
function nodesFor(keys: string[], marks: readonly Mark[]): PMNode[] {
  const out: PMNode[] = []; let text = ''
  const flush = () => { if (text) out.push(schema.text(text, marks)); text = '' }
  for (const k of keys) {
    if (k === '\t' || k === LINE_BREAK) { flush(); out.push(schema.nodes[k === '\t' ? 'tab' : 'hard_break'].create(null, null, marks)) }
    // A marker Claude moved or invented has no object of its own here; the original object stays where it was.
    else if (!/^⟦\d+⟧$/.test(k)) for (const part of k.split('\t')) { if (part !== k.split('\t')[0]) { flush(); out.push(schema.nodes.tab.create(null, null, marks)) } text += part }
  }
  flush(); return out
}

/**
 * Edit `from..to` so it reads like `result` (same markers as `readPassage`). Returns the number of edits.
 * Objects whose marker is missing from the result are kept. Throws when the paragraphs can't be matched up.
 */
export function rewritePassage(tr: Transaction, from: number, to: number, result: string): number {
  const lines = readLines(tr.doc, from, to), target = cleanResult(result)
  if (!lines.length) throw new Error('There is no text to replace here.')
  // Claude trims its answer; spaces at the edges of the selection are not a change.
  if (/^\s/.test(lines[0].units[0]?.key ?? '') && !/^\s/.test(target[0])) lines[0].units.shift()
  if (/^\s/.test(lines.at(-1)!.units.at(-1)?.key ?? '')) lines.at(-1)!.units.pop()
  const parents = new Set(lines.map(l => tr.doc.resolve(l.pos).parent))
  let edits = 0
  /** Edits run from the end of the passage backwards, so earlier positions stay valid. */
  const apply = (units: (Unit | { key: '\n'; from: number; to: number; node?: undefined; object?: undefined })[], keys: string[], start: number) => {
    const list = diffKeys(units.map(u => u.key), keys)
    for (const s of [...list].reverse()) {
      if (s.equal) continue
      const gone = units.slice(s.a0, s.a1).filter(u => !u.object), added = keys.slice(s.b0, s.b1)
      const at = gone.length ? gone[0].from : s.a0 < units.length ? units[s.a0].from : units.at(-1)?.to ?? start
      const prior = units[s.a0 - 1], before = prior && 'last' in prior ? prior.last ?? prior.node : prior?.node, after = units[s.a1]?.node
      const marks = marksFor(gone.flatMap(u => u.node ? [u.node] : []), before, after)
      const whole = gone.length > 0 && gone.every((u, k) => !k || gone[k - 1].to === u.from) && !gone.some(u => u.key === '\n') && !added.includes('\n')
      const fresh = nodesFor(added, marks)
      if (!gone.length && !added.includes('\n') && !fresh.length) continue
      edits++
      if (whole) { if (fresh.length) tr.replaceWith(gone[0].from, gone.at(-1)!.to, fresh); else tr.delete(gone[0].from, gone.at(-1)!.to); continue }
      const spans: { from: number; to: number }[] = []
      for (const u of gone) { const p = spans.at(-1); if (p && p.to === u.from) p.to = u.to; else spans.push({ from: u.from, to: u.to }) }
      for (const span of spans.reverse()) tr.delete(span.from, span.to)
      const pieces: string[][] = [[]]
      for (const k of added) if (k === '\n') pieces.push([]); else pieces.at(-1)!.push(k)
      for (let k = pieces.length - 1; k >= 0; k--) {
        const nodes = nodesFor(pieces[k], marks)
        if (nodes.length) tr.insert(at, nodes)
        if (k > 0) { if (!canSplit(tr.doc, at)) throw new Error('A new paragraph can’t be added here.'); tr.split(at, 1, [{ type: schema.nodes.paragraph, attrs: { ...tr.doc.resolve(at).parent.attrs, id: newId('p'), markRevision: null, propRevision: null } }]) }
      }
    }
  }
  if (target.length === lines.length) {
    for (let i = lines.length - 1; i >= 0; i--) apply(lines[i].units, splitKeys(target[i]), Math.max(lines[i].pos + 1, from))
    return edits
  }
  const siblings = parents.size === 1 && !lines.some((l, i) => i > 0 && lines[i - 1].pos + lines[i - 1].node.nodeSize !== l.pos)
  const units: Parameters<typeof apply>[0] = []
  lines.forEach((l, i) => { if (i) units.push({ key: '\n', from: l.pos - 1, to: l.pos + 1 }); units.push(...l.units) })
  if (siblings) {
    // Pure splits or pure joins can be made in place. A mix is done paragraph by paragraph below, because one
    // paragraph mark can't record both an insertion and a deletion.
    const keys = splitKeys(target.join('\n')), changed = diffKeys(units.map(u => u.key), keys).filter(s => !s.equal)
    const joins = changed.some(s => units.slice(s.a0, s.a1).some(u => u.key === '\n')), splits = changed.some(s => keys.slice(s.b0, s.b1).includes('\n'))
    if (!joins || !splits) { apply(units, keys, Math.max(lines[0].pos + 1, from)); return edits }
  }
  const words = (keys: string[]) => Int32Array.from(keys.filter(k => /^[\p{L}\p{N}]/u.test(k)).map(hash)).sort()
  const pairs = alignBlocks(lines.map((l, i) => ({ kind: 'p', key: l.units.length ? hash(l.units.map(u => u.key).join('')) : -1 - i, words: words(l.units.map(u => u.key)) })), target.map(t => ({ kind: 'p', key: hash(t), words: words(splitKeys(t)) })), 0.3)
  if (!siblings) {
    // Paragraphs in different cells or around a table can't be added or removed: every line must find its place.
    if (pairs.length !== target.length || lines.some((l, i) => l.units.length && !pairs.some(p => p[0] === i))) throw new Error('The rewritten text has a different number of paragraphs, and this selection crosses a table. Select the text in one cell at a time, or copy the result.')
    for (const [i, j] of [...pairs].reverse()) apply(lines[i].units, splitKeys(target[j]), lines[i].pos + 1)
    return edits
  }
  // Leftover lines between two matches are taken in order; what remains is a new or a removed paragraph.
  let i = lines.length, j = target.length
  for (const [x, y] of [...pairs.reverse(), [-1, -1] as [number, number]]) {
    const olds = i - x - 1, news = j - y - 1, shared = Math.min(olds, news), after = lines[x + shared] // paragraph the extra lines follow
    if (news > olds) { const like = (after ?? lines[0]).node.attrs; tr.insert(after ? after.pos + after.node.nodeSize : lines[0].pos, target.slice(y + 1 + shared, j).map(text => schema.nodes.paragraph.create({ ...like, id: newId('p'), markRevision: null, propRevision: null }, nodesFor(splitKeys(text), [])))); edits++ }
    for (let k = i - 1; k > x + shared; k--) {
      const l = lines[k], start = l.pos + 1, end = start + l.node.content.size
      // A partly selected paragraph, or one holding a picture or note, stays; only its selected text goes.
      if (from > start || to < end || l.units.some(u => u.object)) apply(l.units, [], start)
      else { tr.delete(l.pos, l.pos + l.node.nodeSize); edits++ }
    }
    for (let k = shared; k > 0; k--) apply(lines[x + k].units, splitKeys(target[y + k]), lines[x + k].pos + 1)
    if (x >= 0) apply(lines[x].units, splitKeys(target[y]), lines[x].pos + 1)
    i = x; j = y
  }
  return edits
}
function hash(s: string): number { let h = 0; for (let i = 0; i < s.length; i++) h = Math.imul(h, 31) + s.charCodeAt(i) | 0; return h }

/** Blocks for Markdown written by Claude: fresh list numbering, no pictures, only safe links. */
export function markdownBlocks(tr: Transaction, markdown: string): PMNode[] {
  const imported = importMarkdown(markdown), ids = new Map<string, string>()
  for (const def of docAttrs(imported).numbering) if (def.id.startsWith('md-list-')) {
    // Bulleted lists have no counter to restart, so they share the document's own bullet definition.
    const own = def.kind === 'bullet' && docAttrs(tr.doc).numbering.find(d => d.id === 'bullet')
    if (own) ids.set(def.id, own.id)
    else { const id = newId('num'); ids.set(def.id, id); upsertNumbering(tr, { ...def, id }) }
  }
  const convert = (n: PMNode): PMNode => {
    if (n.isInline) return n.mark(n.marks.filter(m => m.type.name !== 'link' || /^(https?:|mailto:|tel:|#)/i.test(String(m.attrs.href))))
    const kids: PMNode[] = []; n.forEach(c => { if (c.type.name !== 'image') kids.push(convert(c)) })
    return n.type.create({ ...n.attrs, ...(ids.has(n.attrs.numId) ? { numId: ids.get(n.attrs.numId) } : {}), ...('id' in n.attrs ? { id: null } : {}) }, kids)
  }
  const out: PMNode[] = []
  imported.forEach(section => section.forEach(n => { out.push(convert(n)) }))
  return out
}
/** Whole paragraphs around a range, when they are siblings; null if the range crosses table cells. */
export function wholeParagraphs(doc: PMNode, from: number, to: number): { from: number; to: number } | null {
  const lines = readLines(doc, from, to)
  if (!lines.length) return null
  const first = lines[0], last = lines.at(-1)!
  return doc.resolve(first.pos).parent === doc.resolve(last.pos).parent ? { from: first.pos + 1, to: last.pos + last.node.nodeSize - 1 } : null
}
/** Replace the paragraphs touched by a range with new blocks. */
export function replaceParagraphs(tr: Transaction, from: number, to: number, blocks: PMNode[]): void {
  const range = wholeParagraphs(tr.doc, from, to)
  if (!range) throw new Error('This selection crosses table cells. Select the text in one cell at a time.')
  const end = range.to + 1, $end = tr.doc.resolve(end)
  // A table needs a paragraph after it so the cursor has somewhere to go.
  const list = blocks.at(-1)?.type.name === 'table' && $end.nodeAfter?.type.name !== 'paragraph' ? [...blocks, schema.nodes.paragraph.create()] : blocks
  tr.replaceWith(range.from - 1, end, list)
}
/** Insert blocks after the paragraph (or table, when `outside`) holding `pos`; returns where they start. */
export function insertBelow(tr: Transaction, pos: number, blocks: PMNode[]): number {
  const $pos = tr.doc.resolve(pos)
  let at = -1
  for (let d = $pos.depth; d > 0; d--) if ($pos.node(d).type.name === 'paragraph') { at = $pos.after(d); break }
  if (at < 0) throw new Error('Place the cursor in some text first.')
  tr.insert(at, blocks)
  return at
}
/** Plain result lines as paragraphs that look like the paragraph at `pos` (headings continue as body text). */
export function plainParagraphs(doc: PMNode, pos: number, text: string): PMNode[] {
  const $pos = doc.resolve(pos); let like: Record<string, unknown> = {}
  for (let d = $pos.depth; d > 0; d--) if ($pos.node(d).type.name === 'paragraph') { like = $pos.node(d).attrs; break }
  const heading = /^(Heading\d|Title|Subtitle)$/.test(String(like.styleId))
  const attrs = heading ? {} : { ...like, id: null, markRevision: null, propRevision: null, dropCap: null, pageBreakBefore: null }
  return cleanResult(text).map(line => schema.nodes.paragraph.create(attrs, nodesFor(splitKeys(line), [])))
}
/** Font, size, colour and language of text: looks a draft should share with the text around it. */
const LOOKS = new Set(['font_family', 'font_size', 'text_color', 'language'])
/**
 * Make drafted body text look like the body text already around `pos`: the same paragraph formatting and, when that
 * text is uniform, the same directly applied font, size and colour. Headings, lists and tables keep their own styles.
 */
export function matchSurroundings(doc: PMNode, pos: number, blocks: PMNode[]): PMNode[] {
  const $pos = doc.resolve(pos)
  let depth = $pos.depth
  while (depth > 0 && $pos.node(depth).type.name !== 'paragraph') depth--
  if (!depth) return blocks
  const parent = $pos.node(depth - 1), index = $pos.index(depth - 1)
  const isBody = (n: PMNode | null): n is PMNode => n?.type.name === 'paragraph' && !n.attrs.numId && !/^(Heading\d|Title|Subtitle|TOC\w*|Caption|Quote|IntenseQuote|List\w*)$/.test(String(n.attrs.styleId)) && n.textContent.trim().length > 0
  let like: PMNode | null = null
  for (let d = 0; d < 20 && !like; d++) for (const i of d ? [index - d, index + d] : [index]) { const n = i >= 0 && i < parent.childCount ? parent.child(i) : null; if (!like && isBody(n)) like = n }
  if (!like) return blocks
  let looks: Mark[] | null = null
  like.forEach(n => { if (!n.isText) return; const own = n.marks.filter(m => LOOKS.has(m.type.name)); looks = looks ? looks.filter(m => m.isInSet(own)) : own })
  const { id: _id, markRevision: _m, propRevision: _p, dropCap: _d, pageBreakBefore: _b, styleId, ...format } = like.attrs
  const dress = (n: PMNode): PMNode => (looks ?? []).reduce((node, mark) => node.mark(mark.addToSet(node.marks)), n)
  return blocks.map(b => {
    if (b.type.name !== 'paragraph' || b.attrs.numId || b.attrs.styleId !== 'Normal') return b
    const kids: PMNode[] = []; b.forEach(c => { kids.push(dress(c)) })
    return b.type.create({ ...b.attrs, ...format, numId: null, styleId }, kids)
  })
}
