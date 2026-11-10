/** Revision recording is an appended correction, so the original edit and correction undo together. */
import { Plugin, PluginKey, Selection, type Command, type EditorState, type Transaction } from 'prosemirror-state'
import { Mapping, ReplaceStep } from 'prosemirror-transform'
import { isHistoryTransaction } from 'prosemirror-history'
import type { Node as PMNode } from 'prosemirror-model'
import { docAttrs, newId } from '../model/document'

const ORIGIN = 'quill:origin'
export const TRACK_RESOLUTION = 'quill:revision-resolution'
export const TRACK_AUTHOR = 'quill:revision-author'
const corrected = new PluginKey('quill:tracked')
let author = 'User'
export function setTrackChangesAuthor(name: string): void { author = name.trim() || 'User' }
export interface Change { id: string; kind: 'insertion' | 'deletion'; author: string; date: string; from: number; to: number; text: string }
export function listChanges(doc: PMNode): Change[] {
  const out: Change[] = []
  doc.descendants((node, pos) => {
    if (!node.isInline) return true
    for (const mark of node.marks) {
      if (mark.type.name !== 'insertion' && mark.type.name !== 'deletion') continue
      const prev = out.at(-1)
      if (prev && prev.id === mark.attrs.id && prev.kind === mark.type.name && prev.to === pos) { prev.to += node.nodeSize; prev.text += node.text ?? '' }
      else out.push({ id: mark.attrs.id, kind: mark.type.name, author: mark.attrs.author, date: mark.attrs.date, from: pos, to: pos + node.nodeSize, text: node.text ?? '' })
    }
    return false
  })
  return out
}
export const toggleTrackChanges: Command = (state, dispatch) => {
  if (dispatch) dispatch(state.tr.setDocAttribute('settings', { ...docAttrs(state.doc).settings, trackChanges: !docAttrs(state.doc).settings.trackChanges }))
  return true
}
function resolveChanges(accept: boolean, predicate: (c: Change, state: EditorState) => boolean, clip = false): Command {
  return (state, dispatch) => {
    const changes = listChanges(state.doc).filter(c => predicate(c, state)).map(c => clip ? { ...c, from: Math.max(c.from, state.selection.from), to: Math.min(c.to, state.selection.to) } : c)
    if (!changes.length) return false
    if (dispatch) {
      const tr = state.tr.setMeta(TRACK_RESOLUTION, true)
      for (const c of changes.sort((a, b) => b.from - a.from)) {
        if ((c.kind === 'deletion') === accept) tr.delete(c.from, c.to)
        else tr.removeMark(c.from, c.to, state.schema.marks[c.kind])
      }
      dispatch(tr)
    }
    return true
  }
}
export const acceptChange = (id: string): Command => resolveChanges(true, c => c.id === id)
export const rejectChange = (id: string): Command => resolveChanges(false, c => c.id === id)
export const acceptAllChanges = resolveChanges(true, () => true)
export const rejectAllChanges = resolveChanges(false, () => true)
export const acceptChangesInSelection = resolveChanges(true, (c, s) => c.from < s.selection.to && c.to > s.selection.from, true)
export const rejectChangesInSelection = resolveChanges(false, (c, s) => c.from < s.selection.to && c.to > s.selection.from, true)
export function changeNear(state: EditorState, dir: 1 | -1): { from: number; to: number } | null {
  const changes = listChanges(state.doc)
  return dir === 1 ? changes.find(c => c.to > state.selection.to) ?? changes[0] ?? null : [...changes].reverse().find(c => c.from < state.selection.from) ?? changes.at(-1) ?? null
}

export function trackChangesPlugin(): Plugin {
  return new Plugin({
    key: corrected,
    appendTransaction(trs, oldState, state) {
      if (!trs.some(tr => tr.docChanged) || trs.some(tr => tr.getMeta(corrected) || tr.getMeta(TRACK_RESOLUTION) || isHistoryTransaction(tr))) return null
      const rebuild = oldState.tr
      const original = new Mapping()
      let changed = false
      for (const input of trs) {
        const origin = input.getMeta(ORIGIN)
        const who = input.getMeta(TRACK_AUTHOR) as string | undefined ?? (origin === 'claude' ? 'Claude' : author)
        const attrs = { id: newId('rev'), author: who, date: new Date().toISOString() }
        for (const step of input.steps) {
          const bridge = original.invert()
          bridge.appendMapping(rebuild.mapping)
          if (docAttrs(rebuild.doc).settings.trackChanges && step instanceof ReplaceStep && !(step as ReplaceStep & { structure?: boolean }).structure && origin !== 'import' && origin !== 'system') {
            const from = bridge.map(step.from, 1), to = bridge.map(step.to, -1)
            const own: { from: number; to: number }[] = []
            // Keep paragraph boundaries and table structure intact; only inline content is a revision.
            // This also avoids destroying unselected content on cross-paragraph Backspace/Delete.
            if (to > from) rebuild.doc.nodesBetween(from, to, (node, pos) => {
              if (!node.isInline) return true
              const a = Math.max(pos, from), b = Math.min(pos + node.nodeSize, to)
              const insertion = node.marks.find(m => m.type.name === 'insertion')
              if (insertion?.attrs.author === who) own.push({ from: a, to: b })
              else if (!node.marks.some(m => m.type.name === 'deletion')) rebuild.addMark(a, b, state.schema.marks.deletion.create(attrs))
              return false
            })
            const beforeDelete = rebuild.mapping.maps.length
            for (const r of own.reverse()) rebuild.delete(r.from, r.to)
            const at = rebuild.mapping.slice(beforeDelete).map(from, -1)
            if (step.slice.size) {
              const start = rebuild.mapping.maps.length
              rebuild.replaceRange(at, at, step.slice)
              const intervals: { from: number; to: number }[] = []
              for (let i = start; i < rebuild.mapping.maps.length; i++) rebuild.mapping.maps[i].forEach((_a, _b, a, b) => {
                if (b > a) intervals.push({ from: rebuild.mapping.slice(i + 1).map(a, -1), to: rebuild.mapping.slice(i + 1).map(b, 1) })
              })
              for (const r of intervals) rebuild.doc.nodesBetween(r.from, r.to, (node, pos) => {
                if (node.isInline) { rebuild.removeMark(Math.max(pos, r.from), Math.min(pos + node.nodeSize, r.to), state.schema.marks.deletion); rebuild.addMark(Math.max(pos, r.from), Math.min(pos + node.nodeSize, r.to), state.schema.marks.insertion.create(attrs)); return false }
                return true
              })
            }
            changed = true
          } else {
            const mapped = step.map(bridge)
            if (mapped) rebuild.step(mapped)
          }
          original.appendMap(step.getMap())
        }
      }
      if (!changed || rebuild.doc.eq(state.doc)) return null
      const correction = state.tr
      // Return to oldState, then replay the tracked version. Append history groups this with input.
      for (let t = trs.length - 1; t >= 0; t--) for (let i = trs[t].steps.length - 1; i >= 0; i--) correction.step(trs[t].steps[i].invert(trs[t].docs[i]))
      for (const step of rebuild.steps) correction.step(step)
      const bridge = original.invert(); bridge.appendMapping(rebuild.mapping)
      try { correction.setSelection(state.selection.map(correction.doc, bridge)) } catch { correction.setSelection(Selection.near(correction.doc.resolve(Math.min(correction.doc.content.size, state.selection.from)))) }
      return correction.setTime(trs[0].time).setMeta(corrected, true).setMeta(ORIGIN, trs[0].getMeta(ORIGIN) ?? 'user')
    }
  })
}



