import { EditorState, type Command } from 'prosemirror-state'
import { documentOutline, newId } from '../model/document'
import { schema } from '../model/schema'
import { insertField, referenceTarget } from './fields'
export interface CrossReference {
  kind: 'heading' | 'bookmark' | 'caption' | 'footnote'
  /** Bookmark name, or stable heading/caption/footnote id from read tools. */
  target: string
  reference?: 'text' | 'page' | 'number' | 'aboveBelow'
  hyperlink?: boolean
}
/** Native hidden range bookmarks make generated references survive a DOCX round trip. */
export const insertCrossReference = (opts: CrossReference): Command => (state, dispatch) => {
  const target = referenceTarget(state.doc, opts.target)
  let bookmark = false
  if (opts.kind === 'bookmark') state.doc.descendants(n => { if (n.type.name === 'bookmark' && n.attrs.name === opts.target) bookmark = true })
  if (!target && !bookmark) throw new Error('Reference source not found (bookmark name or stable target id required).')
  if (opts.kind === 'heading' && !documentOutline(state.doc).some(h => h.id === opts.target)) throw new Error('Expected a heading id.')
  if (opts.kind === 'caption' && target?.node?.attrs.styleId !== 'Caption') throw new Error('Expected a caption paragraph id.')
  if (opts.kind === 'footnote' && target?.node?.type.name !== 'footnote') throw new Error('Expected a footnote/endnote id.')
  const tr = state.tr
  let name = opts.target
  if (opts.kind !== 'bookmark' && target) {
    name = '_' + newId('Ref').replace(/[^a-zA-Z0-9_]/g, '').slice(0, 38)
    let from = target.from, to = target.to
    if (target.node?.type.name === 'paragraph') {
      from++; to--
      if (opts.kind === 'caption' && opts.reference === 'number') target.node.forEach((node, offset) => {
        if (node.type.name === 'field' && node.attrs.fieldType === 'SEQ') { from = target.from + 1 + offset; to = from + node.nodeSize }
      })
    }
    tr.insert(to, schema.nodes.bookmark.create({ name, kind: 'end' })).insert(from, schema.nodes.bookmark.create({ name, kind: 'start' }))
  }
  const type = opts.reference === 'page' ? 'PAGEREF' : opts.kind === 'footnote' && opts.reference !== 'aboveBelow' ? 'NOTEREF' : 'REF'
  const instruction = `${type} "${name}"${opts.reference === 'number' && opts.kind === 'heading' ? ' \\n' : opts.reference === 'aboveBelow' ? ' \\p' : ''}${opts.hyperlink !== false ? ' \\h' : ''}`
  const next = EditorState.create({ doc: tr.doc, selection: tr.selection, storedMarks: state.storedMarks })
  if (!insertField(type, { instruction })(next, update => {
    for (const step of update.steps) tr.step(step)
    tr.setSelection(update.selection.getBookmark().resolve(tr.doc))
  })) return false
  if (dispatch) dispatch(tr.scrollIntoView())
  return true
}
