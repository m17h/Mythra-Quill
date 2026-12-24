/**
 * AutoCorrect and AutoFormat As You Type in the editor (rules: core/proofing/autocorrect.ts, options:
 * settings). What was typed goes in first and the correction follows as its own undo step, so Undo right
 * after a correction brings back exactly what was typed.
 */
import { baseKeymap, chainCommands } from 'prosemirror-commands'
import { closeHistory } from 'prosemirror-history'
import { Plugin, type EditorState, type Transaction } from 'prosemirror-state'
import type { EditorView } from 'prosemirror-view'
import { splitParagraph } from '@core/commands'
import { docAttrs } from '@core/model/document'
import { applyAutoCorrect, applyListTrigger, borderLine, listTrigger, planAutoCorrect, type AutoCorrectContext, type AutoCorrectOp } from '@core/proofing/autocorrect'
import { isEnglish } from '@core/proofing/languages'
import { proofText, segmentsIn, textOffset } from '@core/proofing/text'
import { useSettings } from '@renderer/state/settings'
import { customWords } from '@renderer/spelling/client'

interface Caret { pos: number; text: string; end: number; noProof: boolean; context: AutoCorrectContext }
/** The paragraph text before the caret, or null when there is nothing to correct in. */
function caretIn(state: EditorState, capsLock: boolean): Caret | null {
  const { $from, empty } = state.selection
  if (!empty || $from.parent.type.name !== 'paragraph') return null
  const p = proofText($from.parent), end = textOffset(p, $from.parentOffset)
  const run = segmentsIn(p, Math.max(0, end - 1), Math.max(1, end))[0]
  let inTableCell = false
  for (let d = $from.depth; d > 0; d--) if (/^table_(cell|header)$/.test($from.node(d).type.name)) inTableCell = $from.index(d) === 0
  return {
    pos: $from.before(), text: p.text, end, noProof: run?.noProof ?? false,
    context: { english: isEnglish(run?.lang ?? docAttrs(state.doc).settings.language), inTableCell, capsLock, knownWord: word => customWords().includes(word) }
  }
}
const correction = (tr: Transaction): Transaction => closeHistory(tr).setTime(1)

/** Correct the text before the caret after `trigger` went in (or, for Enter and Tab, before it does). */
export function autoCorrectPlugin(): Plugin {
  let capsLock = false
  const plan = (caret: Caret | null, end: number, trigger: string): AutoCorrectOp[] =>
    !caret || caret.noProof ? [] : planAutoCorrect(caret.text, end, trigger, useSettings.getState().autoCorrect, caret.context)

  const correct = (view: EditorView, pos: number, ops: AutoCorrectOp[]): void => {
    const tr = view.state.tr
    if (applyAutoCorrect(tr, pos, ops)) view.dispatch(correction(tr))
  }
  /** The list marker before the caret, when it is all the paragraph has there. */
  const marker = (state: EditorState): { pos: number; length: number; trigger: NonNullable<ReturnType<typeof listTrigger>> } | null => {
    const { $from, empty } = state.selection, s = useSettings.getState().autoCorrect
    if (!empty || $from.parent.type.name !== 'paragraph' || $from.parent.attrs.numId || !$from.parentOffset || $from.parentOffset > 9) return null
    const text = $from.parent.textBetween(0, $from.parentOffset, undefined, '\ufffc'), trigger = listTrigger(text)
    if (!trigger || !(trigger.kind === 'bullet' ? s.bulletLists : s.numberLists)) return null
    return { pos: $from.before(), length: $from.parentOffset, trigger }
  }
  return new Plugin({
    props: {
      handleDOMEvents: { keydown(_view, event) { capsLock = event.getModifierState?.('CapsLock') ?? false; return false } },
      handleTextInput(view, from, to, text, deflt) {
        if (view.composing || [...text].length !== 1) return false
        const before = caretIn(view.state, capsLock)
        if (text === ' ' && from === to) {
          const list = marker(view.state)
          if (list && !before?.noProof) {
            const attempt = view.state.tr.insertText(' ', from, to)
            if (applyListTrigger(attempt, list.pos, list.length + 1, list.trigger)) {
              view.dispatch(deflt())
              const tr = view.state.tr
              if (applyListTrigger(tr, list.pos, list.length + 1, list.trigger)) view.dispatch(correction(tr))
              return true
            }
          }
        }
        // A quick look at what the text will be; the real plan is made from the text after typing.
        if (before && !plan({ ...before, text: before.text.slice(0, before.end) + text }, before.end, text).length) return false
        view.dispatch(deflt())
        const after = caretIn(view.state, capsLock)
        if (after && after.text.slice(0, after.end).endsWith(text)) correct(view, after.pos, plan(after, after.end - text.length, text))
        return true
      },
      handleKeyDown(view, event) {
        if (view.composing || event.isComposing || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return false
        if (event.key === 'Tab') {
          const list = marker(view.state)
          if (list) {
            const tr = view.state.tr
            if (applyListTrigger(tr, list.pos, list.length, list.trigger)) { view.dispatch(correction(tr)); return true }
          }
          const caret = caretIn(view.state, capsLock)
          if (caret) correct(view, caret.pos, plan(caret, caret.end, '\t'))
          return false
        }
        if (event.key !== 'Enter') return false
        const caret = caretIn(view.state, capsLock)
        if (!caret || caret.noProof) return false
        const whole = view.state.selection.$from.parent, line = useSettings.getState().autoCorrect.borders && !whole.attrs.numId && whole.textContent === caret.text && caret.end === caret.text.length ? borderLine(caret.text) : null
        const ops = line ? [] : plan(caret, caret.end, '\n')
        if (!line && !ops.length) return false
        if (!chainCommands(splitParagraph, baseKeymap.Enter)(view.state, view.dispatch, view)) return false
        if (!line) { correct(view, caret.pos, ops); return true }
        const para = view.state.doc.nodeAt(caret.pos)
        if (para?.type.name === 'paragraph') {
          const tr = view.state.tr.delete(caret.pos + 1, caret.pos + 1 + para.content.size)
          view.dispatch(correction(tr.setNodeMarkup(caret.pos, undefined, { ...para.attrs, borders: { ...(para.attrs.borders as object | null), bottom: line } })))
        }
        return true
      }
    }
  })
}
