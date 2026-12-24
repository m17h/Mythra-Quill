/** Shapes the document outline for the Navigation pane. */
import type { Node as PMNode } from 'prosemirror-model'
import { outlineOf } from '@core/commands'
import type { OutlineEntry } from '@core/model/document'

/** Index of the heading that contains `pos` (last heading starting at or before it), or -1. */
export function currentHeadingIndex(outline: OutlineEntry[], pos: number): number {
  let idx = -1
  for (let i = 0; i < outline.length; i++) { if (outline[i].pos <= pos) idx = i; else break }
  return idx
}
/** Hide entries nested under collapsed headings. */
export function visibleOutline(outline: OutlineEntry[], collapsed: Set<number>): { entry: OutlineEntry; index: number; hasChildren: boolean }[] {
  const out: { entry: OutlineEntry; index: number; hasChildren: boolean }[] = []
  let hideBelow = Infinity
  outline.forEach((entry, index) => {
    if (entry.level > hideBelow) return
    hideBelow = Infinity
    const hasChildren = outline[index + 1]?.level > entry.level
    out.push({ entry, index, hasChildren })
    if (hasChildren && collapsed.has(entry.pos)) hideBelow = entry.level
  })
  return out
}

const outlines = new WeakMap<PMNode, OutlineEntry[]>()
let lastOutline: OutlineEntry[] = []
const sameOutline = (a: OutlineEntry[], b: OutlineEntry[]) => a.length === b.length && a.every((e, i) => e.pos === b[i].pos && e.level === b[i].level && e.text === b[i].text && e.id === b[i].id && e.styleId === b[i].styleId)
/** The outline, cached per document and identical (same array) while no heading changed or moved. */
export function stableOutline(doc: PMNode): OutlineEntry[] {
  let o = outlines.get(doc)
  if (!o) {
    o = outlineOf(doc)
    if (sameOutline(o, lastOutline)) o = lastOutline
    outlines.set(doc, o)
    lastOutline = o
  }
  return o
}
