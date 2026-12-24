import { Selection, type Command } from 'prosemirror-state'
import type { Node as PMNode } from 'prosemirror-model'
import { TRACK_RESOLUTION } from './trackChanges'

/** Swap in another document (an earlier version) as one ordinary edit, so Undo brings the current one back. */
export const replaceDocument = (doc: PMNode): Command => (state, dispatch) => {
  if (dispatch) {
    const tr = state.tr.replaceWith(0, state.doc.content.size, doc.content)
    for (const [key, value] of Object.entries(doc.attrs)) if (value !== state.doc.attrs[key]) tr.setDocAttribute(key, value)
    dispatch(tr.setSelection(Selection.atStart(tr.doc)).setMeta(TRACK_RESOLUTION, true).scrollIntoView())
  }
  return true
}
