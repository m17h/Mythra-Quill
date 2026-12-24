/** Word's keyboard editing: by word, by paragraph, moving paragraphs, fields to text. DOM-free. */
import { NodeSelection, Selection, TextSelection, type Command, type EditorState } from 'prosemirror-state'
import { isInTable, selectedRect } from 'prosemirror-tables'
import type { Node as PMNode } from 'prosemirror-model'
import { PARAGRAPH_ATTRS } from '../model/schema'
import { fieldResult, type FieldContext } from './fields'
import { selectedParagraphs } from './query'
import { TRACK_SKIP_STEPS } from './trackChanges'

const kind = (c: string): 'word' | 'space' | 'other' => /\s/.test(c) ? 'space' : /[\p{L}\p{N}\p{M}_'’]/u.test(c) ? 'word' : 'other'
const textOf = (p: PMNode): string => p.textBetween(0, p.content.size, undefined, l => l.type.name === 'tab' ? '\t' : '\ufffc')

/** Offset of the previous/next word boundary in a paragraph, as Word's Ctrl+Left / Ctrl+Right count it. */
export function wordBoundary(text: string, at: number, dir: 1 | -1): number {
  let i = at
  if (dir < 0) {
    while (i > 0 && kind(text[i - 1]) === 'space') i--
    if (i > 0) { const k = kind(text[i - 1]); while (i > 0 && kind(text[i - 1]) === k && (k === 'word' || text[i - 1] !== '\ufffc')) i--; if (i === at) i-- }
    return Math.max(0, i)
  }
  if (i < text.length) {
    const k = kind(text[i])
    if (k !== 'space') { const start = i; while (i < text.length && kind(text[i]) === k && text[i] !== '\ufffc') i++; if (i === start) i++ }
    while (i < text.length && kind(text[i]) === 'space') i++
  }
  return i
}

/** Ctrl+Backspace / Ctrl+Delete. At the edge of a paragraph it falls back to the plain key (returns false). */
export function deleteWord(dir: 1 | -1): Command {
  return (state, dispatch) => {
    const { $from, empty } = state.selection
    if (!empty) { dispatch?.(state.tr.deleteSelection().scrollIntoView()); return true }
    if (!$from.parent.isTextblock) return false
    const text = textOf($from.parent), at = $from.parentOffset, to = wordBoundary(text, at, dir)
    if (to === at) return false
    if (dispatch) dispatch(state.tr.delete($from.start() + Math.min(at, to), $from.start() + Math.max(at, to)).scrollIntoView())
    return true
  }
}

/** Start of this paragraph (or of the one before when already there) / start of the next one. */
export function paragraphMove(state: EditorState, dir: 1 | -1, head = state.selection.head): number {
  const $h = state.doc.resolve(head)
  if (dir < 0 && $h.parent.isTextblock && $h.parentOffset > 0) return $h.start()
  let from = $h.parent.isTextblock ? (dir < 0 ? $h.before() : $h.after()) : head
  for (let guard = 0; guard < 50; guard++) {
    const next = Selection.findFrom(state.doc.resolve(from), dir, true)
    if (!next) return dir < 0 ? head : $h.parent.isTextblock ? $h.end() : head
    const $n = next.$head
    if ($n.parent.isTextblock) return $n.start()
    from = dir < 0 ? $n.before() : $n.after()
  }
  return head
}

/**
 * Move the selected paragraphs (or table rows, inside a table) past the previous/next paragraph.
 * Merged cells across the two rows, and the edges of the document, stop it.
 */
export function moveParagraphs(dir: 1 | -1): Command {
  return (state, dispatch) => {
    if (isInTable(state)) return moveRows(dir)(state, dispatch)
    const sel = state.selection, range = sel.$from.blockRange(sel.$to)
    if (!range || range.parent.type.name === 'doc') return false
    const { parent, startIndex, endIndex } = range
    const target = dir < 0 ? startIndex - 1 : endIndex
    if (target < 0 || target >= parent.childCount) return false
    if (dispatch) {
      const sibling = parent.child(target), moving: PMNode[] = []
      for (let i = startIndex; i < endIndex; i++) moving.push(parent.child(i))
      const from = dir < 0 ? range.start - sibling.nodeSize : range.start, to = dir < 0 ? range.end : range.end + sibling.nodeSize
      const tr = state.tr.replaceWith(from, to, dir < 0 ? [...moving, sibling] : [sibling, ...moving]).setMeta(TRACK_SKIP_STEPS, [0])
      const shift = dir * sibling.nodeSize
      tr.setSelection(sel instanceof NodeSelection ? NodeSelection.create(tr.doc, sel.from + shift) : TextSelection.create(tr.doc, sel.anchor + shift, sel.head + shift))
      dispatch(tr.scrollIntoView())
    }
    return true
  }
}

function moveRows(dir: 1 | -1): Command {
  return (state, dispatch) => {
    const rect = selectedRect(state), { map, table, tableStart, top, bottom } = rect
    const target = dir < 0 ? top - 1 : bottom
    if (target < 0 || target >= map.height) return false
    const first = Math.min(top, target), last = Math.max(bottom - 1, target)
    // A cell that spans out of the rows being swapped would be torn apart.
    const border = dir < 0 ? top : bottom
    for (const edge of [first, border, last + 1]) {
      if (edge <= 0 || edge >= map.height) continue
      for (let c = 0; c < map.width; c++) if (map.map[(edge - 1) * map.width + c] === map.map[edge * map.width + c]) return false
    }
    if (dispatch) {
      const rows: PMNode[] = []
      let from = tableStart, to = tableStart
      table.forEach((row, offset, i) => { if (i < first) from = tableStart + offset + row.nodeSize; if (i <= last) to = tableStart + offset + row.nodeSize; if (i >= first && i <= last) rows.push(row) })
      const swapped = dir < 0 ? [...rows.slice(1), rows[0]] : [rows.at(-1)!, ...rows.slice(0, -1)]
      const shift = dir * (dir < 0 ? rows[0] : rows.at(-1)!).nodeSize
      const tr = state.tr.replaceWith(from, to, swapped).setMeta(TRACK_SKIP_STEPS, [0])
      const $head = tr.doc.resolve(state.selection.from + shift + (state.selection instanceof TextSelection ? 0 : 1))
      tr.setSelection(TextSelection.near($head))
      dispatch(tr.scrollIntoView())
    }
    return true
  }
}

const KEEP = new Set(['id', 'styleId', 'markRevision', 'propRevision', 'dropCap', 'direction'])
/** Ctrl+Q: remove direct paragraph formatting, back to what the style says. */
export const resetParagraph: Command = (state, dispatch) => {
  const paras = selectedParagraphs(state)
  if (!paras.length) return false
  if (dispatch) {
    const tr = state.tr
    for (const { node, pos } of paras) {
      const attrs = { ...node.attrs }
      for (const k of PARAGRAPH_ATTRS) if (!KEEP.has(k)) attrs[k] = k === 'numLevel' ? 0 : null
      tr.setNodeMarkup(pos, undefined, attrs)
    }
    dispatch(tr.scrollIntoView())
  }
  return true
}

/** Fields in the selection, or the one next to the caret. */
export function fieldsAt(state: EditorState): { pos: number; node: PMNode }[] {
  const out: { pos: number; node: PMNode }[] = [], { from, to, empty, $from } = state.selection
  if (empty) {
    if ($from.nodeAfter?.type.name === 'field') out.push({ pos: from, node: $from.nodeAfter })
    else if ($from.nodeBefore?.type.name === 'field') out.push({ pos: from - $from.nodeBefore.nodeSize, node: $from.nodeBefore })
    return out
  }
  state.doc.nodesBetween(from, to, (node, pos) => { if (node.type.name === 'field') out.push({ pos, node }); return true })
  return out
}
/** Ctrl+Shift+F9: turn fields into the text they show now. */
export function unlinkFields(contextAt: (pos: number) => FieldContext = () => ({})): Command {
  return (state, dispatch) => {
    const fields = fieldsAt(state)
    if (!fields.length) return false
    if (dispatch) {
      const tr = state.tr
      for (const { pos, node } of fields.reverse()) {
        const text = fieldResult(node, { doc: state.doc, pos, ...contextAt(pos) })
        const marks = node.marks.filter(m => !(m.type.name === 'link' && String(m.attrs.href).startsWith('#')))
        if (text) tr.replaceWith(pos, pos + node.nodeSize, state.schema.text(text, marks)); else tr.delete(pos, pos + node.nodeSize)
      }
      dispatch(tr.scrollIntoView())
    }
    return true
  }
}
/** Position of the next/previous field after/before the selection, wrapping around the document. */
export function fieldNear(state: EditorState, dir: 1 | -1): number | null {
  const all: number[] = []
  state.doc.descendants((n, pos) => { if (n.type.name === 'field') all.push(pos) })
  if (!all.length) return null
  const { from, to } = state.selection
  if (dir > 0) return all.find(p => p >= to || (p > from && !(state.selection instanceof NodeSelection))) ?? all[0]
  return [...all].reverse().find(p => p < from) ?? all.at(-1)!
}

/**
 * F8 pressed again and again: the word, the sentence, the paragraph, then the whole document.
 * Returns the next larger unit around the selection, or null when everything is selected.
 */
export function growSelection(state: EditorState): { from: number; to: number } | null {
  const { from, to, $from, $to } = state.selection
  const larger = (a: number, b: number): boolean => a <= from && b >= to && (a < from || b > to)
  if ($from.sameParent($to) && $from.parent.isTextblock) {
    const start = $from.start(), text = textOf($from.parent), a = $from.parentOffset, b = $to.parentOffset
    let ws = a, we = b
    // Only finish words the selection is in the middle of, never reach for the one next to it.
    if (a === b || kind(text[a]) === 'word') while (ws > 0 && kind(text[ws - 1]) === 'word') ws--
    if (a === b || kind(text[b - 1]) === 'word') while (we < text.length && kind(text[we]) === 'word') we++
    if (larger(start + ws, start + we) && ws !== we) return { from: start + ws, to: start + we }
    const before = text.slice(0, a), ends = [...before.matchAll(/[.!?…]["'”’)\]]*\s+/g)], last = ends.at(-1)
    const ss = last ? last.index + last[0].length : 0
    const done = b > ss && /[.!?…]["'”’)\]]*\s*$/.test(text.slice(ss, b))
    const m = done ? null : /[.!?…]["'”’)\]]*(\s+|$)/.exec(text.slice(Math.max(b - 1, ss)))
    const se = m ? Math.max(b - 1, ss) + m.index + m[0].length : done ? b : text.length
    if (larger(start + ss, start + se)) return { from: start + ss, to: start + se }
    if (larger(start, $from.end())) return { from: start, to: $from.end() }
  }
  const first = Selection.atStart(state.doc).from, end = Selection.atEnd(state.doc).to
  return larger(first, end) ? { from: first, to: end } : null
}
