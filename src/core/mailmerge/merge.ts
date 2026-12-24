/**
 * The merge itself: a main document plus records -> one document with a section per record, or one document each.
 * Works in small slices with a `pause` between them, so thousands of records do not block the caller.
 */
import { Fragment, type Mark, type Node as PMNode } from 'prosemirror-model'
import { schema, type BlockJSON, type HeaderFooterSet } from '../model/schema'
import { docAttrs, newId, textWithTabs, type DocAttrs } from '../model/document'
import type { NumberingDef } from '../model/numbering'
import { evaluate, isMergeField, type MergeCursor } from './fields'
import { activeRows, type RecipientList } from './recipients'

export type MergeKind = 'letters' | 'envelopes' | 'labels' | 'directory'
export interface MergeOptions {
  kind?: MergeKind
  /** Positions in the merge order (0-based); default all included records. */
  range?: { from: number; to: number }
  now?: Date
  onProgress?: (done: number, total: number) => void
  /** Awaited between slices of work; throw or set `signal.aborted` to stop. */
  pause?: () => Promise<void>
  signal?: { readonly aborted: boolean }
}
export class MergeCancelled extends Error { constructor() { super('The merge was cancelled.'); this.name = 'MergeCancelled' } }

const REFERENCES = /^(\s*(?:REF|PAGEREF|NOTEREF)\s+)"?([^\s"]+)"?/i
const paragraph = (attrs = {}) => schema.nodes.paragraph.create(attrs)

export function hasMergeFields(doc: PMNode): boolean {
  let found = false
  const json = (v: unknown): boolean => /"fieldType":"(MERGEFIELD|ADDRESSBLOCK|GREETINGLINE|IF|SKIPIF|NEXT|NEXTIF|MERGEREC|MERGESEQ)"/.test(JSON.stringify(v))
  doc.descendants(n => {
    if (found) return false
    if (n.type.name === 'field' && isMergeField(n.attrs.fieldType)) found = true
    else if (n.type.name === 'section') found = json([n.attrs.headers, n.attrs.footers])
    else if (n.type.name === 'footnote') found = json(n.attrs.content)
    return !found
  })
  return found
}
/** Names used by MERGEFIELD codes (nested ones too), in order. */
export function usedFields(doc: PMNode): string[] {
  const names = new Set<string>()
  const scan = (code: string) => { for (const m of code.matchAll(/MERGEFIELD\s+(?:"([^"]+)"|([^\s{}\\]+))/gi)) names.add(m[1] ?? m[2]) }
  const visit = (n: PMNode): void => { n.descendants(c => {
    if (c.type.name === 'field') scan(String(c.attrs.instruction))
    else if (c.type.name === 'section') for (const set of [c.attrs.headers, c.attrs.footers] as HeaderFooterSet[]) for (const blocks of Object.values(set ?? {})) for (const b of blocks as BlockJSON[]) visit(schema.nodeFromJSON(b))
    else if (c.type.name === 'footnote') for (const b of c.attrs.content as BlockJSON[]) visit(schema.nodeFromJSON(b))
  }) }
  visit(doc)
  return [...names]
}

/** One pass of the main document for one record. */
class RecordPass {
  skipped = false
  private exhausted = false
  private ids = new Map<string, string>()
  constructor(readonly cursor: MergeCursor, private readonly n: number, private readonly main: Compiled) {}

  private id(old: unknown, prefix: string): string {
    if (typeof old !== 'string' || !old) return newId(prefix)
    let fresh = this.ids.get(old)
    if (!fresh) this.ids.set(old, fresh = newId(prefix))
    return fresh
  }
  private bookmark(name: string): string { if (!this.n) return name; const tail = `_${this.n + 1}`; return name.slice(0, 40 - tail.length) + tail }
  numId(id: string | null): string | null { return id && this.n && this.main.numbered.has(id) ? `${id}~${this.n + 1}` : id }

  private mark(m: Mark): Mark | null {
    if (m.type.name === 'comment') return null
    if (m.type.name === 'link' && String(m.attrs.href).startsWith('#')) return m.type.create({ ...m.attrs, href: '#' + this.target(String(m.attrs.href).slice(1)) })
    return m
  }
  /** Links and references point into the same letter: at its copy of the bookmark, or of the block with that id. */
  private target(name: string): string { return this.main.bookmarks.has(name.toLowerCase()) ? this.bookmark(name) : this.main.ids.has(name) ? this.id(name, 'p') : name }

  private inline(node: PMNode): PMNode[] {
    const marks = node.marks.map(m => this.mark(m)).filter((m): m is Mark => !!m)
    if (node.isText) return [node.mark(marks)]
    const a = node.attrs
    switch (node.type.name) {
      case 'field': {
        if (isMergeField(a.fieldType)) {
          const { text, skip, next } = evaluate(String(a.instruction || a.fieldType), this.cursor)
          if (skip) this.skipped = true
          if (next) { this.cursor.index++; if (this.cursor.index >= this.cursor.rows.length) this.exhausted = true }
          return lines(text).map(n => n.mark(marks))
        }
        const ref = REFERENCES.exec(String(a.instruction))
        const instruction = ref ? ref[1] + this.target(ref[2]) + String(a.instruction).slice(ref[0].length) : a.instruction
        return [node.type.create({ ...a, instruction }, null, marks)]
      }
      case 'bookmark': return [node.type.create({ ...a, name: this.bookmark(a.name) }, null, marks)]
      case 'footnote': return [node.type.create({ ...a, id: this.id(a.id, 'fn'), content: this.story(a.content) }, null, marks)]
      default: return ['id' in a ? node.type.create({ ...a, id: this.id(a.id, node.type.name === 'content_control' ? 'cc' : 'o') }, null, marks) : node.mark(marks)]
    }
  }
  block(node: PMNode): PMNode {
    const name = node.type.name
    if (name === 'paragraph') {
      const content: PMNode[] = []; node.forEach(c => content.push(...this.inline(c)))
      return node.type.create({ ...node.attrs, id: this.id(node.attrs.id, 'p'), numId: this.numId(node.attrs.numId) }, Fragment.fromArray(joinText(content)))
    }
    if (name === 'toc') return node.type.create({ ...node.attrs, id: this.id(node.attrs.id, 'toc'), entries: (node.attrs.entries as { target?: string }[]).map(e => e.target ? { ...e, target: this.target(e.target) } : e) })
    if (!node.isTextblock && node.childCount) {
      const children: PMNode[] = []; node.forEach(c => children.push(this.block(c)))
      // A label with no record left stays empty instead of repeating the fixed text around the fields.
      const content = name === 'table_cell' && this.exhausted ? [paragraph({ ...node.firstChild!.attrs, id: newId('p') })] : children
      return node.type.create(name === 'table' ? { ...node.attrs, id: this.id(node.attrs.id, 't') } : node.attrs, content)
    }
    return node
  }
  story(blocks: BlockJSON[]): BlockJSON[] { return blocks.map(b => this.block(schema.nodeFromJSON(b)).toJSON() as BlockJSON) }
}
/** Line breaks inside a value stay inside the paragraph; tabs become tab nodes. */
const lines = (text: string): PMNode[] => text.split('\n').flatMap((line, i) => [...(i ? [schema.nodes.hard_break.create()] : []), ...textWithTabs(line)])
function joinText(nodes: PMNode[]): PMNode[] {
  const out: PMNode[] = []
  for (const n of nodes) { const last = out.at(-1); if (last?.isText && n.isText && last.sameMarkup(n)) out[out.length - 1] = schema.text(last.text! + n.text!, last.marks); else out.push(n) }
  return out
}

interface Compiled {
  attrs: DocAttrs
  /** Ordered lists used in the body: every letter starts them again. */
  numbered: Set<string>
  bookmarks: Set<string>
  ids: Set<string>
  fieldsInStories: boolean
}
function compile(doc: PMNode, kind?: MergeKind): Compiled {
  const attrs = docAttrs(doc), numbered = new Set<string>(), bookmarks = new Set<string>(), ids = new Set<string>()
  const ordered = new Set(attrs.numbering.filter(n => n.kind !== 'bullet').map(n => n.id))
  doc.descendants(n => {
    if (typeof n.attrs.id === 'string') ids.add(n.attrs.id)
    if (kind !== 'directory' && n.attrs.numId && ordered.has(n.attrs.numId)) numbered.add(n.attrs.numId)
    if (n.type.name === 'bookmark') bookmarks.add(String(n.attrs.name).toLowerCase())
  })
  let fieldsInStories = false
  doc.forEach(s => { if (/"type":"field"/.test(JSON.stringify([s.attrs.headers, s.attrs.footers])) && hasMergeFields(schema.nodes.doc.create(doc.attrs, [s.type.create(s.attrs, [paragraph()])]))) fieldsInStories = true })
  return { attrs, numbered, bookmarks, ids, fieldsInStories }
}
function sectionsFor(doc: PMNode, compiled: Compiled, pass: RecordPass, first: boolean): PMNode[] {
  const out: PMNode[] = []
  const later = new Set<string>()
  doc.forEach((s, _o, i) => { if (i) for (const k of ['headers', 'footers']) for (const v of Object.keys(s.attrs[k] ?? {})) later.add(`${k}.${v}`) })
  doc.forEach((section, _offset, i) => {
    const a = { ...section.attrs, id: newId('s') } as Record<string, unknown>
    for (const key of ['headers', 'footers'] as const) {
      const set = (section.attrs[key] ?? {}) as HeaderFooterSet
      // Without fields in them, later letters inherit the headers of the first one: a merge of thousands keeps one header part.
      if (!first && doc.childCount === 1 && !compiled.fieldsInStories) { a[key] = {}; continue }
      const next: HeaderFooterSet = {}
      for (const [variant, blocks] of Object.entries(set)) next[variant as keyof HeaderFooterSet] = pass.story(blocks as BlockJSON[])
      if (!first && i === 0) for (const v of ['default', 'first', 'even'] as const) if (!next[v] && later.has(`${key}.${v}`)) next[v] = [paragraph().toJSON() as BlockJSON]
      a[key] = next
    }
    if (i === 0) { a.pageNumberStart = section.attrs.pageNumberStart ?? 1; if (!first && a.breakType === 'continuous') a.breakType = 'nextPage' }
    const blocks: PMNode[] = []; section.forEach(b => blocks.push(pass.block(b)))
    out.push(section.type.create(a, blocks))
  })
  return out
}
const mergedAttrs = (attrs: DocAttrs, numbering: NumberingDef[]): DocAttrs => ({
  ...attrs, numbering, comments: [], settings: { ...attrs.settings, trackChanges: false, protection: null },
  metadata: { ...attrs.metadata, created: new Date().toISOString(), modified: new Date().toISOString(), revision: 1 }
})

export interface MergeRecord { doc: PMNode; /** Position in the merge order of the first record used. */ index: number; row: number }
/** One document per record (or per sheet of labels), in order. Records skipped by a rule are left out. */
export async function* mergeEach(doc: PMNode, list: RecipientList, options: MergeOptions = {}): AsyncGenerator<MergeRecord> {
  const compiled = compile(doc)
  for await (const p of paced(passes(doc, compiled, list, options, true), options)) yield { doc: schema.nodes.doc.create(mergedAttrs(compiled.attrs, compiled.attrs.numbering), p.sections), index: p.index, row: p.row }
}
interface Pass { sections: PMNode[]; index: number; row: number; n: number }
/** Hand control back to the caller's window between slices of about 12 ms. */
async function* paced(source: Iterable<Pass | null>, options: MergeOptions): AsyncGenerator<Pass> {
  let tick = Date.now()
  for (const p of source) {
    if (p) yield p
    if (options.pause && Date.now() - tick > 12) { await options.pause(); tick = Date.now() }
  }
}
/** One item per record; null for a record left out by a rule. */
function* passes(doc: PMNode, compiled: Compiled, list: RecipientList, options: MergeOptions, separate: boolean): Generator<Pass | null> {
  const rows = activeRows(list), from = Math.max(0, options.range?.from ?? 0), end = Math.min(rows.length, (options.range?.to ?? rows.length - 1) + 1)
  if (from >= end) throw new Error(rows.length ? 'There are no records in this range.' : 'No recipients are included in the merge.')
  const cursor: MergeCursor = { list, rows: rows.slice(0, end), index: from, sequence: 1, now: options.now }
  let n = 0
  while (cursor.index < end) {
    if (options.signal?.aborted) throw new MergeCancelled()
    const index = cursor.index, pass = new RecordPass(cursor, separate ? 0 : n, compiled)
    const sections = sectionsFor(doc, compiled, pass, separate || n === 0)
    if (pass.skipped) cursor.index = index
    cursor.index++; cursor.sequence++
    options.onProgress?.(Math.min(cursor.index, end) - from, end - from)
    if (pass.skipped) { cursor.sequence--; yield null } else yield { sections, index, row: rows[index], n: n++ }
  }
  if (options.signal?.aborted) throw new MergeCancelled()
}
/** Everything in one new document. Letters, envelopes and label sheets start a new section each; a directory runs on. */
export async function mergeToDocument(doc: PMNode, list: RecipientList, options: MergeOptions = {}): Promise<{ doc: PMNode; records: number }> {
  const out = new Collector(doc, options)
  for await (const p of paced(passes(doc, out.compiled, list, options, false), options)) out.add(p)
  return out.finish()
}
/** The same without slices, for short lists (Claude tools). */
export function mergeNow(doc: PMNode, list: RecipientList, options: MergeOptions = {}): { doc: PMNode; records: number } {
  const out = new Collector(doc, options)
  for (const p of passes(doc, out.compiled, list, options, false)) if (p) out.add(p)
  return out.finish()
}
class Collector {
  readonly compiled: Compiled
  private readonly directory: boolean
  private sections: PMNode[] = []
  private blocks: PMNode[] = []
  private extra: NumberingDef[] = []
  private records = 0
  constructor(private readonly doc: PMNode, options: MergeOptions) { this.compiled = compile(doc, options.kind); this.directory = options.kind === 'directory' }
  add(p: Pass): void {
    this.records++
    if (!this.directory || p.n === 0) for (const s of p.sections) this.sections.push(s)
    if (this.directory) for (const s of p.sections) s.forEach(b => this.blocks.push(b))
    if (p.n) for (const def of this.compiled.attrs.numbering) if (this.compiled.numbered.has(def.id)) this.extra.push({ ...def, id: `${def.id}~${p.n + 1}` })
  }
  finish(): { doc: PMNode; records: number } {
    const { attrs } = this.compiled
    if (!this.records) throw new Error('A rule skipped every record, so there is nothing to merge.')
    // The first section's setup carries a directory (it has no page restart: it is one running document).
    const content = this.directory ? [this.sections[0].type.create({ ...this.sections[0].attrs, pageNumberStart: this.doc.firstChild!.attrs.pageNumberStart }, this.blocks)] : this.sections
    return { doc: schema.nodes.doc.create(mergedAttrs(attrs, this.extra.length ? [...attrs.numbering, ...this.extra] : attrs.numbering), content), records: this.records }
  }
}

/** Preview text of every merge field in document order for one record; NEXT moves on as in the real merge. */
export function previewValues(doc: PMNode, list: RecipientList, index: number): Map<number, string> {
  const cursor: MergeCursor = { list, rows: activeRows(list), index, sequence: index + 1 }
  const out = new Map<number, string>()
  doc.descendants((n, pos) => {
    if (n.type.name !== 'field' || !isMergeField(n.attrs.fieldType)) return !n.isInline
    const r = evaluate(String(n.attrs.instruction || n.attrs.fieldType), cursor)
    if (r.next) cursor.index++
    out.set(pos, r.text)
    return false
  })
  return out
}
/** Value of one field for a record (headers and footers in the preview). */
export const previewField = (code: string, list: RecipientList, index: number): string => evaluate(code, { list, rows: activeRows(list), index, sequence: index + 1 }).text

/** File name for a record from a pattern with «fields», safe on Windows and macOS. */
export function fileNameFor(pattern: string, list: RecipientList, row: number, number: number): string {
  const cursor: MergeCursor = { list, rows: [row], index: 0, sequence: number }
  const name = pattern.replace(/«([^»]+)»|\{([^}]+)\}/g, (_m, a?: string, b?: string) => { const f = (a ?? b)!.trim(); return /^(record|#)$/i.test(f) && !list.fields.some(x => x.toLowerCase() === f.toLowerCase()) ? String(number) : evaluate(`MERGEFIELD "${f}"`, cursor).text })
  return name.replace(/[\u0000-\u001f<>:"/\\|?*«»]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').replace(/^(con|prn|aux|nul|com\d|lpt\d)$/i, '$1_').slice(0, 120).trim()
}
