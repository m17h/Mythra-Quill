/** Proofing language and "do not check spelling or grammar" (Word w:lang and w:noProof). */
import type { Command, EditorState } from 'prosemirror-state'
import type { Node as PMNode } from 'prosemirror-model'
import { schema } from '../model/schema'
import { docAttrs } from '../model/document'

export interface ProofingAttrs { lang: string | null; noProof: boolean }
const markOf = (node: PMNode | null | undefined): ProofingAttrs => {
  const m = node?.marks.find(m => m.type.name === 'proofing')
  return { lang: (m?.attrs.lang as string | null | undefined) ?? null, noProof: Boolean(m?.attrs.noProof) }
}
/** The word around the caret, so Set Language works without a selection. */
function wordRange(state: EditorState): { from: number; to: number } | null {
  const { $from } = state.selection
  if (!$from.parent.inlineContent) return null
  const text = $from.parent.textBetween(0, $from.parent.content.size, undefined, '\ufffc'), at = $from.parentOffset
  if (text.length !== $from.parent.content.size) return null
  const a = /[\p{L}\p{M}\p{N}'’-]*$/u.exec(text.slice(0, at))![0].length, b = /^[\p{L}\p{M}\p{N}'’-]*/u.exec(text.slice(at))![0].length
  return a + b ? { from: $from.pos - a, to: $from.pos + b } : null
}

/** Effective language and noProof of the selection; `null` = mixed. */
export function proofingAt(state: EditorState): { lang: string | null; noProof: boolean | null } {
  const language = docAttrs(state.doc).settings.language, langs = new Set<string>(), offs = new Set<boolean>()
  const { from, to, empty, $from } = state.selection
  if (empty) {
    const m = (state.storedMarks ?? $from.marks()).find(m => m.type.name === 'proofing')
    return { lang: (m?.attrs.lang as string | null | undefined) ?? language, noProof: Boolean(m?.attrs.noProof) }
  }
  state.doc.nodesBetween(from, to, node => {
    if (!node.isInline) return true
    const a = markOf(node); langs.add(a.lang ?? language); offs.add(a.noProof)
    return false
  })
  return { lang: langs.size > 1 ? null : [...langs][0] ?? language, noProof: offs.size > 1 ? null : [...offs][0] ?? false }
}

/** Set the proofing language and/or noProof of the selection, or of the word at the caret and what is typed next. */
export function setProofing(patch: Partial<ProofingAttrs>, range?: { from: number; to: number }): Command {
  return (state, dispatch) => {
    if (!range && !state.selection.$from.parent.inlineContent && state.selection.empty) return false
    const language = docAttrs(state.doc).settings.language
    const type = schema.marks.proofing, tr = state.tr
    const make = (old: ProofingAttrs) => {
      const next = { ...old, ...patch }
      if (next.lang === language) next.lang = null
      return next.lang || next.noProof ? type.create(next) : null
    }
    const target = range ?? (state.selection.empty ? wordRange(state) : { from: state.selection.from, to: state.selection.to })
    if (target) state.doc.nodesBetween(target.from, target.to, (node, pos) => {
      if (!node.isInline) return true
      const from = Math.max(pos, target.from), to = Math.min(pos + node.nodeSize, target.to), mark = make(markOf(node))
      tr.removeMark(from, to, type)
      if (mark) tr.addMark(from, to, mark)
      return false
    })
    if (!range && state.selection.empty) {
      const marks = state.storedMarks ?? state.selection.$from.marks(), old = type.isInSet(marks)
      const mark = make({ lang: old?.attrs.lang ?? null, noProof: Boolean(old?.attrs.noProof) })
      tr.setStoredMarks(mark ? mark.addToSet(marks) : type.removeFromSet(marks))
    }
    if (dispatch) dispatch(tr)
    return true
  }
}

/** Change the document's language. Text marked with that language goes back to following the document. */
export function setDocumentLanguage(lang: string): Command {
  return (state, dispatch) => {
    if (dispatch) {
      const tr = state.tr.setDocAttribute('settings', { ...docAttrs(state.doc).settings, language: lang })
      state.doc.descendants((node, pos) => {
        const a = markOf(node)
        if (a.lang !== lang) return true
        tr.removeMark(pos, pos + node.nodeSize, schema.marks.proofing)
        if (a.noProof) tr.addMark(pos, pos + node.nodeSize, schema.marks.proofing.create({ lang: null, noProof: true }))
        return true
      })
      dispatch(tr)
    }
    return true
  }
}
