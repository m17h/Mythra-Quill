/**
 * Outline view: the document as an indented list of headings and text. The page itself is Web Layout; this plugin
 * marks headings with their level, hides what is collapsed (display only, nothing is changed in the document) and
 * handles the +/- handles in the margin: click selects, double-click collapses, dragging moves the section.
 * Must not import the doc store (doc.ts -> plugins.ts -> here).
 */
import { create } from 'zustand'
import { Plugin, PluginKey, TextSelection, type EditorState } from 'prosemirror-state'
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view'
import type { Node as PMNode } from 'prosemirror-model'
import { moveOutlineSection, outlineOf, outlineSection, outlineSelection } from '@core/commands'
import type { OutlineEntry } from '@core/model/document'
import { useEditorView } from './viewState'

interface OutlineViewState { on: boolean; /** Lowest level shown by Show Level (0 = all levels and text). */ level: number; firstLine: boolean; plain: boolean }
export const useOutlineView = create<OutlineViewState>(() => ({ on: false, level: 0, firstLine: false, plain: false }))

/** 'all' = everything under the heading is hidden; 'text' = its own text is, subheadings are not. */
export type Fold = 'all' | 'text'
interface PluginState { on: boolean; folds: ReadonlyMap<number, Fold>; decorations: DecorationSet; /** Headings the decorations were built for. */ shape: string }
type Meta = { on?: boolean; folds?: ReadonlyMap<number, Fold> }
export const outlineKey = new PluginKey<PluginState>('quill-outline-view')
const EMPTY: PluginState = { on: false, folds: new Map(), decorations: DecorationSet.empty, shape: '' }

/** Position ranges hidden by the folds, in order. Pure; exported for tests. */
export function hiddenRanges(outline: OutlineEntry[], folds: ReadonlyMap<number, Fold>, headingSize: (pos: number) => number, end: number): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = []
  for (let i = 0; i < outline.length;) {
    const e = outline[i], fold = folds.get(e.pos)
    let next = i + 1
    if (fold === 'all') while (next < outline.length && outline[next].level > e.level) next++
    if (fold) { const from = e.pos + headingSize(e.pos), to = next < outline.length ? outline[next].pos : end; if (to > from) out.push({ from, to }) }
    i = next
  }
  return out
}
/** Folds for "Show Level n": headings above it lose their text, those at it everything below. */
export function foldsForLevel(outline: OutlineEntry[], level: number): Map<number, Fold> {
  return new Map(level ? outline.map(e => [e.pos, e.level < level ? 'text' : 'all']) : [])
}

function build(doc: PMNode, folds: ReadonlyMap<number, Fold>): DecorationSet {
  const outline = outlineOf(doc), decos: Decoration[] = []
  outline.forEach((e, i) => {
    const node = doc.nodeAt(e.pos)!, next = outline[i + 1], after = e.pos + node.nodeSize
    const $end = doc.resolve(e.pos)
    const hasMore = (next?.level > e.level) || (next ? next.pos > after : after < $end.end($end.depth))
    decos.push(Decoration.node(e.pos, after, { class: `q-ol q-ol-${e.level}${hasMore ? ' q-ol-more' : ''}${folds.has(e.pos) ? ' q-ol-folded' : ''}` }))
  })
  for (const r of hiddenRanges(outline, folds, p => doc.nodeAt(p)!.nodeSize, doc.content.size)) {
    doc.nodesBetween(r.from, r.to, (node, pos) => {
      if (node.type.name === 'section') return true
      if (pos >= r.from && pos + node.nodeSize <= r.to) decos.push(Decoration.node(pos, pos + node.nodeSize, { class: 'q-ol-hidden' }))
      return false
    })
  }
  return DecorationSet.create(doc, decos)
}
const shapeOf = (doc: PMNode): string => outlineOf(doc).map(e => `${e.pos}:${e.level}`).join()

/** Unfold whatever hides `pos` (searching or going to a place inside a collapsed section shows it). */
function reveal(doc: PMNode, folds: ReadonlyMap<number, Fold>, pos: number): ReadonlyMap<number, Fold> {
  let out: Map<number, Fold> | null = null
  const outline = outlineOf(doc)
  let level = 10, nearest = true
  for (let i = outline.length - 1; i >= 0; i--) {
    const e = outline[i]
    if (e.pos > pos || e.level >= level) continue
    const own = pos <= e.pos + doc.nodeAt(e.pos)!.nodeSize
    const fold = folds.get(e.pos)
    if (fold && !own && (fold === 'all' || nearest)) { out ??= new Map(folds); out.delete(e.pos) }
    level = e.level; nearest = false
  }
  return out ?? folds
}

export function outlineViewPlugin(): Plugin<PluginState> {
  return new Plugin<PluginState>({
    key: outlineKey,
    state: {
      init: () => EMPTY,
      apply(tr, value) {
        const meta = tr.getMeta(outlineKey) as Meta | undefined
        const on = meta?.on ?? value.on
        if (!on) return value.on ? EMPTY : value
        let folds = meta?.folds ?? value.folds
        if (tr.docChanged && folds.size) folds = new Map([...folds].map(([p, f]) => [tr.mapping.map(p, 1), f] as const).filter(([p]) => outlineSection(tr.doc, p)))
        if (folds.size && !meta?.folds && (tr.selectionSet || tr.docChanged)) folds = reveal(tr.doc, folds, tr.selection.head)
        if (!tr.docChanged && folds === value.folds && value.on) return value
        const shape = shapeOf(tr.doc)
        // Typing inside a paragraph shifts positions but not the outline: map instead of rebuilding.
        if (tr.docChanged && value.on && folds.size === value.folds.size && !tr.selectionSet && shape.replace(/\d+:/g, '') === value.shape.replace(/\d+:/g, '') && tr.steps.every(s => (s.toJSON() as { slice?: { openStart?: number; content?: { type: string }[] } }).slice?.content?.every(c => c.type === 'text') !== false)) {
          return { on, folds, decorations: value.decorations.map(tr.mapping, tr.doc), shape }
        }
        return { on, folds, decorations: build(tr.doc, folds), shape }
      }
    },
    props: {
      decorations: state => outlineKey.getState(state)?.decorations,
      handleDOMEvents: { mousedown: (view, e) => handlePress(view, e as MouseEvent) }
    },
    view(view) {
      const sync = (): void => {
        if (view.isDestroyed) return
        const s = useOutlineView.getState(), on = s.on && useEditorView.getState().mode === 'web'
        const root = document.documentElement
        root.toggleAttribute('data-outline', on)
        root.toggleAttribute('data-outline-first-line', on && s.firstLine)
        root.toggleAttribute('data-outline-plain', on && s.plain)
        const cur = outlineKey.getState(view.state)
        if (cur && cur.on !== on) view.dispatch(view.state.tr.setMeta(outlineKey, { on, folds: new Map() } satisfies Meta).setMeta('addToHistory', false))
      }
      // A second view (Split) mirrors the state; only the main one follows the settings.
      if (view.dom.getAttribute('data-secondary') === 'true') return {}
      const offs = [useOutlineView.subscribe(sync), useEditorView.subscribe(sync)]
      queueMicrotask(sync)
      let state = view.state
      return {
        // A new document starts without the plugin's flag: switch it on again.
        update(v) { if (outlineKey.getState(v.state) !== outlineKey.getState(state)) { state = v.state; if (outlineKey.getState(v.state)?.on !== (useOutlineView.getState().on && useEditorView.getState().mode === 'web')) queueMicrotask(sync) } },
        destroy() { offs.forEach(off => off()) }
      }
    }
  })
}

export function setFolds(view: EditorView, folds: ReadonlyMap<number, Fold>): void {
  const tr = view.state.tr.setMeta(outlineKey, { folds } satisfies Meta).setMeta('addToHistory', false)
  // The caret must not stay inside text that is now hidden.
  const hidden = hiddenRanges(outlineOf(view.state.doc), folds, p => view.state.doc.nodeAt(p)!.nodeSize, view.state.doc.content.size)
  const inside = hidden.find(r => view.state.selection.head > r.from && view.state.selection.head < r.to)
  if (inside) tr.setSelection(TextSelection.near(tr.doc.resolve(inside.from), -1))
  view.dispatch(tr)
}
export const foldsOf = (state: EditorState): ReadonlyMap<number, Fold> => outlineKey.getState(state)?.folds ?? EMPTY.folds
export function toggleFold(view: EditorView, pos: number, collapse?: boolean): void {
  const folds = new Map(foldsOf(view.state))
  if (collapse ?? !folds.has(pos)) folds.set(pos, 'all'); else folds.delete(pos)
  setFolds(view, folds)
}

/** The heading whose +/- handle (left of its text) is under the pointer. */
function handleAt(view: EditorView, e: MouseEvent): { pos: number; dom: HTMLElement } | null {
  const dom = (e.target as Element).closest?.<HTMLElement>('.q-ol')
  if (!dom || !view.dom.contains(dom)) return null
  const pad = parseFloat(getComputedStyle(dom).paddingLeft) * (dom.getBoundingClientRect().width / (dom.offsetWidth || 1))
  if (e.clientX > dom.getBoundingClientRect().left + pad) return null
  const pos = view.posAtDOM(dom, 0) - 1
  return outlineSection(view.state.doc, pos) ? { pos, dom } : null
}
function handlePress(view: EditorView, e: MouseEvent): boolean {
  if (e.button !== 0 || !outlineKey.getState(view.state)?.on || !view.editable) return false
  const hit = handleAt(view, e)
  if (!hit) return false
  e.preventDefault()
  if (e.detail === 2) { toggleFold(view, hit.pos); return true }
  const sel = outlineSelection(view.state.doc, hit.pos)
  if (sel) view.dispatch(view.state.tr.setSelection(sel))
  view.focus()
  dragSection(view, hit.pos, e)
  return true
}

/** Drop places: above any visible heading, or at the end. */
function dragSection(view: EditorView, pos: number, start: MouseEvent): void {
  let line: HTMLElement | null = null, target: number | null | undefined
  const sec = outlineSection(view.state.doc, pos)!
  const move = (e: MouseEvent): void => {
    if (!line) {
      if (Math.abs(e.clientY - start.clientY) < 5) return
      line = document.createElement('div'); line.className = 'q-ol-drop'; document.body.append(line)
    }
    const heads = [...view.dom.querySelectorAll<HTMLElement>('.q-ol:not(.q-ol-hidden)')]
    const next = heads.find(h => { const r = h.getBoundingClientRect(); return e.clientY < r.top + r.height / 2 })
    const box = view.dom.getBoundingClientRect()
    const p = next ? view.posAtDOM(next, 0) - 1 : null
    const ok = p === null || p < sec.from || p >= sec.to
    target = ok ? p : undefined
    line.hidden = !ok
    line.style.left = `${box.left + 16}px`; line.style.width = `${box.width - 32}px`
    line.style.top = `${next ? next.getBoundingClientRect().top : Math.min(box.bottom, heads.at(-1)!.getBoundingClientRect().bottom)}px`
  }
  const done = (commit: boolean): void => {
    window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); window.removeEventListener('keydown', key, true)
    line?.remove()
    if (commit && line && target !== undefined) moveOutlineSection(pos, target)(view.state, tr => view.dispatch(tr))
  }
  const up = (): void => done(true)
  const key = (e: KeyboardEvent): void => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(false) } }
  window.addEventListener('mousemove', move); window.addEventListener('mouseup', up); window.addEventListener('keydown', key, true)
}
