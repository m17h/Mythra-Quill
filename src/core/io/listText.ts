/** Generated lists (contents, figures, index, bibliography) for the text formats. */
import type { Node as PMNode } from 'prosemirror-model'
import { paragraphText } from '../model/document'

interface Run { text: string; italic?: boolean; bold?: boolean }
interface Entry { text: string; level?: number; page?: number | null; pages?: string; runs?: Run[] }
const pagesOf = (n: PMNode, e: Entry): string => n.attrs.kind === 'index' ? e.pages ?? '' : n.attrs.kind === 'bibliography' || n.attrs.showPageNumbers === false ? '' : e.page ? String(e.page) : ''

/** An entry's text without the right-aligned page numbers an index keeps after a tab in `runs`. */
export function entryRuns(n: PMNode, e: Entry): Run[] {
  if (!e.runs?.length) return [{ text: e.text }]
  const at = n.attrs.kind === 'index' ? e.runs.findIndex(r => r.text === '\t') : -1
  return at >= 0 ? e.runs.slice(0, at) : e.runs
}
export function listToText(n: PMNode): string {
  const lines = (n.attrs.entries as Entry[]).map(e => { const pages = pagesOf(n, e); return '\t'.repeat(Math.max(0, (e.level ?? 1) - 1)) + e.text + (pages ? (n.attrs.kind === 'index' ? ', ' : '\t') + pages : '') })
  return [...(n.attrs.title ? [n.attrs.title as string] : []), ...lines].join('\n')
}
/** Bibliography entries are paragraphs; the other lists become nested bullets. */
export function listToMarkdown(n: PMNode, escape: (s: string) => string): string {
  const entries = n.attrs.entries as Entry[], bibliography = n.attrs.kind === 'bibliography', title = n.attrs.title ? `**${escape(n.attrs.title)}**\n\n` : ''
  const text = (e: Entry) => runsToMarkdown(entryRuns(n, e), escape)
  if (bibliography) return title + entries.map(e => text(e).replace(/\t/g, ' ')).join('\n\n')
  return title + entries.map(e => { const pages = pagesOf(n, e); return '    '.repeat(Math.max(0, (e.level ?? 1) - 1)) + '- ' + text(e).replace(/\t/g, ' ') + (pages ? ', ' + escape(pages) : '') }).join('\n')
}
export const runsToMarkdown = (runs: Run[], escape: (s: string) => string): string => runs.map(r => {
  const [, lead, body, trail] = /^(\s*)([\s\S]*?)(\s*)$/.exec(r.text)!, mark = (r.bold ? '**' : '') + (r.italic ? '*' : '')
  return body && mark ? lead + mark + escape(body) + [...mark].reverse().join('') + trail : escape(r.text)
}).join('')

/** Plain text of the document including its generated lists. */
export function documentText(doc: PMNode): string {
  const parts: string[] = []
  doc.descendants(n => {
    if (n.type.name === 'paragraph') { parts.push(paragraphText(n)); return false }
    if (n.type.name === 'toc') { parts.push(listToText(n)); return false }
    return true
  })
  return parts.join('\n')
}
