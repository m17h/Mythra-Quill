import type { Node as PMNode } from 'prosemirror-model'
import type { Command } from 'prosemirror-state'
export interface FindOptions { caseSensitive?: boolean; wholeWord?: boolean; regex?: boolean }
export interface TextRange { from: number; to: number }
/** Fail closed on potentially exponential regex constructs. No groups, alternation, backrefs or repeats. */
export function safeMatcher(query: string, opts: FindOptions = {}): RegExp | null {
  if (!query) return null
  if (query.length > 1000) throw new Error('Search query exceeds 1000 characters.')
  if (opts.regex) {
    // Remove escaped literals/classes before checking forbidden syntax; escaped +/*/? are safe.
    const syntax = query.replace(/\\(?:[dDsSwWnrtfv]|[^a-zA-Z0-9])/g, '')
    if (/[()|{}\\+*?]/.test(syntax)) throw new Error('Unsafe regular expression. Use literals, character classes, dots, anchors, or escaped characters; groups and quantifiers are not supported.')
  }
  try { return new RegExp(opts.regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), opts.caseSensitive ? 'gu' : 'giu') } catch { throw new Error('Invalid regular expression.') }
}
export function findAll(doc: PMNode, query: string, opts: FindOptions = {}): TextRange[] {
  const re = safeMatcher(query, opts), matches: TextRange[] = []
  if (!re) return matches
  const word = (s: string) => /[\p{L}\p{N}_]/u.test(s)
  doc.descendants((p, pos) => {
    if (p.type.name !== 'paragraph') return true
    let text = ''; const positions: number[] = []
    p.forEach((n, offset) => {
      // Sentinels prevent matches joining across deleted text or inline objects.
      const str = n.marks.some(m => m.type.name === 'deletion') ? '\ufffc'.repeat(n.nodeSize) : n.isText ? n.text! : n.type.name === 'tab' ? '\t' : '\ufffc'
      for (let i = 0; i < str.length; i++) { positions.push(pos + 1 + offset + i); text += str[i] }
    })
    re.lastIndex = 0
    for (let m = re.exec(text); m; m = re.exec(text)) {
      if (!m[0].length) { re.lastIndex++; continue }
      const end = m.index + m[0].length
      if (m[0].includes('\ufffc') || (opts.wholeWord && (word(text[m.index - 1] ?? '') || word(text[end] ?? '')))) continue
      matches.push({ from: positions[m.index], to: positions[end - 1] + 1 })
    }
    return false
  })
  return matches
}
export const countMatches = (doc: PMNode, query: string, opts: FindOptions = {}): number => findAll(doc, query, opts).length
export const replaceMatch = (range: TextRange, replacement: string): Command => (state, dispatch) => {
  if (range.from < 0 || range.to > state.doc.content.size || range.to < range.from) throw new Error('Replacement range is outside the document.')
  if (dispatch) dispatch(state.tr.insertText(replacement, range.from, range.to))
  return true
}
export const replaceAll = (query: string, replacement: string, opts: FindOptions = {}, count?: (n: number) => void): Command => (state, dispatch) => {
  const matches = findAll(state.doc, query, opts)
  count?.(matches.length)
  if (!matches.length) return false
  if (dispatch) { const tr = state.tr; for (const m of matches.reverse()) tr.insertText(replacement, m.from, m.to); dispatch(tr) }
  return true
}
