/**
 * Word's Find and Replace: special characters, wildcards, formatting and style criteria, search areas
 * (selection, headers and footers, notes) and replacements with formatting. One replace = one transaction.
 */
import { EditorState, type Command, type Transaction } from 'prosemirror-state'
import { Fragment, Slice, type Mark, type Node as PMNode } from 'prosemirror-model'
import { schema, type BlockJSON } from '../model/schema'
import { blocksFromJSON, docAttrs, sections } from '../model/document'
import { resolveCharacterStyle, resolveParagraphStyle, type Align, type RunProps, type StyleSheet } from '../model/styles'
import { CH, compilePattern, matchText, type Pattern, type PatternMatch } from './findPattern'

export { FindPatternError } from './findPattern'

/** Formatting to look for, or to give to replacements. A property left out does not matter. */
export interface FindFormat {
  bold?: boolean; italic?: boolean; underline?: boolean; strike?: boolean; caps?: boolean; smallCaps?: boolean; hidden?: boolean
  vertAlign?: 'superscript' | 'subscript' | 'none'
  fontFamily?: string; fontSize?: number; color?: string; /** A color, or 'any' / 'none'. */ highlight?: string
  styleId?: string; charStyleId?: string; align?: Align
}
export type FindScope = 'main' | 'selection' | 'headersFooters' | 'notes' | 'everywhere'
export interface FindSpec {
  query: string
  syntax?: 'text' | 'wildcards' | 'regex'
  caseSensitive?: boolean; wholeWord?: boolean; matchPrefix?: boolean; matchSuffix?: boolean
  format?: FindFormat | null
  scope?: FindScope
  /** The searched part of the main text for scope 'selection'. */
  range?: { from: number; to: number } | null
}
/** Text outside the body: positions inside it are those of its own editor (the blocks in one section). */
export type Story = { kind: 'headers' | 'footers'; sectionId: string; variant: 'default' | 'first' | 'even' } | { kind: 'note'; pos: number; note: 'footnote' | 'endnote' }
export interface FindMatch { from: number; to: number; story?: Story; groups?: ({ from: number; to: number } | null)[] }

export const hasFormat = (f: FindFormat | null | undefined): f is FindFormat => Boolean(f && Object.values(f).some(v => v !== undefined))
const paragraphOnly = (f: FindFormat): boolean => !Object.entries(f).some(([k, v]) => v !== undefined && k !== 'styleId' && k !== 'align')

/** One character per position of the paragraph's content, cached per immutable node. */
const texts = new WeakMap<PMNode, string>()
export function searchText(p: PMNode): string {
  let s = texts.get(p)
  if (s === undefined) {
    s = ''
    p.forEach(n => {
      const name = n.type.name
      if (n.marks.some(m => m.type.name === 'deletion')) s += CH.none.repeat(n.nodeSize)
      else if (n.isText) s += n.text!
      else s += (name === 'tab' ? '\t' : name === 'hard_break' ? n.attrs.type === 'page' ? CH.page : n.attrs.type === 'column' ? CH.column : CH.line
        : name === 'image' || name === 'shape' || name === 'chart' ? CH.graphic : name === 'footnote' ? n.attrs.kind === 'endnote' ? CH.endnote : CH.footnote : name === 'field' ? CH.field : CH.none).padEnd(n.nodeSize, CH.none)
    })
    texts.set(p, s)
  }
  return s
}

/** Effective character formatting of marks in a paragraph style (style chain, then direct formatting). */
function runOf(styles: StyleSheet, base: RunProps, marks: readonly Mark[]): RunProps & { charStyleId?: string } {
  const cs = marks.find(m => m.type.name === 'char_style')?.attrs.styleId as string | undefined
  const r: RunProps & { charStyleId?: string } = { ...base, ...(cs ? resolveCharacterStyle(styles, cs) : {}), charStyleId: cs }
  for (const m of marks) switch (m.type.name) {
    case 'bold': r.bold = true; break
    case 'italic': r.italic = true; break
    case 'underline': r.underline = m.attrs.style; break
    case 'strike': r.strike = true; break
    case 'vert_align': r.vertAlign = m.attrs.value; break
    case 'font_family': r.fontFamily = m.attrs.name; break
    case 'font_size': r.fontSize = m.attrs.size; break
    case 'text_color': r.color = m.attrs.color; break
    case 'highlight': r.highlight = m.attrs.color; break
    case 'caps': r.caps = true; break
    case 'small_caps': r.smallCaps = true; break
    case 'hidden': r.hidden = true; break
  }
  for (const off of (marks.find(m => m.type.name === 'run_off')?.attrs.props ?? []) as string[]) {
    if (off === 'underline') r.underline = 'none'; else if (off === 'vert_align') delete r.vertAlign; else if (off === 'small_caps') r.smallCaps = false
    else if (off === 'strike') { r.strike = false; r.doubleStrike = false } else (r as Record<string, unknown>)[off] = false
  }
  return r
}
const same = (a: string | undefined | null, b: string): boolean => (a ?? '').toLowerCase() === b.toLowerCase()
function runMatches(r: RunProps & { charStyleId?: string }, f: FindFormat): boolean {
  const flag = (want: boolean | undefined, has: unknown): boolean => want === undefined || want === Boolean(has)
  return flag(f.bold, r.bold) && flag(f.italic, r.italic) && flag(f.underline, r.underline && r.underline !== 'none') && flag(f.strike, r.strike || r.doubleStrike)
    && flag(f.caps, r.caps) && flag(f.smallCaps, r.smallCaps) && flag(f.hidden, r.hidden)
    && (f.vertAlign === undefined || (f.vertAlign === 'none' ? !r.vertAlign : r.vertAlign === f.vertAlign))
    && (f.fontFamily === undefined || same(r.fontFamily, f.fontFamily)) && (f.fontSize === undefined || Math.abs((r.fontSize ?? 12) - f.fontSize) < 0.01)
    && (f.color === undefined || same(r.color, f.color)) && (f.highlight === undefined || (f.highlight === 'any' ? Boolean(r.highlight) : f.highlight === 'none' ? !r.highlight : same(r.highlight, f.highlight)))
    && (f.charStyleId === undefined || r.charStyleId === f.charStyleId)
}

/** Which characters of a paragraph have the wanted formatting: null = all, false = none. */
type Mask = (p: PMNode) => Uint8Array | null | false
function formatMask(styles: StyleSheet, f: FindFormat | null | undefined): Mask {
  if (!hasFormat(f)) return () => null
  const runs = !paragraphOnly(f), bases = new Map<string, { run: RunProps; align: Align }>()
  return p => {
    let base = bases.get(p.attrs.styleId)
    if (!base) { const s = resolveParagraphStyle(styles, p.attrs.styleId); bases.set(p.attrs.styleId, (base = { run: s.run, align: s.para.align ?? 'left' })) }
    if (f.styleId !== undefined && p.attrs.styleId !== f.styleId) return false
    if (f.align !== undefined && (p.attrs.align ?? base.align) !== f.align) return false
    if (!runs) return null
    const out = new Uint8Array(p.content.size)
    let any = false
    p.forEach((n, offset) => { if (runMatches(runOf(styles, base.run, n.marks), f)) { any = true; out.fill(1, offset, offset + n.nodeSize) } })
    return any ? out : false
  }
}

/** Paragraphs that follow each other in one container, for patterns that contain ^p. */
interface Chunk { text: string; mask: Uint8Array | null; paras: { at: number; pos: number; size: number }[] }
function joinedChunks(doc: PMNode, mask: Mask): Chunk[] {
  const out: Chunk[] = []
  const visit = (parent: PMNode, start: number): void => {
    let group: { p: PMNode; pos: number }[] = []
    const flush = (): void => {
      if (!group.length) return
      const masks = group.map(g => mask(g.p)), needs = masks.some(m => m !== null)
      let text = ''
      const paras: Chunk['paras'] = [], allowed: number[] = []
      group.forEach(({ p, pos }, i) => {
        const t = searchText(p), m = masks[i]
        paras.push({ at: text.length, pos: pos + 1, size: t.length })
        text += t
        if (needs) for (let k = 0; k < t.length; k++) allowed.push(m === null ? 1 : m === false ? 0 : m[k])
        if (i < group.length - 1) { text += CH.para; if (needs) allowed.push(m === false ? 0 : 1) }
      })
      out.push({ text, mask: needs ? Uint8Array.from(allowed) : null, paras })
      group = []
    }
    parent.forEach((n, offset) => {
      if (n.type.name === 'paragraph') { group.push({ p: n, pos: start + offset }); return }
      flush()
      if (!n.isLeaf) visit(n, start + offset + 1)
    })
    flush()
  }
  visit(doc, 0)
  return out
}
function chunkPos(c: Chunk, i: number, end: boolean): number {
  let lo = 0, hi = c.paras.length - 1
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (c.paras[mid].at <= i) lo = mid; else hi = mid - 1 }
  const p = c.paras[lo], k = i - p.at
  // Just past a paragraph mark is the start of the next paragraph.
  return !end && k > p.size ? c.paras[lo + 1].pos : p.pos + k
}

/** Matches in one document (the body, or a header/note built as its own document). */
function searchDoc(doc: PMNode, spec: FindSpec, pattern: Pattern | null, styles: StyleSheet): FindMatch[] {
  const out: FindMatch[] = [], mask = formatMask(styles, spec.format)
  if (!pattern) {
    // Formatting alone: whole stretches of text that have it.
    doc.descendants((p, pos) => {
      if (p.type.name !== 'paragraph') return true
      const m = mask(p), text = searchText(p)
      if (m === false || !text) return false
      let from = -1
      for (let i = 0; i <= text.length; i++) {
        const on = i < text.length && (m === null || m[i] === 1) && text[i] !== CH.none
        if (on && from < 0) from = i
        if (!on && from >= 0) { out.push({ from: pos + 1 + from, to: pos + 1 + i }); from = -1 }
      }
      return false
    })
    return out
  }
  const add = (m: PatternMatch, at: (i: number, end: boolean) => number): void => {
    out.push({ from: at(m.start, false), to: at(m.end, false), ...(m.groups.length ? { groups: m.groups.map(([a, b]) => a < 0 || b < 0 ? null : { from: at(a, false), to: at(b, a !== b) }) } : {}) })
  }
  if (pattern.acrossParagraphs) {
    for (const c of joinedChunks(doc, mask)) for (const m of matchText(pattern, c.text, c.mask)) add(m, (i, end) => chunkPos(c, i, end))
    return out
  }
  doc.descendants((p, pos) => {
    if (p.type.name !== 'paragraph') return true
    const text = searchText(p)
    if (!text) return false
    const m = mask(p)
    if (m !== false) for (const hit of matchText(pattern, text, m)) add(hit, i => pos + 1 + i)
    return false
  })
  return out
}

/** Story content as the document its editor shows (main attributes, one section). */
export function storyDoc(main: PMNode, blocks: BlockJSON[]): PMNode {
  return schema.nodes.doc.create(main.attrs, [schema.nodes.section.create(null, blocksFromJSON(blocks))])
}
const sameStory = (a: Story | undefined, b: Story | undefined): boolean => a === b || Boolean(a && b && a.kind === b.kind && (a.kind === 'note' ? a.pos === (b as typeof a).pos : a.sectionId === (b as typeof a).sectionId && a.variant === (b as typeof a).variant))
export { sameStory }
function storiesOf(doc: PMNode, scope: FindScope): { story: Story; blocks: BlockJSON[] }[] {
  const out: { story: Story; blocks: BlockJSON[] }[] = []
  if (scope === 'headersFooters' || scope === 'everywhere') for (const s of sections(doc)) for (const kind of ['headers', 'footers'] as const) for (const variant of ['default', 'first', 'even'] as const) {
    const blocks = s.attrs[kind]?.[variant]
    if (blocks) out.push({ story: { kind, sectionId: s.attrs.id!, variant }, blocks })
  }
  if (scope === 'notes' || scope === 'everywhere') doc.descendants((n, pos) => { if (n.type.name === 'footnote') out.push({ story: { kind: 'note', pos, note: n.attrs.kind }, blocks: n.attrs.content }) })
  return out
}
const storyDocs = new WeakMap<object, { attrs: unknown; doc: PMNode }>()
function cachedStoryDoc(main: PMNode, blocks: BlockJSON[]): PMNode {
  const hit = storyDocs.get(blocks)
  if (hit?.attrs === main.attrs) return hit.doc
  const doc = storyDoc(main, blocks)
  storyDocs.set(blocks, { attrs: main.attrs, doc })
  return doc
}

/** Everything that matches, in document order (body first). Throws FindPatternError for a pattern that can't be read. */
export function findMatches(doc: PMNode, spec: FindSpec): FindMatch[] {
  if (!spec.query && !hasFormat(spec.format)) return []
  const pattern = spec.query ? compilePattern(spec.query, spec) : null, { styles } = docAttrs(doc), scope = spec.scope ?? 'main'
  let out: FindMatch[] = []
  if (scope === 'main' || scope === 'selection' || scope === 'everywhere') out = searchDoc(doc, spec, pattern, styles)
  if (scope === 'selection') { const r = spec.range; out = r ? out.filter(m => m.from >= r.from && m.to <= r.to) : [] }
  for (const { story, blocks } of storiesOf(doc, scope)) for (const m of searchDoc(cachedStoryDoc(doc, blocks), spec, pattern, styles)) out.push({ ...m, story })
  return out
}
/** The document a match's positions belong to. */
export function matchDoc(doc: PMNode, m: Pick<FindMatch, 'story'>): PMNode {
  if (!m.story) return doc
  const blocks = m.story.kind === 'note' ? doc.nodeAt(m.story.pos)?.attrs.content as BlockJSON[] : sections(doc).find(s => s.attrs.id === (m.story as { sectionId: string }).sectionId)?.attrs[m.story.kind]?.[m.story.variant]
  return cachedStoryDoc(doc, blocks ?? [])
}

// ---------- replacing ----------
type Part = { text: string } | { node: 'tab' | 'line' | 'page' | 'column' | 'para' } | { found: true } | { group: number }
const CODES: Record<string, Part> = { p: { node: 'para' }, t: { node: 'tab' }, l: { node: 'line' }, m: { node: 'page' }, n: { node: 'column' }, s: { text: '\u00a0' }, '~': { text: '\u2011' }, '-': { text: '\u00ad' }, '+': { text: '—' }, '=': { text: '–' }, '^': { text: '^' }, '&': { found: true } }
/** "Replace with" text as parts: ^codes, \1 with wildcards, $1 with regular expressions. */
export function parseReplacement(s: string, syntax: FindSpec['syntax'] = 'text'): Part[] {
  const out: Part[] = []
  const text = (t: string): void => { const last = out.at(-1); if (last && 'text' in last) last.text += t; else out.push({ text: t }) }
  const add = (p: Part): void => { if ('text' in p) text(p.text); else out.push(p) }
  for (let i = 0; i < s.length; i++) {
    const rest = s.slice(i)
    let m: RegExpExecArray | null
    if ((m = /^\^(?:u(\d{1,5})|0(\d{3})|(\d{2,3}))/.exec(rest))) { const c = Number(m[1] ?? m[2] ?? m[3]); add(c === 13 ? CODES.p : c === 9 ? CODES.t : c === 11 ? CODES.l : c === 12 ? CODES.m : { text: String.fromCharCode(c) }); i += m[0].length - 1 }
    else if (s[i] === '^' && CODES[s[i + 1]]) add(CODES[s[++i]])
    else if (syntax === 'wildcards' && (m = /^\\([1-9])/.exec(rest))) { out.push({ group: Number(m[1]) }); i++ }
    else if (syntax === 'regex' && (m = /^\$(?:([1-9])|&)/.exec(rest))) { out.push(m[1] ? { group: Number(m[1]) } : { found: true }); i++ }
    else if (syntax === 'regex' && (m = /^\\([nt\\])/.exec(rest))) { add(m[1] === 'n' ? CODES.p : m[1] === 't' ? CODES.t : { text: '\\' }); i++ }
    else if (syntax === 'wildcards' && s[i] === '\\' && s[i + 1] === '\\') { text('\\'); i++ }
    else if (s[i] === '\t') out.push({ node: 'tab' })
    else if (s[i] === '\n') out.push({ node: 'para' })
    else text(s[i])
  }
  return out
}
/** As in Word, a replacement follows the capitals of what it replaces when case doesn't matter. */
function followCase(found: string, text: string): string {
  const letters = found.replace(/[^\p{L}]/gu, '')
  if (!letters) return text
  if (letters.length > 1 && letters === letters.toUpperCase() && letters !== letters.toLowerCase()) return text.toUpperCase()
  if (/^\P{L}*\p{Lu}/u.test(found) && letters.slice(1) === letters.slice(1).toLowerCase()) return text.replace(/\p{L}/u, c => c.toUpperCase())
  return text
}

const OFF: Partial<Record<keyof FindFormat, [mark: string, prop: string]>> = { bold: ['bold', 'bold'], italic: ['italic', 'italic'], underline: ['underline', 'underline'], strike: ['strike', 'strike'], caps: ['caps', 'caps'], smallCaps: ['small_caps', 'small_caps'], hidden: ['hidden', 'hidden'] }
/** Give [from, to) this formatting; styles and alignment go to the paragraphs it touches. */
function applyFormat(tr: Transaction, from: number, to: number, f: FindFormat): void {
  const { marks } = schema
  if (to > from) {
    const setOff = (prop: string, off: boolean): void => {
      const runs: { from: number; to: number; props: string[] }[] = []
      tr.doc.nodesBetween(from, to, (n, pos) => { if (!n.isInline) return true; const props = (n.marks.find(m => m.type === marks.run_off)?.attrs.props ?? []) as string[]; if (off !== props.includes(prop)) runs.push({ from: Math.max(from, pos), to: Math.min(to, pos + n.nodeSize), props: off ? [...props, prop] : props.filter(x => x !== prop) }); return false })
      for (const r of runs) { tr.removeMark(r.from, r.to, marks.run_off); if (r.props.length) tr.addMark(r.from, r.to, marks.run_off.create({ props: r.props })) }
    }
    const set = (name: string, attrs: Record<string, unknown> | null): void => { tr.removeMark(from, to, marks[name]); if (attrs) tr.addMark(from, to, marks[name].create(attrs)) }
    for (const [key, [mark, prop]] of Object.entries(OFF) as [keyof FindFormat, [string, string]][]) if (f[key] !== undefined) { set(mark, f[key] ? {} : null); setOff(prop, !f[key]) }
    if (f.vertAlign !== undefined) { set('vert_align', f.vertAlign === 'none' ? null : { value: f.vertAlign }); setOff('vert_align', f.vertAlign === 'none') }
    if (f.fontFamily !== undefined) set('font_family', { name: f.fontFamily })
    if (f.fontSize !== undefined) set('font_size', { size: f.fontSize })
    if (f.color !== undefined) set('text_color', { color: f.color })
    if (f.highlight !== undefined) set('highlight', f.highlight === 'none' ? null : { color: f.highlight === 'any' ? '#FFFF00' : f.highlight })
    if (f.charStyleId !== undefined) set('char_style', { styleId: f.charStyleId })
  }
  if (f.styleId !== undefined || f.align !== undefined) tr.doc.nodesBetween(from, Math.max(from, to), (n, pos) => {
    if (n.type.name !== 'paragraph') return true
    tr.setNodeMarkup(pos, undefined, { ...n.attrs, ...(f.styleId !== undefined ? { styleId: f.styleId } : {}), ...(f.align !== undefined ? { align: f.align } : {}) })
    return false
  })
}

export interface ReplaceSpec { text: string; format?: FindFormat | null; /** Default: follow the capitals of what is replaced when case doesn't matter, as in Word. */ followCase?: boolean }
/** Replaces matches (positions of `tr.doc` before this call, in order) back to front. */
function replaceIn(tr: Transaction, matches: FindMatch[], spec: FindSpec, replacement: ReplaceSpec): void {
  const parts = parseReplacement(replacement.text, spec.syntax), format = hasFormat(replacement.format) ? replacement.format : null
  // Word: nothing to replace with but formatting chosen = keep the text, change its look.
  const keep = !replacement.text && format !== null, follow = replacement.followCase !== false && (spec.syntax ?? 'text') === 'text' && !spec.caseSensitive
  const doc = tr.doc
  for (let i = matches.length - 1; i >= 0; i--) {
    const m = matches[i]
    if (keep) { applyFormat(tr, m.from, m.to, format!); continue }
    const first = doc.nodeAt(m.from), marks = (first?.isInline ? first.marks : doc.resolve(m.from).marks()).filter(x => x.type.name !== 'deletion' && x.type.name !== 'insertion')
    const found = doc.textBetween(m.from, m.to, '\n'), lines: PMNode[][] = [[]]
    const text = (s: string): void => { if (s) lines.at(-1)!.push(schema.text(s, marks)) }
    const copy = (from: number, to: number): void => {
      if (doc.resolve(from).sameParent(doc.resolve(to))) doc.slice(from, to).content.forEach(n => lines.at(-1)!.push(n))
      else doc.textBetween(from, to, '\n').split('\n').forEach((s, k) => { if (k) lines.push([]); text(s) })
    }
    for (const p of parts) {
      if ('text' in p) text(follow ? followCase(found, p.text) : p.text)
      else if ('found' in p) copy(m.from, m.to)
      else if ('group' in p) { const g = m.groups?.[p.group - 1]; if (g) copy(g.from, g.to) }
      else if (p.node === 'para') lines.push([])
      else lines.at(-1)!.push(p.node === 'tab' ? schema.nodes.tab.create(null, null, marks) : schema.nodes.hard_break.create({ type: p.node === 'line' ? 'line' : p.node }, null, marks))
    }
    let end: number
    if (lines.length === 1) { const f = Fragment.from(lines[0]); if (f.size) tr.replaceWith(m.from, m.to, f); else tr.delete(m.from, m.to); end = m.from + f.size } else {
      const $f = doc.resolve(m.from), para = $f.parent
      const paras = lines.map((l, k) => para.type.create({ ...para.attrs, ...(k ? { id: null } : {}) }, l))
      const slice = new Slice(Fragment.from(paras), 1, 1)
      tr.replace(m.from, m.to, slice)
      end = m.from + slice.size
    }
    if (format) applyFormat(tr, m.from, end, format)
  }
}

/** Replace these matches (from `findMatches` on the same document) in one step. */
export function replaceMatches(matches: FindMatch[], spec: FindSpec, replacement: ReplaceSpec): Command {
  return (state, dispatch) => {
    if (!matches.length) return false
    if (!dispatch) return true
    const tr = state.tr, stories: { story: Story; matches: FindMatch[] }[] = []
    for (const m of matches) if (m.story) { const s = stories.find(x => sameStory(x.story, m.story)); if (s) s.matches.push(m); else stories.push({ story: m.story, matches: [m] }) }
    // Stories live in attributes, so changing them moves nothing in the body: do them first.
    for (const s of stories) {
      const sub = EditorState.create({ doc: matchDoc(state.doc, s) }).tr
      replaceIn(sub, s.matches, spec, replacement)
      const blocks = (sub.doc.firstChild!.content.toJSON() ?? []) as BlockJSON[]
      if (s.story.kind === 'note') tr.setNodeAttribute(s.story.pos, 'content', blocks)
      else { const sec = sections(tr.doc).find(x => x.attrs.id === (s.story as { sectionId: string }).sectionId)!; tr.setNodeAttribute(sec.pos, s.story.kind, { ...sec.attrs[s.story.kind], [s.story.variant]: blocks }) }
    }
    replaceIn(tr, matches.filter(m => !m.story), spec, replacement)
    dispatch(tr)
    return true
  }
}

const LABELS: Partial<Record<keyof FindFormat, [on: string, off: string]>> = { bold: ['Bold', 'Not Bold'], italic: ['Italic', 'Not Italic'], underline: ['Underline', 'No underline'], strike: ['Strikethrough', 'Not Strikethrough'], caps: ['All caps', 'Not All caps'], smallCaps: ['Small caps', 'Not Small caps'], hidden: ['Hidden', 'Not Hidden'] }
/** "Font: Arial, 12 pt, Bold, Style: Heading 1" */
export function describeFormat(f: FindFormat | null | undefined, styles: StyleSheet): string {
  if (!hasFormat(f)) return ''
  const name = (id: string): string => styles.styles.find(s => s.id === id)?.name ?? id
  const out: string[] = []
  if (f.fontFamily) out.push(`Font: ${f.fontFamily}`)
  if (f.fontSize) out.push(`${f.fontSize} pt`)
  for (const [k, [on, off]] of Object.entries(LABELS) as [keyof FindFormat, [string, string]][]) if (f[k] !== undefined) out.push(f[k] ? on : off)
  if (f.vertAlign) out.push(f.vertAlign === 'none' ? 'Not Superscript/Subscript' : f.vertAlign === 'superscript' ? 'Superscript' : 'Subscript')
  if (f.color) out.push(`Color: ${f.color}`)
  if (f.highlight) out.push(f.highlight === 'any' ? 'Highlight' : f.highlight === 'none' ? 'Not Highlight' : `Highlight: ${f.highlight}`)
  if (f.align) out.push({ left: 'Left', center: 'Centered', right: 'Right', justify: 'Justified' }[f.align as string] ?? String(f.align))
  if (f.styleId) out.push(`Style: ${name(f.styleId)}`)
  if (f.charStyleId) out.push(`Style: ${name(f.charStyleId)}`)
  return out.join(', ')
}
