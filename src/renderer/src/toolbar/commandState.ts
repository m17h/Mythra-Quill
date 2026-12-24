/**
 * Narrow chrome snapshots (Cellar's toolbar/commandState.ts pattern): subscribe to what a control SHOWS
 * (enabled / pressed / current value), not to document revisions. zustand re-renders a component only
 * when its selected primitive changes, so a keystroke that leaves the caret formatting alone re-renders
 * nothing in the ribbon, title bar or status bar.
 *
 * A command's enabled/checked state may read the document (useDoc), the UI store (dialogs, panes,
 * painter), the editor view settings (mode, marks, ruler, zoom, header/footer session) or app settings.
 * `useLive` subscribes the SAME read function to all of them and returns a fresh read(): the snapshot of
 * one store may legitimately predate the update of another, so never combine per-store snapshots.
 * read() runs once per store change for every mounted control; React rendering is what we avoid.
 */
import type * as core from '@core/commands'
import type { Node as PMNode } from 'prosemirror-model'
import { docAttrs, type DocAttrs } from '@core/model/document'
import { useDoc } from '@renderer/state/doc'
import { useUi } from '@renderer/state/ui'
import { useCommandSignal } from '@renderer/commands/signal'
import { useSettings } from '@renderer/state/settings'
import { useEditorView } from '@renderer/editor/viewState'
import { useMailings } from '@renderer/mailings/store'
import { isChecked, isEnabled } from '@renderer/commands/registry'
import { docState, editingState, formattingOf } from '@renderer/commands/focus'

export { formattingOf }

export type Snapshot = string | number | boolean | null | undefined

/** Subscribe `read` to every store chrome state can depend on; re-render only when its value changes. */
export function useLive<T extends Snapshot>(read: () => T): T {
  useDoc(read)
  useUi(read)
  useEditorView(read)
  useSettings(read)
  useMailings(read)
  useCommandSignal(read)
  return read()
}

const ENABLED = 1, CHECKED = 2
/** Enabled + pressed state of a command, as one primitive (bit 0 = enabled, bit 1 = checked). */
export function useCommandState(id: string | undefined, arg?: unknown): { enabled: boolean; checked: boolean } {
  const bits = useLive(() => !id ? ENABLED : (isEnabled(id, arg) ? ENABLED : 0) | (arg === undefined && isChecked(id) ? CHECKED : 0))
  return { enabled: (bits & ENABLED) !== 0, checked: (bits & CHECKED) !== 0 }
}

/** Command availability only (Cellar's useCommandEnabled). */
export function useCommandEnabled(id?: string, arg?: unknown): boolean {
  return useLive(() => !id || isEnabled(id, arg))
}

/**
 * One formatting value at the selection. `scope` 'text' follows the active header/footer/footnote editor
 * (Home tab font/size), 'document' the main body (styles gallery, Layout spinners) — as before.
 */
export function useFormatting<T extends Snapshot>(pick: (f: core.Formatting) => T, scope: 'text' | 'document' = 'text'): T {
  return useLive(() => pick(formattingOf(scope === 'text' ? editingState() : docState())))
}

// docAttrs() fills defaults into FRESH objects on every call, which a selector must never return. The
// attrs object of the doc node survives ordinary edits (Node.copy keeps it), so memoise on it.
const attrsCache = new WeakMap<object, DocAttrs>()
/** docAttrs(doc), stable while the document attributes are unchanged: safe to return from a selector. */
export function stableDocAttrs(doc: PMNode): DocAttrs {
  let a = attrsCache.get(doc.attrs)
  if (!a) { a = docAttrs(doc); attrsCache.set(doc.attrs, a) }
  return a
}
