/** Character + paragraph formatting, styles and lists. All are ProseMirror commands. */
import type { Command, EditorState, Transaction } from 'prosemirror-state'
import { AllSelection } from 'prosemirror-state'
import type { MarkType } from 'prosemirror-model'
import { FORMAT_MARKS, PARAGRAPH_ATTRS, type ParagraphAttrName } from '../model/schema'
import { docAttrs, newId } from '../model/document'
import { findStyle } from '../model/styles'
import type { NumberingDef } from '../model/numbering'
import { formattingAt, selectedParagraphs } from './query'

const markType = (state: EditorState, name: string): MarkType => {
  const t = state.schema.marks[name]
  if (!t) throw new Error(`Unknown mark: ${name}`)
  return t
}

/** Toggle a presence mark (bold, italic, underline, strike, caps, ...). */
export function toggleFormat(name: string, attrs: Record<string, unknown> | null = null): Command {
  return (state, dispatch) => {
    markType(state, name)
    const f = formattingAt(state)
    const key = ({ small_caps: 'smallCaps', vert_align: 'vertAlign' } as Record<string, string>)[name] ?? name
    const active = name === 'underline' ? !!f.underline && f.underline !== 'none' : name === 'strike' ? !!(f.strike || f.doubleStrike) : Boolean(f[key as keyof typeof f])
    return active ? removeFormat(name)(state, dispatch) : setFormat(name, attrs)(state, dispatch)
  }
}

/**
 * Apply a mark with attrs (replacing the same mark type), e.g. setFormat('font_size', { size: 14 }).
 * With an empty selection it sets stored marks (formatting for the next typed text).
 */
export function setFormat(name: string, attrs: Record<string, unknown> | null = null): Command {
  return (state, dispatch) => {
    const type = markType(state, name)
    const mark = type.create(attrs ?? undefined)
    const { empty, ranges } = state.selection
    if (dispatch) {
      const tr = state.tr
      adjustRunOff(state, tr, name, false)
      if (empty) tr.addStoredMark(mark)
      else for (const r of ranges) { tr.removeMark(r.$from.pos, r.$to.pos, type); tr.addMark(r.$from.pos, r.$to.pos, mark) }
      dispatch(tr.scrollIntoView())
    }
    return true
  }
}

export function removeFormat(name: string): Command {
  return (state, dispatch) => {
    const type = markType(state, name)
    if (dispatch) {
      const tr = state.tr
      adjustRunOff(state, tr, name, true)
      if (state.selection.empty) tr.removeStoredMark(type)
      else for (const r of state.selection.ranges) tr.removeMark(r.$from.pos, r.$to.pos, type)
      dispatch(tr.scrollIntoView())
    }
    return true
  }
}

/** Superscript / subscript toggles (mutually exclusive). */
export function toggleVertAlign(value: 'superscript' | 'subscript'): Command {
  return (state, dispatch) => {
    const current = formattingAt(state).vertAlign
    return current === value ? removeFormat('vert_align')(state, dispatch) : setFormat('vert_align', { value })(state, dispatch)
  }
}

/** Remove all character formatting marks (Ctrl+Space); with `paragraphs`, also reset paragraph attrs and style to Normal. */
export function clearFormatting(paragraphs = true): Command {
  return (state, dispatch) => {
    if (dispatch) {
      const tr = state.tr
      const { from, to, empty } = state.selection
      for (const name of FORMAT_MARKS) { const t = state.schema.marks[name]; if (empty) tr.removeStoredMark(t); else tr.removeMark(from, to, t) }
      if (paragraphs) for (const { node, pos } of selectedParagraphs(state)) tr.setNodeMarkup(pos, undefined, { ...defaultParagraphAttrs(), id: node.attrs.id, markRevision: node.attrs.markRevision, propRevision: node.attrs.propRevision, numId: node.attrs.numId, numLevel: node.attrs.numLevel })
      dispatch(tr.scrollIntoView())
    }
    return true
  }
}

const OFF_PROPS = ['bold', 'italic', 'underline', 'strike', 'caps', 'small_caps', 'hidden', 'vert_align']
/** Preserve other off entries independently for each formatting run. */
function adjustRunOff(state: EditorState, tr: Transaction, name: string, off: boolean): void {
  if (!OFF_PROPS.includes(name)) return
  const type = state.schema.marks.run_off
  const adjust = (marks: readonly import('prosemirror-model').Mark[], from?: number, to?: number) => {
    const old = (marks.find(m => m.type === type)?.attrs.props ?? []) as string[]
    const props = [...old.filter(p => p !== name), ...(off ? [name] : [])]
    if (from === undefined) { tr.removeStoredMark(type); if (props.length) tr.addStoredMark(type.create({ props })) }
    else { tr.removeMark(from, to!, type); if (props.length) tr.addMark(from, to!, type.create({ props })) }
  }
  if (state.selection.empty) adjust(state.storedMarks ?? state.selection.$from.marks())
  else state.doc.nodesBetween(state.selection.from, state.selection.to, (node, pos) => {
    if (node.isInline) { adjust(node.marks, Math.max(pos, state.selection.from), Math.min(pos + node.nodeSize, state.selection.to)); return false }
    return true
  })
}

function defaultParagraphAttrs(): Record<string, unknown> {
  return Object.fromEntries(PARAGRAPH_ATTRS.map(k => [k, k === 'styleId' ? 'Normal' : k === 'numLevel' ? 0 : null]))
}

const FONT_STEPS = [8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 36, 48, 72]
export const nextFontSize = (size: number, direction: 1 | -1): number => direction > 0 ? FONT_STEPS.find(s => s > size) ?? Math.min(1638, size + 10) : [...FONT_STEPS].reverse().find(s => s < size) ?? Math.max(1, size - 1)
/** Grow/shrink font to the next standard size (Ctrl+Shift+> / <). */
export function stepFontSize(direction: 1 | -1): Command {
  return (state, dispatch) => {
    const size = formattingAt(state).fontSize ?? 12
    return setFormat('font_size', { size: nextFontSize(size, direction) })(state, dispatch)
  }
}

/** Merge attrs into every selected paragraph. `null` values reset to style inheritance. */
export function setParagraphAttrs(patch: Partial<Record<ParagraphAttrName, unknown>>): Command {
  for (const key of Object.keys(patch)) if (!PARAGRAPH_ATTRS.includes(key as ParagraphAttrName) || key === 'id') throw new Error(`Not a paragraph attribute: ${key}`)
  return (state, dispatch) => {
    const paras = selectedParagraphs(state)
    if (!paras.length) return false
    if (dispatch) {
      const tr = state.tr
      for (const { node, pos } of paras) tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...patch })
      dispatch(tr.scrollIntoView())
    }
    return true
  }
}

export const setAlignment = (align: 'left' | 'center' | 'right' | 'justify'): Command => setParagraphAttrs({ align })
export const setLineSpacing = (lineSpacing: number, lineRule: 'auto' | 'exact' | 'atLeast' = 'auto'): Command => setParagraphAttrs({ lineSpacing, lineRule })

/** Increase/decrease left indent by `step` points (list paragraphs change level instead). */
export function indent(direction: 1 | -1, step = 36): Command {
  return (state, dispatch) => {
    const paras = selectedParagraphs(state)
    if (!paras.length) return false
    if (paras.every(p => p.node.attrs.numId)) return changeListLevel(direction)(state, dispatch)
    const current = formattingAt(state)
    if (dispatch) {
      const tr = state.tr
      for (const { node, pos } of paras) {
        const left = (node.attrs.indentLeft as number | null) ?? current.indentLeft
        tr.setNodeMarkup(pos, undefined, { ...node.attrs, indentLeft: Math.max(0, Math.round((left + direction * step) / step) * step) })
      }
      dispatch(tr.scrollIntoView())
    }
    return true
  }
}

/**
 * Apply a style by id. Paragraph styles set paragraph styleId (keeping direct formatting, like Word);
 * character styles apply the char_style mark to the selection.
 */
export function applyStyle(styleId: string): Command {
  return (state, dispatch) => {
    const style = findStyle(docAttrs(state.doc).styles, styleId)
    if (!style || style.type === 'table') return false
    if (style.type === 'character') return setFormat('char_style', { styleId })(state, dispatch)
    const paras = selectedParagraphs(state)
    if (!paras.length) return false
    if (dispatch) {
      const tr = state.tr
      for (const { node, pos } of paras) tr.setNodeMarkup(pos, undefined, { ...node.attrs, styleId, outlineLevel: null })
      dispatch(tr.scrollIntoView())
    }
    return true
  }
}

/** Add or replace a numbering definition in doc attrs (undoable). */
export function upsertNumbering(tr: Transaction, def: NumberingDef): Transaction {
  const list = docAttrs(tr.doc).numbering
  return tr.setDocAttribute('numbering', [...list.filter(d => d.id !== def.id), def])
}

/**
 * Toggle bullets/numbering on selected paragraphs (Word: Bullets / Numbering buttons).
 * `numId` defaults to the built-in 'bullet' | 'decimal' | 'multilevel' definition.
 * Paragraphs already in a list of the same kind are removed from it; others join it.
 */
export function toggleList(kind: 'bullet' | 'ordered' | 'multilevel', numId?: string): Command {
  return (state, dispatch) => {
    const paras = selectedParagraphs(state)
    if (!paras.length) return false
    const defs = docAttrs(state.doc).numbering
    const kindOf = (id: string | null) => defs.find(d => d.id === id)?.kind
    const target = numId ?? (kind === 'bullet' ? 'bullet' : kind === 'ordered' ? 'decimal' : 'multilevel')
    if (!defs.some(d => d.id === target)) return false
    const allSame = paras.every(p => kindOf(p.node.attrs.numId) === kind)
    if (dispatch) {
      const tr = state.tr
      // Continue the list of an adjacent preceding paragraph of the same kind (Word behaviour).
      const before = state.doc.resolve(paras[0].pos).nodeBefore
      const join = !numId && before?.type.name === 'paragraph' && kindOf(before.attrs.numId) === kind ? before.attrs.numId as string : target
      for (const { node, pos } of paras) {
        if (allSame) tr.setNodeMarkup(pos, undefined, { ...node.attrs, numId: null, numLevel: 0, styleId: node.attrs.styleId === 'ListParagraph' ? 'Normal' : node.attrs.styleId })
        else tr.setNodeMarkup(pos, undefined, { ...node.attrs, numId: join, numLevel: node.attrs.numId ? node.attrs.numLevel : 0, styleId: node.attrs.styleId === 'Normal' ? 'ListParagraph' : node.attrs.styleId })
      }
      dispatch(tr.scrollIntoView())
    }
    return true
  }
}

/** Change list level of selected list paragraphs (Tab / Shift+Tab in a list). */
export function changeListLevel(delta: number): Command {
  return (state, dispatch) => {
    const paras = selectedParagraphs(state).filter(p => p.node.attrs.numId)
    if (!paras.length) return false
    if (dispatch) {
      const tr = state.tr
      for (const { node, pos } of paras) tr.setNodeMarkup(pos, undefined, { ...node.attrs, numLevel: Math.max(0, Math.min(8, (node.attrs.numLevel ?? 0) + delta)) })
      dispatch(tr)
    }
    return true
  }
}

/** Restart numbering at the current paragraph: following paragraphs of the same list move to a copy of the definition. */
export function restartNumbering(startAt = 1): Command {
  return (state, dispatch) => {
    const para = selectedParagraphs(state)[0]
    const numId = para?.node.attrs.numId as string | null
    const def = docAttrs(state.doc).numbering.find(d => d.id === numId)
    if (!para || !def) return false
    if (dispatch) {
      const copy: NumberingDef = { ...def, id: newId('num'), levels: def.levels.map((l, i) => i === para.node.attrs.numLevel ? { ...l, start: startAt } : l) }
      const tr = upsertNumbering(state.tr, copy)
      state.doc.nodesBetween(para.pos, state.doc.content.size, (node, pos) => {
        if (node.type.name === 'paragraph') { if (node.attrs.numId === numId) tr.setNodeMarkup(pos, undefined, { ...node.attrs, numId: copy.id }); return false }
        return true
      })
      dispatch(tr)
    }
    return true
  }
}

/** Select the whole document text (helper for tools). */
export function selectAll(state: EditorState): Transaction { return state.tr.setSelection(new AllSelection(state.doc)) }
