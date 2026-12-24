/**
 * Outline operations on a heading and everything under it: move, promote/demote, delete, select. Used by the
 * Navigation pane, Outline view, keyboard and Claude. Each is one transaction (one undo step).
 *
 * "Section" here is Word's outline sense (a heading with its content), not a page-layout section; content may
 * run across layout sections, which keep their own page setup.
 */
import { TextSelection, type Command, type EditorState, type Transaction } from 'prosemirror-state'
import type { Node as PMNode } from 'prosemirror-model'
import { docAttrs, documentOutline, findBlockById, type OutlineEntry } from '../model/document'
import { findStyle } from '../model/styles'
import { selectedParagraphs } from './query'
import { TRACK_SKIP_STEPS } from './trackChanges'

// The outline is read by panes and by every `enabled` check: compute it once per immutable document.
const outlines = new WeakMap<PMNode, OutlineEntry[]>()
export function outlineOf(doc: PMNode): OutlineEntry[] {
  let o = outlines.get(doc)
  if (!o) { o = documentOutline(doc); outlines.set(doc, o) }
  return o
}

export interface OutlineSection { index: number; entry: OutlineEntry; from: number; to: number; /** Index after the last heading inside. */ endIndex: number }

/** The heading at `pos` (the paragraph's position) with its range up to the next heading of the same or a higher level. */
export function outlineSection(doc: PMNode, pos: number): OutlineSection | null {
  const all = outlineOf(doc), index = all.findIndex(e => e.pos === pos)
  if (index < 0) return null
  const entry = all[index]
  let endIndex = index + 1
  while (endIndex < all.length && all[endIndex].level > entry.level) endIndex++
  return { index, entry, from: pos, to: endIndex < all.length ? blockStart(doc, all[endIndex].pos) : lastBlockEnd(doc), endIndex }
}
/** The heading whose content holds `pos` (the heading itself included), or null before the first heading. */
export function outlineSectionAt(doc: PMNode, pos: number): OutlineSection | null {
  const all = outlineOf(doc)
  let found = -1
  // Binary search: called on every caret move by the Navigation pane.
  for (let lo = 0, hi = all.length - 1; lo <= hi;) { const mid = (lo + hi) >> 1; if (all[mid].pos <= pos) { found = mid; lo = mid + 1 } else hi = mid - 1 }
  return found < 0 ? null : outlineSection(doc, all[found].pos)
}
/** A heading that opens a layout section: the content before it ends at the previous section's end. */
function blockStart(doc: PMNode, pos: number): number { return doc.resolve(pos).parent.type.name === 'section' && doc.resolve(pos).index(1) === 0 ? doc.resolve(pos).before(1) - 1 : pos }
const lastBlockEnd = (doc: PMNode): number => doc.content.size - 1

/** Headings inside a content control or similar container cannot be cut out as a section. */
const topLevel = (doc: PMNode, sec: OutlineSection): boolean => doc.resolve(sec.from).depth === 1 && doc.resolve(sec.to).depth === 1

/** Blocks of [from, to) grouped by layout section. */
function rangeBlocks(doc: PMNode, from: number, to: number): { section: number; first: number; last: number }[] {
  const out: { section: number; first: number; last: number }[] = []
  doc.forEach((section, offset, i) => {
    let first = -1, last = -1
    if (offset + section.nodeSize <= from || offset >= to) return
    section.forEach((_b, o, j) => { const p = offset + 1 + o; if (p >= from && p < to) { if (first < 0) first = j; last = j } })
    if (first >= 0) out.push({ section: i, first, last })
  })
  return out
}

/**
 * Move the heading at `pos` with its content so that it starts at the top-level block position `before`
 * (a heading's position, or null for the end of the document). Not possible into itself, or when the content
 * runs across a section break (the pages in between have their own layout).
 */
export function moveOutlineSection(pos: number, before: number | null): Command {
  return (state, dispatch) => {
    const doc = state.doc, sec = outlineSection(doc, pos)
    if (!sec) return false
    if (before !== null && before >= sec.from && before < sec.to) return false
    if (!topLevel(doc, sec)) return false
    const parts = rangeBlocks(doc, sec.from, sec.to)
    if (parts.length !== 1) return false
    const src = parts[0]
    let targetSection = doc.childCount - 1, targetIndex = doc.lastChild!.childCount
    if (before !== null) {
      const $t = doc.resolve(before)
      if ($t.depth !== 1) return false
      targetSection = $t.index(0); targetIndex = $t.index(1)
    }
    if (targetSection === src.section && (targetIndex === src.first || targetIndex === src.last + 1)) return false
    if (!dispatch) return true
    const children = (i: number): PMNode[] => { const out: PMNode[] = []; doc.child(i).forEach(n => { out.push(n) }); return out }
    const caret = state.selection.from - sec.from, inside = caret > 0 && state.selection.from < sec.to
    const tr = state.tr
    let landed: number
    const sectionStart = (d: PMNode, i: number): number => { let p = 0; for (let k = 0; k < i; k++) p += d.child(k).nodeSize; return p }
    if (targetSection === src.section) {
      const all = children(src.section), moving = all.slice(src.first, src.last + 1), start = sectionStart(doc, src.section) + 1
      const a = Math.min(src.first, targetIndex), b = Math.max(src.last + 1, targetIndex)
      const middle = targetIndex < src.first ? all.slice(targetIndex, src.first) : all.slice(src.last + 1, targetIndex)
      const size = (nodes: PMNode[]): number => nodes.reduce((s, n) => s + n.nodeSize, 0)
      const from = start + size(all.slice(0, a)), to = start + size(all.slice(0, b))
      tr.replaceWith(from, to, targetIndex < src.first ? [...moving, ...middle] : [...middle, ...moving])
      landed = targetIndex < src.first ? from : from + size(middle)
    } else {
      // Across layout sections: rebuild the ones involved in a single step.
      const a = Math.min(src.section, targetSection), b = Math.max(src.section, targetSection), rebuilt: PMNode[] = []
      const moving = children(src.section).slice(src.first, src.last + 1)
      for (let i = a; i <= b; i++) {
        let kids = children(i)
        if (i === src.section) { kids = kids.filter((_k, j) => j < src.first || j > src.last); if (!kids.length) kids = [state.schema.nodes.paragraph.create()] }
        if (i === targetSection) kids = [...kids.slice(0, targetIndex), ...moving, ...kids.slice(targetIndex)]
        rebuilt.push(doc.child(i).type.create(doc.child(i).attrs, kids))
      }
      const from = sectionStart(doc, a)
      tr.replaceWith(from, sectionStart(doc, b + 1), rebuilt)
      landed = sectionStart(tr.doc, targetSection) + 1
      for (let j = 0; j < targetIndex; j++) landed += tr.doc.child(targetSection).child(j).nodeSize
    }
    tr.setMeta(TRACK_SKIP_STEPS, [0])
    tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(landed + (inside ? caret : 1), tr.doc.content.size))))
    dispatch(tr.scrollIntoView())
    return true
  }
}

/** Move the heading and its content past the previous/next heading (Outline view's Move Up / Move Down). */
export function moveOutlineSectionBy(pos: number, dir: 1 | -1): Command {
  return (state, dispatch) => {
    const sec = outlineSection(state.doc, pos)
    if (!sec) return false
    const all = outlineOf(state.doc)
    if (dir < 0) {
      // Before the previous sibling, or before the parent when it is the first one under it.
      for (let i = sec.index - 1; i >= 0; i--) if (all[i].level <= sec.entry.level) return moveOutlineSection(pos, all[i].pos)(state, dispatch)
      return sec.index > 0 ? moveOutlineSection(pos, all[0].pos)(state, dispatch) : false
    }
    const next = all[sec.endIndex]
    if (!next) return false
    const after = next.level === sec.entry.level ? all[outlineSection(state.doc, next.pos)!.endIndex] : all[sec.endIndex + 1]
    return moveOutlineSection(pos, after ? after.pos : null)(state, dispatch)
  }
}

const HEADING = /^Heading([1-9])$/
/** Give a paragraph an outline level 1-9 (Word's Heading styles), or 0 for body text. */
function levelAttrs(state: EditorState, node: PMNode, level: number): Record<string, unknown> {
  const { styles } = docAttrs(state.doc)
  if (level === 0) return { ...node.attrs, outlineLevel: null, styleId: 'Normal' }
  if (findStyle(styles, `Heading${level}`)) return { ...node.attrs, styleId: `Heading${level}`, outlineLevel: null }
  return { ...node.attrs, outlineLevel: level - 1 }
}
function setLevels(state: EditorState, tr: Transaction, changes: { pos: number; level: number }[]): void {
  for (const c of changes) {
    const node = state.doc.nodeAt(c.pos)!
    // A custom style with its own outline level keeps its look; only the level changes.
    const custom = c.level > 0 && !HEADING.test(node.attrs.styleId) && node.attrs.outlineLevel !== null
    tr.setNodeMarkup(c.pos, undefined, custom ? { ...node.attrs, outlineLevel: c.level - 1 } : levelAttrs(state, node, c.level))
  }
}

/** Promote (-1) or demote (+1) a heading; its subheadings move with it unless `withChildren` is false. */
export function shiftOutlineLevel(pos: number, delta: 1 | -1, withChildren = true): Command {
  return (state, dispatch) => {
    const sec = outlineSection(state.doc, pos)
    if (!sec) return false
    const level = sec.entry.level + delta
    if (level < 1 || level > 9) return false
    if (dispatch) {
      const tr = state.tr
      const entries = withChildren ? outlineOf(state.doc).slice(sec.index, sec.endIndex) : [sec.entry]
      setLevels(state, tr, entries.map(e => ({ pos: e.pos, level: Math.max(1, Math.min(9, e.level + delta)) })))
      dispatch(tr.scrollIntoView())
    }
    return true
  }
}

/** Set the outline level of the selected paragraphs: 1-9 = heading, 0 = body text. */
export function setOutlineLevel(level: number): Command {
  return (state, dispatch) => {
    if (!Number.isInteger(level) || level < 0 || level > 9) return false
    const paras = selectedParagraphs(state)
    if (!paras.length) return false
    if (dispatch) { const tr = state.tr; setLevels(state, tr, paras.map(p => ({ pos: p.pos, level }))); dispatch(tr.scrollIntoView()) }
    return true
  }
}

/**
 * Promote/demote the selected paragraphs as Outline view does: headings change level; body text promoted
 * becomes a heading at the level of the one above it, demoted one level below that.
 */
export function promoteSelection(delta: 1 | -1, withChildren = false): Command {
  return (state, dispatch) => {
    const all = outlineOf(state.doc), changes = new Map<number, number>()
    for (const { pos } of selectedParagraphs(state)) {
      const entry = all.find(e => e.pos === pos)
      if (!entry) {
        const above = [...all].reverse().find(e => e.pos < pos)?.level ?? 1
        changes.set(pos, delta < 0 ? above : Math.min(9, above + 1))
      } else {
        const list = withChildren ? all.slice(outlineSection(state.doc, pos)!.index, outlineSection(state.doc, pos)!.endIndex) : [entry]
        for (const e of list) { const level = Math.max(1, Math.min(9, e.level + delta)); if (level !== e.level && !changes.has(e.pos)) changes.set(e.pos, level) }
      }
    }
    if (!changes.size) return false
    if (dispatch) { const tr = state.tr; setLevels(state, tr, [...changes].map(([pos, level]) => ({ pos, level }))); dispatch(tr.scrollIntoView()) }
    return true
  }
}

/** Delete a heading and everything under it. */
export function deleteOutlineSection(pos: number): Command {
  return (state, dispatch) => {
    const sec = outlineSection(state.doc, pos)
    if (!sec || !topLevel(state.doc, sec)) return false
    if (dispatch) {
      const tr = state.tr
      // Back to front, one layout section at a time, so section breaks in between keep their page setup.
      for (const part of rangeBlocks(state.doc, sec.from, sec.to).reverse()) {
        const section = state.doc.child(part.section)
        let start = 1
        for (let i = 0; i < part.section; i++) start += state.doc.child(i).nodeSize
        let from = start, to = start
        section.forEach((n, o, j) => { if (j < part.first) from = start + o + n.nodeSize; if (j <= part.last) to = start + o + n.nodeSize })
        if (part.first === 0 && part.last === section.childCount - 1) {
          if (tr.doc.childCount > 1 && part.section > 0) tr.delete(start - 1, start - 1 + section.nodeSize)
          else tr.replaceWith(from, to, state.schema.nodes.paragraph.create())
        } else tr.delete(from, to)
      }
      dispatch(tr.scrollIntoView())
    }
    return true
  }
}

/** Selection covering the heading and everything under it. */
export function outlineSelection(doc: PMNode, pos: number): TextSelection | null {
  const sec = outlineSection(doc, pos)
  if (!sec) return null
  const sel = TextSelection.between(doc.resolve(sec.from + 1), doc.resolve(Math.max(sec.from + 1, sec.to - 1)), -1)
  return sel instanceof TextSelection ? sel : null
}

/** Position of a heading given by block id (Claude tools). */
export function headingPos(doc: PMNode, id: string): number {
  const found = findBlockById(doc, id)
  if (!found) throw new Error(`Block not found: ${id}`)
  if (!outlineSection(doc, found.pos)) throw new Error(`Block ${id} is not a heading. Use read_outline to list headings.`)
  return found.pos
}
