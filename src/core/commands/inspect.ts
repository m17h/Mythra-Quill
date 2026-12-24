/** Inspect Document: finds what people may not want to share, and removes it in one undoable step. */
import type { Command, Transaction } from 'prosemirror-state'
import type { Mark, Node as PMNode } from 'prosemirror-model'
import { schema, type BlockJSON, type HeaderFooterSet } from '../model/schema'
import { docAttrs } from '../model/document'
import { resolveParagraphStyle, type StyleSheet } from '../model/styles'
import { effectiveRun } from '../io/formatting'
import { acceptAllChanges, listChanges, TRACK_RESOLUTION } from './trackChanges'

export const INSPECT_ITEMS = ['comments', 'changes', 'properties', 'headersFooters', 'hidden', 'bookmarks'] as const
export type InspectItem = (typeof INSPECT_ITEMS)[number]
export interface InspectResult { item: InspectItem; label: string; count: number; detail: string }
const LABELS: Record<InspectItem, string> = { comments: 'Comments', changes: 'Tracked changes', properties: 'Document properties and author', headersFooters: 'Headers, footers and watermarks', hidden: 'Hidden text', bookmarks: 'Bookmarks' }

interface JSONNode { type: string; attrs?: Record<string, any>; content?: JSONNode[]; marks?: { type: string; attrs?: Record<string, any> }[]; text?: string }
const REVISIONS = ['insertion', 'deletion', 'format_change']
const plural = (n: number, one: string, many = one + 's'): string => `${n} ${n === 1 ? one : many}`
const setHasText = (set: HeaderFooterSet | null | undefined): number => Object.values(set ?? {}).filter(blocks => Array.isArray(blocks) && blocks.some(b => /"type":"(text|image|shape|field|chart|equation|table|content_control)"/.test(JSON.stringify(b)))).length

const isHidden = (styles: StyleSheet, styleId: string, marks: readonly Mark[]): boolean => !!effectiveRun(styles, resolveParagraphStyle(styles, styleId).run, marks).hidden
/** Footnotes, headers and footers hold their blocks as JSON: walk it like the rest of the document. */
function walk(nodes: JSONNode[], visit: (n: JSONNode, para: JSONNode | null) => void, para: JSONNode | null = null): void {
  for (const n of nodes) { visit(n, para); if (Array.isArray(n.attrs?.content)) walk(n.attrs.content, visit); if (n.content) walk(n.content, visit, n.type === 'paragraph' ? n : para) }
}
const jsonHidden = (styles: StyleSheet, n: JSONNode, para: JSONNode | null): boolean => { try { return isHidden(styles, para?.attrs?.styleId ?? 'Normal', (n.marks ?? []).map(m => schema.markFromJSON(m))) } catch { return false } }
function parts(doc: PMNode): JSONNode[][] {
  const out: JSONNode[][] = []
  doc.descendants(n => {
    if (n.type.name === 'section') for (const set of [n.attrs.headers, n.attrs.footers]) for (const blocks of Object.values(set ?? {})) if (Array.isArray(blocks)) out.push(blocks as JSONNode[])
    if (n.type.name === 'footnote') out.push(n.attrs.content ?? [])
    return true
  })
  return out
}
/** Bookmarks that links, cross-references and contents lists still point to. */
function usedBookmarks(doc: PMNode): Set<string> {
  const used = new Set<string>(), text = [JSON.stringify(parts(doc))]
  doc.descendants(n => {
    for (const m of n.marks) if (m.type.name === 'link' && String(m.attrs.href).startsWith('#')) used.add(m.attrs.href.slice(1))
    if (n.type.name === 'field') for (const word of String(n.attrs.instruction).split(/[\s"]+/)) used.add(word)
    if (n.type.name === 'toc') for (const e of n.attrs.entries ?? []) if (e.target) used.add(e.target)
  })
  for (const m of text[0].matchAll(/"href":"#([^"]+)"|"instruction":"([^"]*)"/g)) for (const word of (m[1] ?? m[2]).split(/[\s"\\]+/)) used.add(word)
  return used
}

export function inspectDocument(doc: PMNode): InspectResult[] {
  const attrs = docAttrs(doc), styles = attrs.styles, found: Record<InspectItem, [number, string]> = { comments: [0, ''], changes: [0, ''], properties: [0, ''], headersFooters: [0, ''], hidden: [0, ''], bookmarks: [0, ''] }
  let hidden = 0, bookmarks = 0, kept = 0, headers = 0, inParts = 0
  const used = usedBookmarks(doc), names = new Set<string>()
  doc.descendants((n, _pos, parent) => {
    if (n.type.name === 'section') headers += setHasText(n.attrs.headers) + setHasText(n.attrs.footers)
    if (n.type.name === 'bookmark' && !names.has(n.attrs.name)) { names.add(n.attrs.name); if (used.has(n.attrs.name)) kept++; else bookmarks++ }
    if (n.isText && parent && isHidden(styles, parent.attrs.styleId, n.marks)) hidden += n.text!.length
    return true
  })
  for (const blocks of parts(doc)) walk(blocks, (n, para) => { if (n.marks?.some(m => REVISIONS.includes(m.type)) || n.attrs?.markRevision || n.attrs?.propRevision || n.attrs?.revision) inParts++; if (n.type === 'text' && jsonHidden(styles, n, para)) hidden += n.text!.length })
  const changes = listChanges(doc).length + inParts, m = attrs.metadata, comments = attrs.comments, authors = new Set(comments.map(c => c.author).filter(Boolean))
  const properties = [['title', m.title], ['subject', m.subject], ['author', m.author], ['keywords', m.keywords], ['comments', m.description], ['last modified by', m.lastModifiedBy]].filter(([, v]) => v).map(([k]) => k)
  const people = new Set([...comments.map(c => c.author), ...listChanges(doc).map(c => c.author)].filter(a => a && a !== 'Author'))
  found.comments = [comments.length, comments.length ? `${plural(comments.length, 'comment')}${authors.size ? ` by ${[...authors].slice(0, 3).join(', ')}${authors.size > 3 ? ' and others' : ''}` : ''}` : '']
  found.changes = [changes, changes ? plural(changes, 'change') : '']
  found.properties = [properties.length + (people.size ? 1 : 0), [properties.length ? `Properties: ${properties.join(', ')}` : '', people.size ? `Names on comments and changes: ${plural(people.size, 'person', 'people')}` : ''].filter(Boolean).join('. ')]
  found.headersFooters = [headers + (attrs.settings.watermark ? 1 : 0), [headers ? plural(headers, 'header or footer', 'headers and footers') : '', attrs.settings.watermark ? 'a watermark' : ''].filter(Boolean).join(' and ')]
  found.hidden = [hidden, hidden ? plural(hidden, 'hidden character') : '']
  found.bookmarks = [bookmarks, [bookmarks ? plural(bookmarks, 'bookmark') : '', bookmarks && kept ? `${kept} more ${kept === 1 ? 'is' : 'are'} used by links and will stay` : ''].filter(Boolean).join('. ')]
  return INSPECT_ITEMS.map(item => ({ item, label: LABELS[item], count: found[item][0], detail: found[item][1] }))
}

/** A cleaned copy of blocks kept as JSON. */
function cleanJSON(nodes: JSONNode[], styles: StyleSheet, items: Set<InspectItem>, used: Set<string>, para: JSONNode | null = null): JSONNode[] {
  const out: JSONNode[] = []
  for (const n of nodes) {
    if (items.has('changes') && (n.marks?.some(m => m.type === 'deletion') || n.attrs?.revision?.type === 'delete')) continue
    if (items.has('hidden') && n.type === 'text' && jsonHidden(styles, n, para)) continue
    if (items.has('bookmarks') && n.type === 'bookmark' && !used.has(n.attrs?.name)) continue
    const copy: JSONNode = { ...n }
    if (n.marks) copy.marks = n.marks.filter(m => !(items.has('changes') && REVISIONS.includes(m.type)) && !(items.has('comments') && m.type === 'comment')).map(m => items.has('properties') && m.attrs?.author ? { ...m, attrs: { ...m.attrs, author: 'Author' } } : m)
    if (items.has('changes') && n.attrs && (n.attrs.markRevision || n.attrs.propRevision || n.attrs.revision)) { copy.attrs = { ...n.attrs }; for (const k of ['markRevision', 'propRevision', 'revision']) if (copy.attrs[k]) copy.attrs[k] = null }
    if (Array.isArray(n.attrs?.content)) copy.attrs = { ...copy.attrs, content: cleanJSON(n.attrs.content, styles, items, used) }
    if (n.content) copy.content = cleanJSON(n.content, styles, items, used, n.type === 'paragraph' ? n : para)
    out.push(copy)
  }
  return out
}

/** Remove the chosen kinds of content. One transaction, so one Undo brings everything back. */
export const removeInspected = (chosen: readonly InspectItem[]): Command => (state, dispatch) => {
  const items = new Set(chosen), styles = docAttrs(state.doc).styles, used = usedBookmarks(state.doc)
  let tr: Transaction = state.tr
  if (items.has('changes')) acceptAllChanges(state, t => { tr = t })
  if (items.has('comments') && docAttrs(tr.doc).comments.length) { tr.removeMark(0, tr.doc.content.size, schema.marks.comment); tr.setDocAttribute('comments', []) }
  if (items.has('hidden')) {
    const ranges: { from: number; to: number }[] = []
    tr.doc.descendants((n, pos, parent) => { if (n.isText && parent && isHidden(styles, parent.attrs.styleId, n.marks)) ranges.push({ from: pos, to: pos + n.nodeSize }); return true })
    for (const r of ranges.reverse()) {
      const $from = tr.doc.resolve(r.from), whole = $from.parent.content.size === r.to - r.from
      // A paragraph that was hidden from start to end goes with its text, unless it is all its container holds.
      if (whole && $from.node($from.depth - 1).childCount > 1) tr.delete($from.before(), $from.after()); else tr.delete(r.from, r.to)
    }
  }
  if (items.has('bookmarks')) {
    const at: number[] = []; tr.doc.descendants((n, pos) => { if (n.type.name === 'bookmark' && !used.has(n.attrs.name)) at.push(pos); return true })
    for (const pos of at.reverse()) tr.delete(pos, pos + 1)
  }
  if (items.has('headersFooters')) {
    tr.doc.forEach((section, pos) => { if (setHasText(section.attrs.headers) || setHasText(section.attrs.footers)) { tr.setNodeAttribute(pos, 'headers', {}); tr.setNodeAttribute(pos, 'footers', {}) } })
    if (docAttrs(tr.doc).settings.watermark) tr.setDocAttribute('settings', { ...docAttrs(tr.doc).settings, watermark: null })
  }
  if (items.has('properties')) {
    const attrs = docAttrs(tr.doc), m = attrs.metadata, now = new Date().toISOString()
    if (m.title || m.subject || m.author || m.keywords || m.description || m.lastModifiedBy) tr.setDocAttribute('metadata', { ...m, title: '', subject: '', author: '', keywords: '', description: '', lastModifiedBy: '', created: now, modified: now, revision: 1 })
    // Comments and changes that stay lose the names, as when Word removes personal information.
    if (attrs.comments.some(c => c.author !== 'Author')) tr.setDocAttribute('comments', attrs.comments.map(c => ({ ...c, author: 'Author', initials: 'A' })))
    tr.doc.descendants((n, pos) => {
      if (n.isInline) for (const m of n.marks) if (REVISIONS.includes(m.type.name) && m.attrs.author !== 'Author') { tr.removeMark(pos, pos + n.nodeSize, m); tr.addMark(pos, pos + n.nodeSize, m.type.create({ ...m.attrs, author: 'Author' })) }
      if (!n.isText) for (const key of ['markRevision', 'propRevision', 'revision']) if (n.attrs[key]?.author && n.attrs[key].author !== 'Author') tr.setNodeAttribute(pos, key, { ...n.attrs[key], author: 'Author' })
      return true
    })
  }
  if (['changes', 'comments', 'hidden', 'bookmarks', 'properties'].some(i => items.has(i as InspectItem))) {
    const clean = (blocks: unknown): BlockJSON[] => cleanJSON(blocks as JSONNode[], styles, items, used) as unknown as BlockJSON[]
    const sets: { pos: number; key: string; value: unknown }[] = []
    tr.doc.descendants((n, pos) => {
      const put = (key: string, before: unknown, after: unknown) => { if (JSON.stringify(before) !== JSON.stringify(after)) sets.push({ pos, key, value: after }) }
      if (n.type.name === 'section') for (const key of ['headers', 'footers']) { const set = n.attrs[key] ?? {}; put(key, set, Object.fromEntries(Object.entries(set).map(([k, v]) => [k, Array.isArray(v) ? clean(v) : v]))) }
      if (n.type.name === 'footnote') put('content', n.attrs.content, clean(n.attrs.content ?? []))
      return true
    })
    for (const s of sets) tr.setNodeAttribute(s.pos, s.key, s.value)
  }
  if (!tr.docChanged) return false
  if (dispatch) dispatch(tr.setMeta(TRACK_RESOLUTION, true))
  return true
}
