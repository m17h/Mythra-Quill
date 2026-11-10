/**
 * Find highlights. The chrome's Find dialog computes ranges with core/commands/find.ts and calls:
 *   setSearchHighlights(ranges, activeIndex)  — highlight all matches, the active one stronger (scrolled into view)
 *   clearSearchHighlights()
 * Highlights map through edits until replaced.
 */
import { Plugin, PluginKey } from 'prosemirror-state'
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view'

interface SearchState { decorations: DecorationSet; active: number }
export const searchKey = new PluginKey<SearchState>('quill:search')

export function searchPlugin(): Plugin<SearchState> {
  return new Plugin<SearchState>({
    key: searchKey,
    state: {
      init: () => ({ decorations: DecorationSet.empty, active: -1 }),
      apply(tr, value) {
        const meta = tr.getMeta(searchKey) as { ranges: { from: number; to: number }[]; active: number } | undefined
        if (meta) {
          const size = tr.doc.content.size
          const decos = meta.ranges
            .filter(r => r.from >= 0 && r.to <= size && r.to > r.from)
            .map((r, i) => Decoration.inline(r.from, r.to, { class: i === meta.active ? 'q-search q-search-active' : 'q-search' }))
          return { decorations: DecorationSet.create(tr.doc, decos), active: meta.active }
        }
        return tr.docChanged ? { ...value, decorations: value.decorations.map(tr.mapping, tr.doc) } : value
      }
    },
    props: { decorations: state => searchKey.getState(state)?.decorations ?? DecorationSet.empty }
  })
}

let viewGetter: (() => EditorView | null) | null = null
/** Registered by <Editor/> so the API works without importing the doc store here. */
export function registerSearchView(fn: (() => EditorView | null) | null): void { viewGetter = fn }

export function setSearchHighlights(ranges: { from: number; to: number }[], activeIndex: number): void {
  const view = viewGetter?.()
  if (!view || view.isDestroyed) return
  view.dispatch(view.state.tr.setMeta(searchKey, { ranges, active: activeIndex }).setMeta('addToHistory', false))
  const r = ranges[activeIndex]
  if (r) requestAnimationFrame(() => scrollRangeIntoView(view, r.from))
}

export function clearSearchHighlights(): void {
  const view = viewGetter?.()
  if (!view || view.isDestroyed) return
  if (searchKey.getState(view.state)?.decorations === DecorationSet.empty) return
  view.dispatch(view.state.tr.setMeta(searchKey, { ranges: [], active: -1 }).setMeta('addToHistory', false))
}

/** Scroll the editor's scroll container so `pos` is comfortably visible. */
export function scrollRangeIntoView(view: EditorView, pos: number): void {
  let coords: { top: number; bottom: number }
  try { coords = view.coordsAtPos(Math.min(pos, view.state.doc.content.size)) } catch { return }
  const scroller = view.dom.closest('.editor-scroll') as HTMLElement | null
  if (!scroller) return
  const box = scroller.getBoundingClientRect()
  if (coords.top < box.top + 40 || coords.bottom > box.bottom - 40) scroller.scrollTop += coords.top - (box.top + box.height / 3)
}
