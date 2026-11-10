/**
 * Late-bound access to optional editor-module APIs (owned by the editor agent) so the chrome builds
 * before they exist: search highlights (editor/search.ts) and the active nested editor
 * (editor/nestedEditor.ts getActiveNestedView). Vite resolves the globs at build time; a missing
 * module or export yields no-ops.
 */
import type { EditorView } from 'prosemirror-view'

interface SearchApi {
  setSearchHighlights(ranges: { from: number; to: number }[], activeIndex: number): void
  clearSearchHighlights(): void
}
interface NestedApi { getActiveNestedView?: () => EditorView | null }

const searchModules = import.meta.glob<SearchApi>('../editor/search.ts', { eager: true })
const search = (): Partial<SearchApi> => Object.values(searchModules)[0] ?? {}

export function setSearchHighlights(ranges: { from: number; to: number }[], activeIndex: number): void {
  search().setSearchHighlights?.(ranges, activeIndex)
}
export function clearSearchHighlights(): void {
  search().clearSearchHighlights?.()
}
export const hasSearchHighlights = (): boolean => Boolean(search().setSearchHighlights)

// Loaded lazily (App startup) so DOM-free tests never pull in the editor's view code.
const nestedLoaders = import.meta.glob<NestedApi>('../editor/nestedEditor.ts')
let nestedApi: NestedApi | null = null
export async function loadEditorBridges(): Promise<void> {
  for (const load of Object.values(nestedLoaders)) { try { nestedApi = await load() } catch { nestedApi = null } }
}
/** The header/footer/footnote editor currently being edited, if the editor exposes it. */
export function activeNestedView(): EditorView | null {
  const v = nestedApi?.getActiveNestedView?.() ?? null
  return v && !v.isDestroyed ? v : null
}
/** Test hook. */
export function setNestedApiForTests(api: NestedApi | null): void { nestedApi = api }
