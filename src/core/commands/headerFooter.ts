import type { Command } from 'prosemirror-state'
import type { Node as PMNode } from 'prosemirror-model'
import { schema, type BlockJSON } from '../model/schema'
import { sections } from '../model/document'
export type HeaderFooterKind = 'headers' | 'footers'
export type HeaderFooterVariant = 'default' | 'first' | 'even'
export const setHeaderFooter = (sectionId: string, kind: HeaderFooterKind, variant: HeaderFooterVariant, blocks: BlockJSON[] | undefined): Command => (state, dispatch) => {
  const section = sections(state.doc).find(s => s.attrs.id === sectionId)
  if (!section) return false
  for (const b of blocks ?? []) { const n = schema.nodeFromJSON(b); n.check(); if (!n.type.spec.group?.split(' ').includes('block')) throw new Error('Header/footer content must contain document blocks, not sections or inline nodes.') }
  const value = { ...section.attrs[kind] }
  if (blocks === undefined) delete value[variant]; else value[variant] = blocks
  if (dispatch) dispatch(state.tr.setNodeAttribute(section.pos, kind, value))
  return true
}
export function effectiveHeaderFooter(doc: PMNode, sectionIndex: number, kind: HeaderFooterKind, variant: HeaderFooterVariant): BlockJSON[] | null {
  const all = sections(doc)
  if (sectionIndex < 0 || sectionIndex >= all.length) return null
  for (let i = sectionIndex; i >= 0; i--) if (all[i].attrs[kind][variant] !== undefined) return all[i].attrs[kind][variant]!
  return null
}
