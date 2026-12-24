/** Revision recording is an appended correction, grouped with the originating edit in history. */
import { Plugin, PluginKey, Selection, type Command, type EditorState, type Transaction } from 'prosemirror-state'
import { AddMarkStep, RemoveMarkStep, Mapping, ReplaceStep, canJoin } from 'prosemirror-transform'
import { isHistoryTransaction } from 'prosemirror-history'
import type { Mark, Node as PMNode } from 'prosemirror-model'
import { FORMAT_MARKS } from '../model/schema'
import { docAttrs, newId } from '../model/document'
import { listStoryChanges, resolveStories } from './storyChanges'

const ORIGIN = 'quill:origin'
export const TRACK_RESOLUTION = 'quill:revision-resolution'
export const TRACK_SKIP_STEPS = 'quill:revision-skip-steps'
export const TRACK_AUTHOR = 'quill:revision-author'
/** Record this transaction as tracked changes even when Track Changes is off (Claude's suggestions). */
export const TRACK_FORCE = 'quill:revision-force'
export const corrected = new PluginKey('quill:tracked')
let author = 'User'
export function setTrackChangesAuthor(name: string): void { author = name.trim() || 'User' }
export interface Change {
  id: string; kind: 'insertion' | 'deletion' | 'format' | 'paragraph_format' | 'paragraph_insert' | 'paragraph_delete' | 'row_insert' | 'row_delete'
  author: string; date: string; from: number; to: number; text: string; description: string
  /** Set when the change is inside a note, header or footer; from/to then point at its place in the body. */
  story?: 'footnote' | 'endnote' | 'header' | 'footer'
}
const formats = (marks: readonly Mark[]) => marks.filter(m => FORMAT_MARKS.includes(m.type.name)).map(m => m.toJSON())
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const paraProps = (attrs: Record<string, unknown>) => Object.fromEntries(Object.entries(attrs).filter(([k]) => !['id', 'markRevision', 'propRevision'].includes(k)))
const label = (name: string, attrs: Record<string, unknown> = {}) => ({ bold: 'Bold', italic: 'Italic', underline: 'Underline', font_family: `Font: ${attrs.name}`, font_size: `Size: ${attrs.size}`, text_color: `Colour: ${attrs.color}`, highlight: `Highlight: ${attrs.color}`, char_style: `Character style: ${attrs.styleId}`, run_off: `Off: ${(attrs.props as string[] ?? []).join(', ')}` }[name] ?? name.replace(/_/g, ' '))
/** Blocks other than paragraphs that record their own insertion/deletion in `revision`. */
const BLOCK_NAMES: Record<string, string> = { table_row: 'row', page_break: 'page break', horizontal_rule: 'horizontal line' }
export function listChanges(doc: PMNode): Change[] {
  const out: Change[] = []
  doc.descendants((node, pos) => {
    const block = node.type.name in BLOCK_NAMES ? node.attrs.revision : node.attrs.markRevision
    if (block) {
      const row = node.type.name === 'table_row', inserted = block.type === 'insert'
      out.push({ ...block, kind: row ? inserted ? 'row_insert' : 'row_delete' : inserted ? 'paragraph_insert' : 'paragraph_delete', from: pos, to: pos + node.nodeSize, text: '', description: `${inserted ? 'Inserted' : 'Deleted'} ${BLOCK_NAMES[node.type.name] ?? 'paragraph'}` })
    }
    if (node.attrs.propRevision) out.push({ ...node.attrs.propRevision, kind: 'paragraph_format', from: pos, to: pos + node.nodeSize, text: '', description: 'Formatted paragraph: ' + Object.keys(paraProps(node.attrs)).filter(k => !equal(node.attrs[k], node.attrs.propRevision.before[k])).join(', ') })
    if (!node.isInline) return true
    for (const mark of node.marks) {
      if (!['insertion', 'deletion', 'format_change'].includes(mark.type.name)) continue
      const kind = mark.type.name === 'format_change' ? 'format' : mark.type.name as 'insertion' | 'deletion'
      const before = mark.attrs.before as { type: string; attrs?: Record<string, unknown> }[] | undefined
      const now = formats(node.marks)
      const names = kind === 'format' ? [...new Set([...now, ...(before ?? [])].map(m => m.type))].filter(n => !equal(now.find(m => m.type === n), before?.find(m => m.type === n))) : []
      const description = kind === 'format' ? 'Formatted: ' + names.map(n => { const m = now.find(m => m.type === n); return m ? label(n, m.attrs) : `Removed ${label(n, before?.find(m => m.type === n)?.attrs)}` }).join(', ') : kind === 'insertion' ? 'Inserted text' : 'Deleted text'
      const prev = out.at(-1)
      if (prev && prev.id === mark.attrs.id && prev.kind === kind && prev.to === pos && prev.description === description) { prev.to += node.nodeSize; prev.text += node.text ?? '' }
      else out.push({ id: mark.attrs.id, kind, author: mark.attrs.author, date: mark.attrs.date, from: pos, to: pos + node.nodeSize, text: node.text ?? '', description })
    }
    return false
  })
  out.push(...listStoryChanges(doc))
  return out.sort((a, b) => a.from - b.from || a.to - b.to)
}
export const toggleTrackChanges: Command = (state, dispatch) => {
  if (dispatch) dispatch(state.tr.setDocAttribute('settings', { ...docAttrs(state.doc).settings, trackChanges: !docAttrs(state.doc).settings.trackChanges }))
  return true
}
/** Delete a whole block; a section left with nothing goes too, unless it is the only one. */
function deleteBlock(tr: Transaction, pos: number): void {
  const $p = tr.doc.resolve(pos), node = $p.nodeAfter!
  if ($p.parent.type.name === 'section' && $p.parent.childCount === 1 && tr.doc.childCount > 1) tr.delete($p.before(), $p.after())
  else tr.delete(pos, pos + node.nodeSize)
}
function resolveChanges(accept: boolean, predicate: (c: Change, state: EditorState) => boolean, clip: boolean | { from: number; to: number } = false): Command {
  return (state, dispatch) => {
    const all = listChanges(state.doc).filter(c => predicate(c, state)), stories = all.filter(c => c.story)
    const changes = all.filter(c => !c.story).map(c => clip && ['insertion', 'deletion', 'format'].includes(c.kind) ? { ...c, from: Math.max(c.from, typeof clip === 'object' ? clip.from : state.selection.from), to: Math.min(c.to, typeof clip === 'object' ? clip.to : state.selection.to) } : c)
    if (!all.length) return false
    if (dispatch) {
      const tr = state.tr.setMeta(TRACK_RESOLUTION, true)
      if (stories.length) resolveStories(tr, accept, new Set(stories.map(c => c.id)))
      // Resolve inline records first; map every subsequent range through earlier decisions.
      const blocks = changes.filter(c => !['insertion', 'deletion', 'format', 'paragraph_format'].includes(c.kind))
      for (const c of changes.filter(c => !blocks.includes(c)).sort((a, b) => b.from - a.from)) {
        const from = tr.mapping.map(c.from, 1), to = tr.mapping.map(c.to, -1)
        if (c.kind === 'paragraph_format') {
          const node = tr.doc.nodeAt(from)
          if (node?.attrs.propRevision?.id === c.id) tr.setNodeMarkup(from, undefined, { ...node.attrs, ...(!accept ? node.attrs.propRevision.before : {}), propRevision: null })
        } else if (c.kind === 'format') {
          const pieces: { from: number; to: number; mark: Mark }[] = []
          tr.doc.nodesBetween(from, to, (n, p) => { const m = n.marks.find(m => m.type.name === 'format_change' && m.attrs.id === c.id); if (n.isInline && m) pieces.push({ from: Math.max(from, p), to: Math.min(to, p + n.nodeSize), mark: m }) })
          for (const piece of pieces) {
            if (!accept) { for (const name of FORMAT_MARKS) tr.removeMark(piece.from, piece.to, state.schema.marks[name]); for (const m of piece.mark.attrs.before) tr.addMark(piece.from, piece.to, state.schema.markFromJSON(m)) }
            tr.removeMark(piece.from, piece.to, state.schema.marks.format_change)
          }
        } else if ((c.kind === 'deletion') === accept) { if (to > from) tr.delete(from, to) }
        else tr.removeMark(from, to, state.schema.marks[c.kind])
      }
      for (const c of blocks.sort((a, b) => b.from - a.from)) {
        const from = tr.mapping.map(c.from, 1), node = tr.doc.nodeAt(from)
        if (!node) continue
        const row = c.kind.startsWith('row'), key = node.type.name in BLOCK_NAMES ? 'revision' : 'markRevision', rev = node.attrs[key]
        if (rev?.id !== c.id) continue
        const remove = (rev.type === 'delete') === accept
        if (!remove) { tr.setNodeAttribute(from, key, null); continue }
        if (row) {
          const $p = tr.doc.resolve(from), table = $p.parent
          if (table.childCount === 1) deleteBlock(tr, $p.before())
          else tr.delete(from, from + node.nodeSize)
        } else if (node.isAtom) deleteBlock(tr, from)
        else {
          // The record belongs to the new paragraph on split, and the preceding paragraph on join.
          // Whole blocks lose all text in the inline pass; partial boundary edits retain text.
          const boundary = rev.type === 'insert' ? from : from + node.nodeSize
          tr.setNodeAttribute(from, key, null)
          if (node.content.size) {
            if (canJoin(tr.doc, boundary)) tr.join(boundary)
            else {
              // A tracked split can also create a continuous section. Rejoin the
              // adjacent sections first; never discard surviving text if no join is valid.
              const $p = tr.doc.resolve(from), sectionPos = $p.before(1)
              const sectionBoundary = rev.type === 'insert' ? sectionPos : $p.after(1)
              if (sectionBoundary > 0 && sectionBoundary < tr.doc.content.size && canJoin(tr.doc, sectionBoundary)) {
                const start = tr.mapping.maps.length
                tr.join(sectionBoundary)
                const paragraphBoundary = tr.mapping.slice(start).map(boundary, rev.type === 'insert' ? 1 : -1)
                if (canJoin(tr.doc, paragraphBoundary)) tr.join(paragraphBoundary)
              }
            }
          } else deleteBlock(tr, from)
        }
      }
      dispatch(tr)
    }
    return true
  }
}
export interface ChangeFilter { id?: string; author?: string; from?: number; to?: number }
export function filterChanges(changes: Change[], filter: ChangeFilter): Change[] {
  return changes.filter(c => (!filter.id || c.id === filter.id) && (!filter.author || c.author === filter.author) && (filter.from === undefined || c.to > filter.from) && (filter.to === undefined || c.from < filter.to))
}
export const resolveTrackedChanges = (accept: boolean, filter: ChangeFilter): Command => (state, dispatch) => resolveChanges(accept, c => filterChanges([c], filter).length > 0, filter.from !== undefined || filter.to !== undefined ? { from: filter.from ?? 0, to: filter.to ?? state.doc.content.size } : false)(state, dispatch)
export const acceptChange = (id: string): Command => resolveChanges(true, c => c.id === id)
export const rejectChange = (id: string): Command => resolveChanges(false, c => c.id === id)
export const acceptChangesByAuthor = (name: string): Command => resolveChanges(true, c => c.author === name)
export const rejectChangesByAuthor = (name: string): Command => resolveChanges(false, c => c.author === name)
export const acceptAllChanges = resolveChanges(true, () => true)
export const rejectAllChanges = resolveChanges(false, () => true)
export const acceptChangesInSelection = resolveChanges(true, (c, s) => c.from < s.selection.to && c.to > s.selection.from, true)
export const rejectChangesInSelection = resolveChanges(false, (c, s) => c.from < s.selection.to && c.to > s.selection.from, true)
export function changeNear(state: EditorState, dir: 1 | -1): { from: number; to: number } | null {
  const changes = listChanges(state.doc), { from, to, empty } = state.selection
  // The selection of a changed row or paragraph lies inside the change, so look for one that starts or ends beyond it.
  return dir === 1 ? changes.find(c => empty ? c.to > to : c.from > from) ?? changes[0] ?? null : [...changes].reverse().find(c => empty ? c.from < from : c.to <= from) ?? changes.at(-1) ?? null
}

/** Typing goes on in the revision it touches, so a word is one change and not one per letter (Word merges these too). */
const CONTINUES_FOR = 3_600_000
function continued(doc: PMNode, kind: 'insertion' | 'deletion', who: string, before: number, after = before): { id: string; author: string; date: string } | null {
  const of = (n: PMNode | null | undefined) => n?.marks.find(m => m.type.name === kind && m.attrs.author === who && Date.now() - Date.parse(m.attrs.date) < CONTINUES_FOR)
  const mark = of(doc.resolve(before).nodeBefore) ?? of(doc.resolve(after).nodeAfter)
  return mark ? { id: mark.attrs.id, author: mark.attrs.author, date: mark.attrs.date } : null
}

export function trackChangesPlugin(): Plugin {
  return new Plugin({
    key: corrected,
    appendTransaction(trs, oldState, state) {
      if (!trs.some(tr => tr.docChanged) || trs.some(tr => tr.getMeta(corrected) || tr.getMeta(TRACK_RESOLUTION) || isHistoryTransaction(tr))) return null
      const rebuild = oldState.tr, original = new Mapping(), mirrors = new Map<number, number>()
      const bridgeToRebuild = (): Mapping => {
        const bridge = original.invert()
        rebuild.mapping.maps.forEach((map, index) => bridge.appendMap(map, mirrors.has(index) ? original.maps.length - 1 - mirrors.get(index)! : undefined))
        return bridge
      }
      let changed = false
      for (const input of trs) {
        const origin = input.getMeta(ORIGIN)
        const who = input.getMeta(TRACK_AUTHOR) as string | undefined ?? (origin === 'claude' ? 'Claude' : author)
        const attrs = { id: newId('rev'), author: who, date: new Date().toISOString() }, typed = who === author && origin !== 'claude'
        for (const [stepIndex, step] of input.steps.entries()) {
          const bridge = bridgeToRebuild()
          const tracking = (docAttrs(rebuild.doc).settings.trackChanges || input.getMeta(TRACK_FORCE)) && origin !== 'import' && origin !== 'system' && !((input.getMeta(TRACK_SKIP_STEPS) ?? []) as number[]).includes(stepIndex)
          if (tracking && step instanceof ReplaceStep && (step as ReplaceStep & { structure?: boolean }).structure && step.from === step.to && step.slice.size) {
            // Enter inserts only boundary tokens, never existing inline content. Do not let
            // replaceRange expand a start-of-paragraph split into a whole-block insertion.
            const mapped = step.map(bridge)
            if (mapped) {
              mirrors.set(rebuild.mapping.maps.length, original.maps.length)
              rebuild.step(mapped)
              rebuild.doc.nodesBetween(mapped.from, mapped.from + mapped.slice.size, (node, pos) => {
                if (node.type.name === 'paragraph' && pos >= mapped.from) rebuild.setNodeAttribute(pos, 'markRevision', { ...attrs, type: 'insert' })
                return !node.isInline
              })
              changed = true
            }
          } else if (tracking && step instanceof ReplaceStep) {
            const from = bridge.map(step.from, 1), to = bridge.map(step.to, -1)
            const own: { from: number; to: number }[] = [], removed = typed && to > from && continued(rebuild.doc, 'deletion', who, from, to) || attrs
            if (to > from) rebuild.doc.nodesBetween(from, to, (node, pos) => {
              const row = node.type.name in BLOCK_NAMES
              const whole = from <= pos && to >= pos + node.nodeSize
              const boundary = node.type.name === 'paragraph' && pos + node.nodeSize - 1 >= from && pos + node.nodeSize <= to
              if ((row && whole) || boundary) {
                const key = row ? 'revision' : 'markRevision', old = node.attrs[key]
                if (whole && old?.type === 'insert' && old.author === who) { own.push({ from: pos, to: pos + node.nodeSize }); return false }
                if (old?.type !== 'delete') rebuild.setNodeAttribute(pos, key, { ...attrs, type: 'delete' })
                if (row) return false
              }
              if (!node.isInline) return true
              const a = Math.max(pos, from), b = Math.min(pos + node.nodeSize, to)
              const insertion = node.marks.find(m => m.type.name === 'insertion')
              if (insertion?.attrs.author === who) own.push({ from: a, to: b })
              else if (!node.marks.some(m => m.type.name === 'deletion')) rebuild.addMark(a, b, state.schema.marks.deletion.create(removed))
              return false
            })
            const beforeDelete = rebuild.mapping.maps.length
            for (const r of own.reverse()) rebuild.delete(r.from, r.to)
            const at = rebuild.mapping.slice(beforeDelete).map(from, -1)
            if (step.slice.size) {
              const start = rebuild.mapping.maps.length, plain = typed && !step.slice.openStart && !step.slice.openEnd && !!step.slice.content.firstChild?.isInline
              const added = plain && continued(rebuild.doc, 'insertion', who, at) || (plain && to > from ? removed : attrs)
              rebuild.replaceRange(at, at, step.slice)
              if (step.from === step.to && rebuild.mapping.maps.length === start + 1) mirrors.set(start, original.maps.length)
              const intervals: { from: number; to: number }[] = []
              for (let i = start; i < rebuild.mapping.maps.length; i++) rebuild.mapping.maps[i].forEach((_a, _b, a, b) => {
                if (b > a) intervals.push({ from: rebuild.mapping.slice(i + 1).map(a, -1), to: rebuild.mapping.slice(i + 1).map(b, 1) })
              })
              for (const r of intervals) rebuild.doc.nodesBetween(r.from, r.to, (node, pos) => {
                if (node.type.name in BLOCK_NAMES && pos >= r.from) { rebuild.setNodeAttribute(pos, 'revision', { ...attrs, type: 'insert' }); return false }
                if (node.type.name === 'paragraph' && pos >= r.from) rebuild.setNodeAttribute(pos, 'markRevision', { ...attrs, type: 'insert' })
                if (node.isInline) { rebuild.removeMark(Math.max(pos, r.from), Math.min(pos + node.nodeSize, r.to), state.schema.marks.deletion); rebuild.addMark(Math.max(pos, r.from), Math.min(pos + node.nodeSize, r.to), state.schema.marks.insertion.create(added)); return false }
                return true
              })
            }
            changed = true
          } else {
            const mapped = step.map(bridge)
            if (mapped) {
              const before = rebuild.doc
              mirrors.set(rebuild.mapping.maps.length, original.maps.length)
              rebuild.step(mapped)
              if (tracking && (mapped instanceof AddMarkStep || mapped instanceof RemoveMarkStep) && FORMAT_MARKS.includes(mapped.mark.type.name)) {
                before.nodesBetween(mapped.from, mapped.to, (node, pos) => {
                  if (!node.isInline) return true
                  const a = Math.max(pos, mapped.from), b = Math.min(pos + node.nodeSize, mapped.to)
                  const after = rebuild.doc.nodeAt(a)
                  if (after && !equal(formats(node.marks), formats(after.marks)) && !node.marks.some(m => m.type.name === 'format_change')) {
                    rebuild.addMark(a, b, state.schema.marks.format_change.create({ ...attrs, before: formats(node.marks) })); changed = true
                  }
                  return false
                })
              } else if (tracking) {
                before.descendants((node, pos) => {
                  if (node.type.name !== 'paragraph') return !node.isInline
                  const at = mapped.getMap().map(pos, -1), after = rebuild.doc.nodeAt(at)
                  if (after?.type === node.type && after.attrs.id === node.attrs.id) {
                    const propertyChange = !equal(paraProps(node.attrs), paraProps(after.attrs))
                    // Later steps in the original atomic transaction do not yet know about
                    // appended records. Keep the earliest snapshot rather than overwriting it.
                    const revision = node.attrs.propRevision ?? after.attrs.propRevision ?? (propertyChange ? { ...attrs, before: paraProps(node.attrs) } : null)
                    if (revision && !equal(after.attrs.propRevision, revision)) { rebuild.setNodeAttribute(at, 'propRevision', revision); changed = true }
                    if (node.attrs.markRevision && !after.attrs.markRevision) { rebuild.setNodeAttribute(at, 'markRevision', node.attrs.markRevision); changed = true }
                  }
                  return false
                })
              }
            }
          }
          original.appendMap(step.getMap())
        }
      }
      if (!changed || rebuild.doc.eq(state.doc)) return null
      const correction = state.tr
      for (let t = trs.length - 1; t >= 0; t--) for (let i = trs[t].steps.length - 1; i >= 0; i--) correction.step(trs[t].steps[i].invert(trs[t].docs[i]))
      for (const step of rebuild.steps) correction.step(step)
      const bridge = bridgeToRebuild()
      try { correction.setSelection(state.selection.map(correction.doc, bridge)) } catch { correction.setSelection(Selection.near(correction.doc.resolve(Math.min(correction.doc.content.size, state.selection.from)))) }
      return correction.setTime(trs[0].time).setMeta(corrected, true).setMeta(ORIGIN, trs[0].getMeta(ORIGIN) ?? 'user')
    }
  })
}
