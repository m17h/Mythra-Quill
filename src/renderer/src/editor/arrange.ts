/** Selecting several floating objects (Shift+click) and moving, aligning and distributing them. */
import { NodeSelection, Plugin, PluginKey, type EditorState, type Transaction } from 'prosemirror-state'
import { Decoration, DecorationSet } from 'prosemirror-view'
import type { Node as PMNode } from 'prosemirror-model'
import type { ObjectPosition, SectionAttrs } from '@core/model/schema'
import { placeObjects } from '@core/commands/appearance'
import { paginationKey } from './pagination'

const PX = 96 / 72, r1 = (n: number) => Math.round(n * 10) / 10
/** Extra objects selected next to the main node selection. */
export const groupKey = new PluginKey<{ extra: number[]; decos: DecorationSet }>('quill:object-group')
export const isFloating = (n: PMNode | null | undefined): boolean => !!n && ['image', 'shape'].includes(n.type.name) && !!n.attrs.position && !['inline', 'topBottom'].includes(n.attrs.wrap)
export function objectGroupPlugin(): Plugin {
  const make = (doc: PMNode, extra: number[]) => ({ extra, decos: extra.length ? DecorationSet.create(doc, extra.map(p => Decoration.node(p, p + 1, { class: 'q-object-extra' }))) : DecorationSet.empty })
  const none: { extra: number[]; decos: DecorationSet } = { extra: [], decos: DecorationSet.empty }
  return new Plugin({
    key: groupKey,
    state: {
      init: () => none,
      apply(tr, old, before, after) {
        const set = tr.getMeta(groupKey) as number[] | undefined; if (set) return make(tr.doc, set)
        if (!old.extra.length) return old
        const a = before.selection, b = after.selection
        if (!(b instanceof NodeSelection) || !(a instanceof NodeSelection) || (tr.selectionSet && tr.mapping.map(a.from) !== b.from)) return none
        return tr.docChanged ? make(tr.doc, old.extra.map(p => tr.mapping.map(p)).filter(p => isFloating(tr.doc.nodeAt(p)))) : old
      }
    },
    props: { decorations: s => groupKey.getState(s)?.decos }
  })
}
/** Shift+click: add or remove an object. Null when there is no floating object selected yet. */
export function toggleInGroup(state: EditorState, pos: number): Transaction | null {
  const s = state.selection; if (!(s instanceof NodeSelection) || !isFloating(s.node) || s.from === pos || !isFloating(state.doc.nodeAt(pos))) return null
  const extra = groupKey.getState(state)?.extra ?? []
  return state.tr.setMeta(groupKey, extra.includes(pos) ? extra.filter(p => p !== pos) : [...extra, pos]).setMeta('addToHistory', false)
}
/** Main selection first, then the others. */
export function selectedFloating(state: EditorState): number[] { const s = state.selection; return s instanceof NodeSelection && isFloating(s.node) ? [s.from, ...(groupKey.getState(state)?.extra ?? []).filter(p => p !== s.from)] : [] }

/** Position after moving by a number of px. An aligned object becomes freely placed from where it is shown. */
export function movedPosition(state: EditorState, pos: number, dx: number, dy: number): ObjectPosition {
  const node = state.doc.nodeAt(pos)!, p = node.attrs.position as ObjectPosition, sec = state.doc.resolve(pos).node(1).attrs as SectionAttrs, place = paginationKey.getState(state)?.placements.get(pos), out: ObjectPosition = { ...p }
  if (dx) out.h = p.h.align ? { relative: 'page', offset: r1(((place?.left ?? 0) + dx) / PX) } : { ...p.h, offset: r1(p.h.offset + dx / PX) }
  if (dy) {
    if (!p.v.align) out.v = { ...p.v, offset: r1(p.v.offset + dy / PX) }
    else { const page = p.v.relative === 'page', top = page ? 0 : sec.margins.top, room = page ? sec.pageHeight : sec.pageHeight - sec.margins.top - sec.margins.bottom, h = Number(node.attrs.height ?? 72); out.v = { relative: 'page', offset: r1((p.v.align === 'bottom' ? top + room - h : p.v.align === 'center' ? top + (room - h) / 2 : top) + dy / PX) } }
  }
  return out
}
export type AlignHow = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom' | 'distributeH' | 'distributeV'
/** One object aligns to the margins (or page); several align to each other, like Word. */
export function alignSelection(how: AlignHow, to: 'margin' | 'page' = 'margin'): (state: EditorState, dispatch?: (tr: Transaction) => void) => boolean {
  return (state, dispatch) => {
    const list = selectedFloating(state); if (!list.length) return false
    const horizontal = ['left', 'center', 'right', 'distributeH'].includes(how), distribute = how.startsWith('distribute')
    if (list.length === 1) {
      if (distribute) return false
      const p = state.doc.nodeAt(list[0])!.attrs.position as ObjectPosition
      return placeObjects([{ pos: list[0], position: horizontal ? { ...p, h: { relative: to, offset: 0, align: how as 'left' } } : { ...p, v: { relative: to, offset: 0, align: how === 'middle' ? 'center' : how as 'top' } } }])(state, dispatch)
    }
    if (distribute && list.length < 3) return false
    const places = paginationKey.getState(state)?.placements; if (!places) return false
    const boxes = list.flatMap(pos => { const at = places.get(pos), a = state.doc.nodeAt(pos)!.attrs; return at ? [{ pos, at: horizontal ? at.left : at.top, size: Number((horizontal ? a.width : a.height) ?? 0) * PX }] : [] }); if (boxes.length < 2) return false
    const lo = Math.min(...boxes.map(b => b.at)), hi = Math.max(...boxes.map(b => b.at + b.size)), goal = new Map<number, number>()
    if (distribute) { boxes.sort((a, b) => a.at - b.at); const gap = (hi - lo - boxes.reduce((s, b) => s + b.size, 0)) / (boxes.length - 1); let at = lo; for (const b of boxes) { goal.set(b.pos, at); at += b.size + gap } }
    else for (const b of boxes) goal.set(b.pos, how === 'left' || how === 'top' ? lo : how === 'right' || how === 'bottom' ? hi - b.size : (lo + hi - b.size) / 2)
    const moves = boxes.map(b => ({ pos: b.pos, delta: goal.get(b.pos)! - b.at })).filter(m => Math.abs(m.delta) > 0.05).map(m => ({ pos: m.pos, position: movedPosition(state, m.pos, horizontal ? m.delta : 0, horizontal ? 0 : m.delta) }))
    return moves.length ? placeObjects(moves)(state, dispatch && (tr => dispatch(tr.setMeta(groupKey, list.slice(1))))) : true
  }
}
