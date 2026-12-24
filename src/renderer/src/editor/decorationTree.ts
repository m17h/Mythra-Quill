/**
 * Decoration sets for documents with thousands of blocks in one parent. ProseMirror's own DecorationSet is
 * quadratic there: `create` compares every child with every decoration and the view's `forChild` scans the
 * set from the start for each child it draws. Same data structure, same results, linear work:
 *   buildDecorationTree(node, decos)   = DecorationSet.create(node, decos)
 *   fastSet(set)                       = the same set with an indexed forChild
 * They fill in DecorationSet's own (internal) `local` / `children` fields; decorationTree.test.ts compares the
 * trees with the ones ProseMirror builds, so an upgrade that changes them fails there.
 */
import { Decoration, DecorationSet } from 'prosemirror-view'
import type { Node as PMNode } from 'prosemirror-model'

/** [start, end, set] triples of the child nodes that contain decorations. */
export type TreeChildren = (number | DecorationSet)[]
interface Internals { local: readonly Decoration[]; children: TreeChildren }
const SetClass = DecorationSet as unknown as new (local: readonly Decoration[], children: TreeChildren) => DecorationSet & Internals
type ForChild = (this: DecorationSet, offset: number, node: PMNode) => DecorationSet
const slowForChild = (DecorationSet.prototype as unknown as { forChild: ForChild }).forChild

class IndexedSet extends SetClass {
  private hasInline: boolean | null = null
  forChild(offset: number, node: PMNode): DecorationSet {
    this.hasInline ??= this.local.some(d => (d as unknown as { inline: boolean }).inline)
    if (this.hasInline) return slowForChild.call(this, offset, node)
    if (node.isLeaf) return DecorationSet.empty
    const c = this.children
    let lo = 0, hi = c.length / 3 - 1
    while (lo <= hi) {
      const mid = (lo + hi) >> 1, at = c[mid * 3] as number
      if (at === offset) return c[mid * 3 + 2] as DecorationSet
      if (at < offset) lo = mid + 1; else hi = mid - 1
    }
    return DecorationSet.empty
  }
}

/** A set from its parts: `local` sorted by position, `children` in document order (relative to the parent's content). */
export function treeSet(local: Decoration[], children: TreeChildren): DecorationSet {
  return local.length || children.length ? new IndexedSet(local, children) : DecorationSet.empty
}

/** The decoration moved to another place, keeping its type object (so the view sees it is unchanged). */
export const movedDecoration = (d: Decoration, from: number, to: number): Decoration => d.from === from && d.to === to ? d : (d as unknown as { copy(from: number, to: number): Decoration }).copy(from, to)

const byPos = (a: Decoration, b: Decoration) => a.from - b.from || a.to - b.to

/** DecorationSet.create(node, decos) in linear time (`decos` relative to the node's content; not modified). */
export function buildDecorationTree(node: PMNode, decos: readonly Decoration[]): DecorationSet {
  return decos.length ? build(node, [...decos].sort(byPos), 0) : DecorationSet.empty
}
function build(node: PMNode, spans: Decoration[], offset: number): DecorationSet {
  const local: Decoration[] = [], children: TreeChildren = []
  const inside = (i: number, d: Decoration): boolean => {
    // The child that starts before `d` and ends after it takes it, unless it is a leaf.
    const child = node.child(i), start = offset + childStart
    return !child.isLeaf && d.from > start && d.to < start + child.nodeSize
  }
  let i = 0, childStart = 0
  let found: Decoration[] = []
  const flush = () => {
    if (!found.length) return
    const sub = build(node.child(i), found, offset + childStart + 1)
    if (sub !== DecorationSet.empty) children.push(childStart, childStart + node.child(i).nodeSize, sub)
    found = []
  }
  for (const d of spans) {
    // Move on to the last child that starts before the decoration.
    while (i < node.childCount && offset + childStart + node.child(i).nodeSize <= d.from) { flush(); childStart += node.child(i).nodeSize; i++ }
    if (i < node.childCount && inside(i, d)) found.push(d)
    else local.push(movedDecoration(d, d.from - offset, d.to - offset))
  }
  if (i < node.childCount) flush()
  return treeSet(local, children)
}

/** Give the outer levels of a mapped set (document and sections, where the many children are) the fast lookup. */
export function fastSet(set: DecorationSet, levels = 2): DecorationSet {
  const { local, children } = set as unknown as Internals
  if (set === DecorationSet.empty || levels <= 0) return set
  return new IndexedSet(local, levels > 1 && children.length ? children.map((c, i) => i % 3 === 2 ? fastSet(c as DecorationSet, levels - 1) : c) : children)
}
