/** Read-only selection/document queries used by the ribbon, dialogs, commands and Claude tools. */
import { NodeSelection, type EditorState } from 'prosemirror-state'
import type { Mark, MarkType, Node as PMNode } from 'prosemirror-model'
import { docAttrs } from '../model/document'
import { resolveCharacterStyle, resolveParagraphStyle, type Align, type RunProps } from '../model/styles'

export interface NodeAt { node: PMNode; pos: number }

/** Paragraphs touched by the selection (document order, including inside table cells). */
export function selectedParagraphs(state: EditorState, from = state.selection.from, to = state.selection.to): NodeAt[] {
  const out: NodeAt[] = []
  state.doc.nodesBetween(from, Math.max(from, to), (node, pos) => {
    if (node.type.name === 'paragraph') { out.push({ node, pos }); return false }
    return true
  })
  if (!out.length) { const p = paragraphAt(state, from); if (p) out.push(p) }
  return out
}

/** Closest paragraph ancestor of a position. */
export function paragraphAt(state: EditorState, pos = state.selection.from): NodeAt | null {
  const $pos = state.doc.resolve(pos)
  for (let d = $pos.depth; d > 0; d--) if ($pos.node(d).type.name === 'paragraph') return { node: $pos.node(d), pos: $pos.before(d) }
  return null
}

/** Closest ancestor of a given type name. */
export function ancestorOfType(state: EditorState, name: string, pos = state.selection.from): NodeAt | null {
  if (state.selection instanceof NodeSelection && pos === state.selection.from && state.selection.node.type.name === name) return { node: state.selection.node, pos }
  const $pos = state.doc.resolve(pos)
  for (let d = $pos.depth; d > 0; d--) if ($pos.node(d).type.name === name) return { node: $pos.node(d), pos: $pos.before(d) }
  return null
}

/** Section containing a position. */
export function sectionAt(state: EditorState, pos = state.selection.from): NodeAt | null { return ancestorOfType(state, 'section', pos) }

/** Marks in effect for typing / at the selection start. */
export function marksAtSelection(state: EditorState): readonly Mark[] {
  const { $from, empty } = state.selection
  if (empty) return state.storedMarks ?? $from.marks()
  // First text node in range decides (Word shows the first character's formatting).
  let marks: readonly Mark[] | null = null
  state.doc.nodesBetween(state.selection.from, state.selection.to, node => { if (!marks && node.isText) marks = node.marks; return !marks })
  return marks ?? $from.marks()
}

/** True when the mark covers the whole (non-empty) selection, or is active for typing. */
export function isMarkActive(state: EditorState, type: MarkType | string): boolean {
  const markType = typeof type === 'string' ? state.schema.marks[type] : type
  if (!markType) return false
  const { from, to, empty } = state.selection
  if (empty) return Boolean(markType.isInSet(state.storedMarks ?? state.selection.$from.marks()))
  let all = true, any = false
  state.doc.nodesBetween(from, to, node => {
    if (!node.isText) return true
    any = true
    if (!markType.isInSet(node.marks)) all = false
    return true
  })
  return any && all
}

export function markAttrs(state: EditorState, name: string): Record<string, unknown> | null {
  const mark = marksAtSelection(state).find(m => m.type.name === name)
  return mark ? mark.attrs : null
}

export interface Formatting extends RunProps {
  styleId: string
  charStyleId: string | null
  align: Align
  numId: string | null
  numLevel: number
  lineSpacing: number
  lineRule: string
  spaceBefore: number
  spaceAfter: number
  indentLeft: number
  indentRight: number
  indentFirstLine: number
  link: string | null
}

/** Effective formatting at the selection: style chain + direct paragraph attrs + marks. Powers the ribbon. */
export function formattingAt(state: EditorState): Formatting {
  const { styles } = docAttrs(state.doc)
  const para = paragraphAt(state)
  const attrs = (para?.node.attrs ?? {}) as Record<string, unknown>
  const styleId = (attrs.styleId as string) ?? 'Normal'
  const resolved = resolveParagraphStyle(styles, styleId)
  const marks = marksAtSelection(state)
  const charStyle = marks.find(m => m.type.name === 'char_style')?.attrs.styleId as string | undefined
  const run: RunProps = { ...resolved.run, ...(charStyle ? resolveCharacterStyle(styles, charStyle) : {}) }
  for (const m of marks) {
    switch (m.type.name) {
      case 'bold': run.bold = true; break
      case 'italic': run.italic = true; break
      case 'underline': run.underline = m.attrs.style; break
      case 'strike': if (m.attrs.double) run.doubleStrike = true; else run.strike = true; break
      case 'vert_align': run.vertAlign = m.attrs.value; break
      case 'font_family': run.fontFamily = m.attrs.name; break
      case 'font_size': run.fontSize = m.attrs.size; break
      case 'text_color': run.color = m.attrs.color; break
      case 'highlight': run.highlight = m.attrs.color; break
      case 'caps': run.caps = true; break
      case 'small_caps': run.smallCaps = true; break
      case 'hidden': run.hidden = true; break
      case 'char_spacing': run.charSpacing = m.attrs.value; break
    }
  }
  // Off overrides win over style inheritance and positive marks.
  for (const prop of (marks.find(m => m.type.name === 'run_off')?.attrs.props ?? []) as string[]) {
    switch (prop) {
      case 'bold': run.bold = false; break
      case 'italic': run.italic = false; break
      case 'underline': run.underline = 'none'; break
      case 'strike': run.strike = false; run.doubleStrike = false; break
      case 'caps': run.caps = false; break
      case 'small_caps': run.smallCaps = false; break
      case 'hidden': run.hidden = false; break
      case 'vert_align': delete run.vertAlign; break
    }
  }
  const num = <T>(k: string, fallback: T): T => (attrs[k] ?? fallback) as T
  return {
    ...run, styleId, charStyleId: charStyle ?? null,
    align: num('align', resolved.para.align ?? 'left'),
    numId: num('numId', resolved.para.numId ?? null), numLevel: num('numLevel', resolved.para.numLevel ?? 0),
    lineSpacing: num('lineSpacing', resolved.para.lineSpacing ?? 1), lineRule: num('lineRule', resolved.para.lineRule ?? 'auto'),
    spaceBefore: num('spaceBefore', resolved.para.spaceBefore ?? 0), spaceAfter: num('spaceAfter', resolved.para.spaceAfter ?? 0),
    indentLeft: num('indentLeft', resolved.para.indentLeft ?? 0), indentRight: num('indentRight', resolved.para.indentRight ?? 0),
    indentFirstLine: num('indentFirstLine', resolved.para.indentFirstLine ?? 0),
    link: (marks.find(m => m.type.name === 'link')?.attrs.href as string) ?? null
  }
}

/** Text of the selection (or '' when empty). */
export function selectedText(state: EditorState): string {
  const { from, to } = state.selection
  return state.doc.textBetween(from, to, '\n', leaf => leaf.type.name === 'tab' ? '\t' : leaf.type.name === 'hard_break' ? '\n' : '')
}
