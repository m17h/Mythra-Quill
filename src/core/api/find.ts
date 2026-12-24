/** Claude's search_text/replace_text beyond plain text: wildcards, ^codes, formatting and other parts of the document. */
import type { Node as PMNode } from 'prosemirror-model'
import type { Command, Transaction } from 'prosemirror-state'
import { findMatches, matchDoc, replaceMatches, searchText, type FindFormat, type FindSpec, type Story } from '../commands/findAdvanced'
import { docAttrs } from '../model/document'
import { findStyle } from '../model/styles'
import { resolveAnchor } from './addressing'
import type { TextAnchor } from './schemas'

interface FindArgs {
  caseSensitive: boolean; wholeWord: boolean; regex: boolean; wildcards: boolean; codes: boolean
  matchPrefix: boolean; matchSuffix: boolean; format?: FindFormat; scope: 'main' | 'headersFooters' | 'notes' | 'everywhere'
}
const MAX = 10000

export function isAdvancedFind(a: FindArgs): boolean {
  return a.wildcards || a.codes || a.matchPrefix || a.matchSuffix || a.scope !== 'main' || Boolean(a.format && Object.keys(a.format).length)
}
/** Style names work as well as ids. */
function resolveFormat(doc: PMNode, f: FindFormat | undefined): FindFormat | null {
  if (!f) return null
  const { styles } = docAttrs(doc), out = { ...f }
  for (const key of ['styleId', 'charStyleId'] as const) {
    const wanted = out[key]
    if (wanted === undefined) continue
    const style = findStyle(styles, wanted) ?? styles.styles.find(s => s.name.toLowerCase() === wanted.toLowerCase())
    if (!style) throw new Error(`Style not found: ${wanted}`)
    out[key] = style.id
  }
  return out
}
/** Without `codes`, a ^ is just a character. */
const literal = (text: string, a: FindArgs): string => a.codes || a.wildcards ? text : text.replaceAll('^', '^^')
function specOf(doc: PMNode, query: string, a: FindArgs): FindSpec {
  if (a.wildcards && a.regex) throw new Error('Use either wildcards or regex, not both.')
  return {
    query: a.regex ? query : literal(query, a), syntax: a.wildcards ? 'wildcards' : a.regex ? 'regex' : 'text',
    caseSensitive: a.caseSensitive, wholeWord: a.wholeWord, matchPrefix: a.matchPrefix, matchSuffix: a.matchSuffix,
    format: resolveFormat(doc, a.format), scope: a.scope
  }
}
const place = (s: Story): Record<string, unknown> => s.kind === 'note' ? { in: s.note } : { in: s.kind === 'headers' ? 'header' : 'footer', section: s.sectionId, variant: s.variant }

export function advancedSearch(doc: PMNode, query: string, a: FindArgs, pageOf: (pos: number) => number | null): Record<string, unknown>[] {
  if (!query && !a.format) throw new Error('Give a query, or a format to look for.')
  return findMatches(doc, specOf(doc, query, a)).map(m => {
    const from = m.story ? matchDoc(doc, m).resolve(m.from) : doc.resolve(m.from), to = from.doc.resolve(m.to)
    const text = from.sameParent(to) ? searchText(from.parent).slice(from.parentOffset, to.parentOffset) : from.doc.textBetween(m.from, m.to, '\n')
    if (m.story) return { text, ...place(m.story), page: m.story.kind === 'note' ? pageOf(m.story.pos) : null }
    return { target: { block: from.parent.attrs.id, start: from.parentOffset, end: to.parentOffset, ...(from.sameParent(to) ? {} : { endBlock: to.parent.attrs.id }) }, text, page: pageOf(m.from) }
  })
}

interface Op { readonly doc: PMNode; readonly tr: Transaction; run(command: Command): void }
export function runAdvancedReplace(op: Op, a: FindArgs & { target?: TextAnchor; find?: string; replacement: string; all: boolean; replacementFormat?: FindFormat }): Record<string, unknown> {
  if (!a.all) throw new Error('wildcards, codes, matchPrefix, matchSuffix, format, scope and replacementFormat need all: true. For one place, use a target anchor and format_text.')
  const query = a.find ?? a.target?.find ?? ''
  if (!query && !a.format) throw new Error('Give find text, or a format to look for.')
  const spec = specOf(op.doc, query, a)
  let matches = findMatches(op.doc, spec)
  if (a.target) {
    const { block, endBlock, start, end } = a.target, r = resolveAnchor(op.doc, { block, endBlock, start, end })
    matches = matches.filter(m => !m.story && m.from >= r.from && m.to <= r.to)
  }
  if (matches.length > MAX) throw new Error(`Replacement exceeds ${MAX} matches; narrow the target.`)
  if (matches.length) op.run(replaceMatches(matches, spec, { text: a.regex ? a.replacement : literal(a.replacement, a), format: resolveFormat(op.doc, a.replacementFormat), followCase: false }))
  return { replaced: matches.length }
}
