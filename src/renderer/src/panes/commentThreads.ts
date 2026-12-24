/**
 * Comment threads for the balloons and the Comments pane, as a selector-safe snapshot: the same array is
 * returned for as long as nothing a thread shows (definition, range, quote, replies) changes. Typing
 * after the last comment, or in a document without comments, therefore re-renders neither.
 *
 * Equivalent to core.listComments(doc), but one document pass for all threads (listComments walks the
 * document once per thread) and an O(1) answer for documents without comments.
 */
import type { Node as PMNode } from 'prosemirror-model'
import type { CommentDef } from '@core/model/schema'
import { blockFacts, forEachBlock } from '@renderer/editor/blockFacts'

export interface CommentThread { def: CommentDef; from: number; to: number; quote: string; replies: CommentDef[] }

const EMPTY: CommentThread[] = []
const byDoc = new WeakMap<PMNode, CommentThread[]>()
let last: CommentThread[] = EMPTY

function compute(doc: PMNode): CommentThread[] {
  const defs = (doc.attrs.comments as CommentDef[] | undefined) ?? []
  if (!defs.length) return EMPTY
  const roots = defs.filter(d => !d.parentId)
  const spans = new Map<string, { from: number; to: number; quote: string }>(roots.map(d => [d.id, { from: -1, to: -1, quote: '' }]))
  const visit = (node: PMNode, pos: number) => {
    if (!node.isInline) return true
    for (const m of node.marks) {
      if (m.type.name !== 'comment') continue
      const span = spans.get(m.attrs.id as string)
      // Count a node once per thread even if it carried the mark twice (listComments uses .some()).
      if (!span || span.to === pos + node.nodeSize) continue
      if (span.from < 0) span.from = pos
      span.to = pos + node.nodeSize
      span.quote += node.text ?? ''
    }
    return true
  }
  // Only the blocks with comments are read again after an edit.
  forEachBlock(doc, (block, at) => { if (blockFacts(block).comments) block.descendants((node, off) => visit(node, at + 1 + off)) })
  return roots.map(def => {
    const replies: CommentDef[] = []
    const ids = new Set([def.id])
    for (let added = true; added;) { added = false; for (const d of defs) if (d.parentId && ids.has(d.parentId) && !ids.has(d.id)) { ids.add(d.id); replies.push(d); added = true } }
    return { def, ...spans.get(def.id)!, replies }
  })
}

const same = (a: CommentThread[], b: CommentThread[]) => a.length === b.length && a.every((t, i) => {
  const u = b[i]
  return t.def === u.def && t.from === u.from && t.to === u.to && t.quote === u.quote && t.replies.length === u.replies.length && t.replies.every((r, j) => r === u.replies[j])
})

/** Threads in document order of definition (as listComments); stable identity while unchanged. */
export function commentThreads(doc: PMNode): CommentThread[] {
  let threads = byDoc.get(doc)
  if (!threads) {
    threads = compute(doc)
    if (same(threads, last)) threads = last
    byDoc.set(doc, threads)
    last = threads
  }
  return threads
}

/** Id of the first thread (optionally matching `only`) whose range contains `pos`, or null. */
export function threadAt(threads: CommentThread[], pos: number, only?: (t: CommentThread) => boolean): string | null {
  return threads.find(t => pos >= t.from && pos <= t.to && (!only || only(t)))?.def.id ?? null
}
