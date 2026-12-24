/**
 * Mail merge session of this window: the recipient list, the previewed record and a running merge. The list
 * lives here only: it is never written into the document. Light module (part of the first load); the merge
 * itself and its dialogs are loaded on first use (actions.ts).
 */
import { create } from 'zustand'
import type { RecipientList } from '@core/mailmerge/recipients'
import type { MergeKind } from '@core/mailmerge/merge'

export interface ListSource { name: string; kind: 'file' | 'typed'; sheet: string | null; sheets: string[] }
export interface MergeTask { title: string; done: number; total: number; /** Shown instead of the count, e.g. while laying out pages. */ note: string | null; cancelled: boolean }
export interface MailingsState {
  list: RecipientList | null
  source: ListSource | null
  /** What Start Mail Merge was set to; null = Normal Word Document. */
  kind: MergeKind | null
  preview: boolean
  /** Previewed record: position in the merge order, from 0. */
  index: number
  highlight: boolean
  /** Records that take part, and the included count, kept with the list so the ribbon does not filter it again. */
  count: number
  /** List used with this document before (its file name). */
  remembered: { name: string; missing: boolean } | null
  task: MergeTask | null
}
export const useMailings = create<MailingsState>(() => ({ list: null, source: null, kind: null, preview: false, index: 0, highlight: false, count: 0, remembered: null, task: null }))
export const NO_LIST = { list: null, source: null, kind: null, preview: false, index: 0, count: 0, remembered: null, task: null } satisfies Partial<MailingsState>
