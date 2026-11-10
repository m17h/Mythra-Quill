/**
 * Late-bound access to optional editor-module APIs (owned by the editor agent) so the chrome builds
 * whether or not they exist yet: search highlights (editor/search.ts), the active nested editor
 * (editor/nestedEditor.ts getActiveNestedView) and the split view (editor/split.ts setSplitView).
 * Vite resolves the globs at build time; a missing module or export yields no-ops.
 *
 * The globs are EAGER (static imports): these modules are already statically imported by the editor, so
 * a lazy glob only produced an INEFFECTIVE_DYNAMIC_IMPORT build warning. None of them touches the DOM at
 * module load, so DOM-free tests can still import this file.
 */
import type { EditorView } from 'prosemirror-view'

interface SearchApi {
  setSearchHighlights(ranges: { from: number; to: number }[], activeIndex: number): void
  clearSearchHighlights(): void
}
interface NestedApi { getActiveNestedView?: () => EditorView | null }
interface SplitApi { setSplitView?: (on: boolean) => void; isSplitView?: () => boolean }

const searchModules = import.meta.glob<SearchApi>('../editor/search.ts', { eager: true })
const search = (): Partial<SearchApi> => Object.values(searchModules)[0] ?? {}

export function setSearchHighlights(ranges: { from: number; to: number }[], activeIndex: number): void {
  search().setSearchHighlights?.(ranges, activeIndex)
}
export function clearSearchHighlights(): void {
  search().clearSearchHighlights?.()
}
export const hasSearchHighlights = (): boolean => Boolean(search().setSearchHighlights)

const nestedModules = import.meta.glob<NestedApi>('../editor/nestedEditor.ts', { eager: true })
let nestedOverride: NestedApi | null | undefined
const nestedApi = (): NestedApi | null => nestedOverride !== undefined ? nestedOverride : Object.values(nestedModules)[0] ?? null
/** Kept for App startup compatibility (the bridge is now resolved statically). */
export async function loadEditorBridges(): Promise<void> { /* eager */ }
/** The header/footer/footnote editor currently being edited, if the editor exposes it. */
export function activeNestedView(): EditorView | null {
  const v = nestedApi()?.getActiveNestedView?.() ?? null
  return v && !v.isDestroyed ? v : null
}
/** Test hook (null = no nested editor API; undefined = restore the real module). */
export function setNestedApiForTests(api: NestedApi | null | undefined): void { nestedOverride = api }

const splitModules = import.meta.glob<SplitApi>('../editor/split.ts', { eager: true })
const split = (): SplitApi => Object.values(splitModules)[0] ?? {}
/** View > Split is offered only when the editor provides a second view of the document. */
export const splitViewAvailable = (): boolean => typeof split().setSplitView === 'function'
export function setSplitView(on: boolean): void { split().setSplitView?.(on) }

interface SpellingApi { setSpellingRanges?: (ranges: { from: number; to: number }[]) => void }
const spellingModules = import.meta.glob<SpellingApi>('../editor/spelling.ts', { eager: true })
const spellingApi = (): SpellingApi => Object.values(spellingModules)[0] ?? {}
/** Editor-drawn spelling squiggles (used because native ones are unreliable on Windows). */
export const spellingDecorationsAvailable = (): boolean => typeof spellingApi().setSpellingRanges === 'function'
export function setSpellingRanges(ranges: { from: number; to: number }[]): void { spellingApi().setSpellingRanges?.(ranges) }
