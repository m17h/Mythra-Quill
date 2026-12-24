/**
 * What a section's block (paragraph, table, ...) contains that the editor must find on every change: list
 * items, notes, comments, tabs, fields and floating objects. Nodes are immutable, so the facts are collected
 * once per node; after a keystroke only the edited block is walked again.
 */
import type { Node as PMNode } from 'prosemirror-model'

/** `off` = position relative to the block's own position (0 = the block itself). */
export interface FactAt { off: number; node: PMNode }
export interface BlockFacts {
  /** Paragraphs in a list. */
  lists: readonly FactAt[]
  /** Footnote and endnote references. */
  notes: readonly FactAt[]
  /** Paragraphs that contain a tab. */
  tabs: readonly FactAt[]
  fields: readonly FactAt[]
  tocs: readonly FactAt[]
  /** Images and shapes with an anchored position that do not flow with the text. */
  positioned: readonly FactAt[]
  /** Contents may affect the lines of following blocks (floating objects, dropped capitals). */
  floats: boolean
  comments: ReadonlySet<string> | null
}
const NONE: readonly FactAt[] = []
const cache = new WeakMap<PMNode, BlockFacts>()

export function blockFacts(block: PMNode): BlockFacts {
  let f = cache.get(block)
  if (!f) { f = collect(block); cache.set(block, f) }
  return f
}

function collect(block: PMNode): BlockFacts {
  const lists: FactAt[] = [], notes: FactAt[] = [], tabs: FactAt[] = [], fields: FactAt[] = [], tocs: FactAt[] = [], positioned: FactAt[] = []
  let floats = false, comments: Set<string> | null = null
  const visit = (node: PMNode, off: number) => {
    switch (node.type.name) {
      case 'paragraph': {
        if (node.attrs.numId) lists.push({ off, node })
        if (node.attrs.dropCap) floats = true
        let tab = false
        node.forEach(c => { if (c.type.name === 'tab') tab = true })
        if (tab) tabs.push({ off, node })
        break
      }
      case 'footnote': notes.push({ off, node }); break
      case 'field': fields.push({ off, node }); break
      case 'toc': tocs.push({ off, node }); break
      case 'image': case 'shape': {
        const wrap = node.attrs.wrap
        if (wrap !== 'inline' && wrap !== 'topBottom') { floats = true; if (node.attrs.position) positioned.push({ off, node }) }
        break
      }
    }
    for (const m of node.marks) if (m.type.name === 'comment') (comments ??= new Set()).add(m.attrs.id as string)
    if (!node.isLeaf) node.forEach((child, o) => visit(child, off + 1 + o))
  }
  visit(block, 0)
  const list = (l: FactAt[]) => l.length ? l : NONE
  return { lists: list(lists), notes: list(notes), tabs: list(tabs), fields: list(fields), tocs: list(tocs), positioned: list(positioned), floats, comments }
}

/** Every block of every section with its position, in document order. */
export function forEachBlock(doc: PMNode, f: (block: PMNode, pos: number, index: number, section: PMNode, sectionIndex: number, sectionPos: number) => void): void {
  let si = 0
  doc.forEach((section, secPos) => {
    if (section.type.name !== 'section') return
    const index = si++
    section.forEach((block, off, i) => f(block, secPos + 1 + off, i, section, index, secPos))
  })
}
