import type { Command } from 'prosemirror-state'
import { docAttrs } from '../model/document'
import type { DocMetadata, DocSettings } from '../model/schema'
export const setMetadata = (patch: Partial<DocMetadata>): Command => (state, dispatch) => {
  if (dispatch) dispatch(state.tr.setDocAttribute('metadata', { ...docAttrs(state.doc).metadata, ...patch }))
  return true
}
export const setSettings = (patch: Partial<DocSettings>): Command => (state, dispatch) => {
  if (dispatch) dispatch(state.tr.setDocAttribute('settings', { ...docAttrs(state.doc).settings, ...patch }))
  return true
}
