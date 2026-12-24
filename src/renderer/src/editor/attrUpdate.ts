/**
 * ProseMirror redraws the whole editor when an attribute of the document node changes, because it treats the
 * document as a different node. Saving ("last modified"), commenting and starting a list all change one, and
 * redrawing a long document takes seconds. `updateView` keeps the drawn content when the changed attributes
 * are not drawn by any node view, or reach the view through decorations. Anything else redraws as before.
 */
import type { Node as PMNode } from 'prosemirror-model'
import type { EditorState } from 'prosemirror-state'
import type { EditorView } from 'prosemirror-view'
import { blockFacts, forEachBlock } from './blockFacts'

/** comments: shown by the comments pane; numbering: list labels are decorations, static content watches it itself. */
const NOT_DRAWN = new Set(['comments', 'numbering'])
/** Metadata that changes on save. Only document information fields could show it. */
const SAVE_METADATA = new Set(['modified', 'lastModifiedBy', 'revision'])
/** Fields whose text cannot depend on the metadata above; any other field type gets the full redraw. */
const PLAIN_FIELDS = new Set(['PAGE', 'NUMPAGES', 'SECTIONPAGES', 'DATE', 'TIME', 'AUTHOR', 'TITLE', 'FILENAME', 'NUMWORDS', 'NUMCHARS', 'SEQ', 'REF', 'PAGEREF', 'NOTEREF'])

type Attrs = Record<string, unknown>
const changedKeys = (a: Attrs, b: Attrs): string[] => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => a[k] !== b[k])

/** Whether a view of `prev` can show `next` without redrawing everything. */
export function drawnAttrsKept(prev: PMNode, next: PMNode): boolean {
  if (prev.type !== next.type) return false
  for (const key of changedKeys(prev.attrs, next.attrs)) {
    if (NOT_DRAWN.has(key)) continue
    if (key !== 'metadata' || !prev.attrs.metadata || !next.attrs.metadata) return false
    if (!changedKeys(prev.attrs.metadata as Attrs, next.attrs.metadata as Attrs).every(k => SAVE_METADATA.has(k))) return false
    let plain = true
    forEachBlock(next, block => { if (plain && !blockFacts(block).fields.every(f => PLAIN_FIELDS.has(String(f.node.attrs.fieldType).toUpperCase()))) plain = false })
    if (!plain) return false
  }
  return true
}

/** `view.updateState(state)` that does not redraw the document for attributes nobody draws. */
export function updateView(view: EditorView, state: EditorState): void {
  // `drawn`: the document as the view last drew it. Another plugin set means a new document: redraw.
  const desc = (view as unknown as { docView?: { node?: PMNode } }).docView
  const drawn = desc?.node, next = state.doc
  if (desc && drawn && drawn !== next && drawn.attrs !== next.attrs && view.state.plugins === state.plugins && drawnAttrsKept(drawn, next)) {
    desc.node = next.type.create(next.attrs, drawn.content, drawn.marks)
  }
  view.updateState(state)
}
