/** Insertion and structural editing commands. */
import { NodeSelection, TextSelection, type Command, type EditorState } from 'prosemirror-state'
import { Fragment, Slice, type Node as PMNode } from 'prosemirror-model'
import { schema } from '../model/schema'
import { defaultSectionAttrs, docAttrs, newId, textWithTabs } from '../model/document'
import { findStyle } from '../model/styles'
import { paragraphAt, sectionAt } from './query'

/** Insert plain text at the selection with the current typing marks (\t -> tab nodes, \n -> new paragraphs). */
export function insertText(text: string): Command {
  return (state, dispatch) => {
    const $from = state.selection.$from
    if (!$from.parent.inlineContent) return false
    if (dispatch) {
      const marks = state.storedMarks ?? $from.marks()
      const inline = (line: string) => textWithTabs(line).map(n => n.isText ? n.mark(marks) : n)
      const lines = text.replace(/\r\n?/g, '\n').split('\n')
      const tr = state.tr
      if (lines.length === 1) tr.replaceSelection(new Slice(Fragment.from(inline(lines[0])), 0, 0))
      else {
        const attrs = { ...$from.parent.attrs, id: null }
        tr.replaceSelection(new Slice(Fragment.from(lines.map(l => schema.nodes.paragraph.create(attrs, inline(l)))), 1, 1))
      }
      dispatch(tr.scrollIntoView())
    }
    return true
  }
}

/** Insert an inline node (image, tab, field, footnote, shape, chart, equation, bookmark) at the cursor, or after the selection instead of in its place. */
export function insertInline(node: PMNode, after = false): Command {
  return (state, dispatch) => {
    const at = after && !state.selection.empty ? state.selection.$to : state.selection.$from
    if (!at.parent.inlineContent) return false
    // A selected picture, shape or chart is kept: the new object goes after it.
    const objects = ['image', 'shape', 'chart'], keep = after && !state.selection.empty || state.selection instanceof NodeSelection && objects.includes(state.selection.node.type.name) && objects.includes(node.type.name)
    if (dispatch) dispatch((keep ? state.tr.setSelection(TextSelection.create(state.doc, after ? at.pos : state.selection.to)) : state.tr).replaceSelectionWith(node, true).scrollIntoView())
    return true
  }
}

/** Insert block node(s) after splitting the current paragraph at the cursor (page break, table, rule, TOC). */
export function insertBlock(nodes: PMNode | PMNode[], selectInside = false): Command {
  return (state, dispatch) => {
    const list = Array.isArray(nodes) ? nodes : [nodes]
    const para = paragraphAt(state)
    if (!para) return false
    if (dispatch) {
      const tr = state.tr.deleteSelection()
      const $pos = tr.selection.$from
      let insertAt: number
      const paraNode = $pos.parent
      if (paraNode.type.name === 'paragraph' && paraNode.content.size === 0) insertAt = $pos.before()
      else if ($pos.parentOffset === 0) insertAt = $pos.before()
      else if ($pos.parentOffset === paraNode.content.size) insertAt = $pos.after()
      else { tr.split($pos.pos); insertAt = tr.mapping.map($pos.pos) - 1 }
      const emptyPara = paraNode.type.name === 'paragraph' && paraNode.content.size === 0
      tr.insert(insertAt, list)
      const after = insertAt + list.reduce((n, b) => n + b.nodeSize, 0)
      // Keep a paragraph after the inserted blocks so the cursor has somewhere to go.
      if (!emptyPara && !(tr.doc.resolve(after).nodeAfter?.type.name === 'paragraph')) tr.insert(after, schema.nodes.paragraph.create({ id: newId('p') }))
      const target = selectInside ? insertAt + 1 : after + 1
      try { tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(target, tr.doc.content.size - 1)))) } catch { /* keep mapped selection */ }
      dispatch(tr.scrollIntoView())
    }
    return true
  }
}

export const insertPageBreak = (): Command => insertBlock(schema.nodes.page_break.create())
export const insertColumnBreak = (): Command => insertLineBreak('column')
export const insertHorizontalRule = (): Command => insertBlock(schema.nodes.horizontal_rule.create())
export const insertTab = (): Command => insertInline(schema.nodes.tab.create())
export const insertLineBreak = (type: 'line' | 'column' = 'line'): Command => insertInline(schema.nodes.hard_break.create({ type }))

/** Build an empty table node. widths in px (colwidth convention). */
export function createTable(rows: number, cols: number, opts: { styleId?: string; header?: boolean; contentWidth?: number } = {}): PMNode {
  if (rows < 1 || cols < 1 || rows > 500 || cols > 63) throw new Error('Tables must have 1-500 rows and 1-63 columns.')
  const width = Math.floor(((opts.contentWidth ?? 468) * 96 / 72) / cols)
  const rowNodes = Array.from({ length: rows }, (_, r) => schema.nodes.table_row.create({ header: Boolean(opts.header && r === 0) },
    Array.from({ length: cols }, () => schema.nodes.table_cell.create({ colwidth: [width] }, schema.nodes.paragraph.create({ id: newId('p') })))))
  return schema.nodes.table.create({ id: newId('t'), styleId: opts.styleId ?? 'TableGrid' }, rowNodes)
}

/** Insert a rows x cols table at the cursor, sized to the section's text width; cursor goes to the first cell. */
export function insertTable(rows: number, cols: number, opts: { styleId?: string; header?: boolean } = {}): Command {
  return (state, dispatch) => {
    const sec = sectionAt(state)
    const a = sec?.node.attrs
    const contentWidth = a ? a.pageWidth - a.margins.left - a.margins.right : 468
    return insertBlock(createTable(rows, cols, { ...opts, contentWidth }), true)(state, dispatch)
  }
}

/** Insert an image (data URL). Width/height in points; scaled to fit the text width if larger. */
export function insertImage(attrs: { src: string; alt?: string; width?: number; height?: number; wrap?: string }): Command {
  return (state, dispatch) => {
    if (!/^data:image\/(png|jpe?g|gif|webp|bmp|svg\+xml);base64,/i.test(attrs.src)) throw new Error('Images must be embedded data: URLs (png, jpeg, gif, webp, bmp, svg).')
    const sec = sectionAt(state)?.node.attrs
    const maxWidth = sec ? sec.pageWidth - sec.margins.left - sec.margins.right : 468
    let { width, height } = attrs
    if (width && height && width > maxWidth) { height = height * maxWidth / width; width = maxWidth }
    const maxHeight = sec ? sec.pageHeight - sec.margins.top - sec.margins.bottom : 648
    if (width && height && height > maxHeight) { width = width * maxHeight / height; height = maxHeight }
    return insertInline(schema.nodes.image.create({ ...attrs, id: newId('img'), width: width ?? null, height: height ?? null }))(state, dispatch)
  }
}

/** Insert a hyperlink: wraps the selection, or inserts `text` (defaults to the URL) when empty. */
export function insertLink(href: string, text?: string, title?: string): Command {
  return (state, dispatch) => {
    if (!/^(https?:|mailto:|tel:|#)/i.test(href)) throw new Error('Links must be http(s), mailto, tel or #bookmark.')
    const mark = schema.marks.link.create({ href, title: title ?? null })
    if (dispatch) {
      const tr = state.tr
      const { from, to, empty } = state.selection
      if (empty || text) {
        const node = schema.text(text || href, [...(state.storedMarks ?? state.selection.$from.marks()).filter(m => m.type.name !== 'link'), mark])
        tr.replaceSelectionWith(node, false)
      } else tr.removeMark(from, to, schema.marks.link).addMark(from, to, mark)
      dispatch(tr.scrollIntoView())
    }
    return true
  }
}

/**
 * Insert a section break at the cursor: the current section is split, the new section copies the page
 * setup and starts as `breakType`. Headers/footers are left empty so they inherit (Link to Previous).
 */
export function insertSectionBreak(breakType: 'nextPage' | 'continuous' | 'evenPage' | 'oddPage' = 'nextPage'): Command {
  return (state, dispatch) => {
    const sec = sectionAt(state)
    const para = paragraphAt(state)
    if (!sec || !para) return false
    const $pos = state.doc.resolve(para.pos)
    if ($pos.depth !== 1) return false // section breaks only between top-level blocks (not inside tables)
    if (dispatch) {
      const tr = state.tr.deleteSelection()
      const cursor = tr.selection.from
      // Split paragraph, then split the section between the two halves.
      const typesAfter = [{ type: schema.nodes.section, attrs: { ...sec.node.attrs, id: defaultSectionAttrs().id, headers: {}, footers: {}, pageNumberStart: null, pageWidth: sec.node.attrs.pageWidth, pageHeight: sec.node.attrs.pageHeight, orientation: sec.node.attrs.orientation, margins: sec.node.attrs.margins, columns: sec.node.attrs.columns, breakType } }, { type: schema.nodes.paragraph, attrs: { ...para.node.attrs, id: newId('p') } }]
      // ReplaceStep split (canSplit refuses isolating sections, but splitting a top-level paragraph + its section is valid).
      tr.split(cursor, 2, typesAfter)
      dispatch(tr.scrollIntoView())
    }
    return true
  }
}

/** Patch the attrs of the section containing the selection (page setup, columns, headers...). */
export function setSectionAttrs(patch: Record<string, unknown>, pos?: number): Command {
  return (state, dispatch) => {
    const sec = sectionAt(state, pos)
    if (!sec) return false
    if (dispatch) dispatch(state.tr.setNodeMarkup(sec.pos, undefined, { ...sec.node.attrs, ...patch }))
    return true
  }
}

/** Patch every section (Word "apply to whole document"). */
export function setAllSectionAttrs(patch: Record<string, unknown>): Command {
  return (state, dispatch) => {
    if (dispatch) {
      const tr = state.tr
      state.doc.forEach((node, offset) => { if (node.type.name === 'section') for (const [k, v] of Object.entries(patch)) tr.setNodeAttribute(offset, k, v) })
      dispatch(tr)
    }
    return true
  }
}

/**
 * Enter: split the paragraph. A new paragraph after a heading gets the style's `next` style; Enter in an
 * empty list paragraph leaves the list (Word behaviour). Returns false when not in a paragraph.
 */
export const splitParagraph: Command = (state: EditorState, dispatch) => {
  const { $from, $to } = state.selection
  if (state.selection instanceof NodeSelection || !$from.sameParent($to) || $from.parent.type.name !== 'paragraph') return false
  const para = $from.parent
  if (para.content.size === 0 && para.attrs.numId) {
    if (dispatch) dispatch(state.tr.setNodeMarkup($from.before(), undefined, { ...para.attrs, numId: null, numLevel: 0, styleId: para.attrs.styleId === 'ListParagraph' ? 'Normal' : para.attrs.styleId }))
    return true
  }
  if (dispatch) {
    const atEnd = $to.parentOffset === para.content.size
    const style = findStyle(docAttrs(state.doc).styles, para.attrs.styleId)
    const nextStyle = atEnd && style?.next && style.next !== para.attrs.styleId ? style.next : para.attrs.styleId
    const nextAttrs = nextStyle !== para.attrs.styleId
      ? { ...para.attrs, id: newId('p'), styleId: nextStyle, outlineLevel: null, pageBreakBefore: null, keepNext: null }
      : { ...para.attrs, id: newId('p'), pageBreakBefore: null }
    const tr = state.tr.deleteSelection()
    const marks = state.storedMarks ?? ($to.parentOffset ? $from.marks() : null)
    tr.split(tr.selection.from, 1, [{ type: schema.nodes.paragraph, attrs: nextAttrs }])
    if (marks && atEnd) tr.ensureMarks(marks.filter(m => !['link', 'comment', 'insertion', 'deletion'].includes(m.type.name)))
    dispatch(tr.scrollIntoView())
  }
  return true
}
