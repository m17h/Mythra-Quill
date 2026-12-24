/**
 * Tracked changes in content stored as JSON on attributes: footnotes, endnotes, headers and footers.
 * They are listed and resolved by the same rules as the body, by running those rules on a scratch document.
 */
import { EditorState, type Transaction } from 'prosemirror-state'
import type { Node as PMNode } from 'prosemirror-model'
import type { BlockJSON, HeaderFooterSet } from '../model/schema'
import { blocksFromJSON, createDocument } from '../model/document'
import { listChanges, resolveTrackedChanges, type Change } from './trackChanges'

type Story = NonNullable<Change['story']>
const TRACKED = /"type":"(?:insertion|deletion|format_change)"|"(?:markRevision|propRevision|revision)":\{/
/** Content arrays are immutable, so whether one holds revisions (and which) is worked out once. */
const cache = new WeakMap<object, Change[]>()
function changesIn(content: BlockJSON[] | undefined): Change[] {
  if (!content?.length) return []
  let found = cache.get(content)
  if (!found) { found = TRACKED.test(JSON.stringify(content)) ? listChanges(createDocument(blocksFromJSON(content))) : []; cache.set(content, found) }
  return found
}
function resolved(content: BlockJSON[], accept: boolean, ids: Set<string>): BlockJSON[] {
  let doc = createDocument(blocksFromJSON(content))
  for (const id of new Set(changesIn(content).map(c => c.id))) if (ids.has(id)) resolveTrackedChanges(accept, { id })(EditorState.create({ doc }), tr => { doc = tr.doc })
  const out: BlockJSON[] = []
  doc.child(0).forEach(n => { out.push(n.toJSON() as BlockJSON) })
  return out
}
const SETS = [['headers', 'header'], ['footers', 'footer']] as const

const perDoc = new WeakMap<PMNode, Change[]>()

export function listStoryChanges(doc: PMNode): Change[] {
  const known = perDoc.get(doc); if (known) return known
  const out: Change[] = []
  perDoc.set(doc, out)
  const add = (content: BlockJSON[] | undefined, story: Story, from: number, to: number) => { for (const c of changesIn(content)) out.push({ ...c, story, from, to }) }
  doc.forEach((section, pos) => { for (const [key, story] of SETS) for (const content of Object.values((section.attrs[key] ?? {}) as HeaderFooterSet)) add(content, story, pos + 2, pos + 2) })
  doc.descendants((n, pos) => { if (n.type.name === 'footnote') add(n.attrs.content, n.attrs.kind === 'endnote' ? 'endnote' : 'footnote', pos, pos + 1); return true })
  return out
}

/** Accept or reject the listed changes inside notes, headers and footers. Positions in `tr` do not move. */
export function resolveStories(tr: Transaction, accept: boolean, ids: Set<string>): void {
  const relevant = (content: BlockJSON[] | undefined) => changesIn(content).some(c => ids.has(c.id))
  tr.doc.forEach((section, pos) => {
    for (const [key] of SETS) {
      const set = (section.attrs[key] ?? {}) as HeaderFooterSet
      if (Object.values(set).some(relevant)) tr.setNodeAttribute(pos, key, Object.fromEntries(Object.entries(set).map(([k, content]) => [k, relevant(content) ? resolved(content, accept, ids) : content])))
    }
  })
  const notes: { pos: number; node: PMNode }[] = []
  tr.doc.descendants((node, pos) => { if (node.type.name === 'footnote' && relevant(node.attrs.content)) notes.push({ node, pos }) })
  for (const { node, pos } of notes) tr.setNodeMarkup(pos, undefined, { ...node.attrs, content: resolved(node.attrs.content, accept, ids) }, node.marks)
}
