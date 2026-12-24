/** Remembers the last few places the user edited (Shift+F5, "Pick up where you left off"). DOM-free. */
import { Plugin, PluginKey, type EditorState } from 'prosemirror-state'
import { originOf } from '@core/model/state'

const KEEP = 4
export const editLocationsKey = new PluginKey<number[]>('quill-edit-locations')

export function editLocationsPlugin(): Plugin<number[]> {
  return new Plugin<number[]>({
    key: editLocationsKey,
    state: {
      init: () => [],
      apply(tr, places) {
        if (!tr.docChanged) return places
        const mapped = places.map(p => tr.mapping.map(p))
        if (tr.getMeta('addToHistory') === false || !['user', 'claude'].includes(String(originOf(tr)))) return mapped
        const at = tr.selection.head
        const size = (p: number): number => { const $p = tr.doc.resolve(Math.max(0, Math.min(p, tr.doc.content.size))); return $p.depth ? $p.before(Math.min($p.depth, 2)) : p }
        // Typing on in the same paragraph is one place.
        const block = size(at)
        return [at, ...mapped.filter(p => size(p) !== block)].slice(0, KEEP)
      }
    }
  })
}
export const editLocations = (state: EditorState): number[] => editLocationsKey.getState(state) ?? []
