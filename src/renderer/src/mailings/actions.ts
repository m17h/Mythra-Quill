/** Mail merge actions behind the Mailings tab. Loaded on first use, with the merge engine and file readers. */
import type { Node as PMNode } from 'prosemirror-model'
import { TextSelection } from 'prosemirror-state'
import {
  activeRows, fileNameFor, mergeEach, mergeToDocument, MergeCancelled, newRecipientList, previewField, previewValues, readMergeFile, tableToCsv, usedFields, columnOf,
  type MergeKind, type RecipientList
} from '@core/mailmerge'
import { docState, dispatchTr, focusEditor } from '@renderer/commands/focus'
import { useDoc } from '@renderer/state/doc'
import { toast, useUi } from '@renderer/state/ui'
import { useMailings, type ListSource } from './store'
import { mergePreviewKey, previewHooks } from './previewPlugin'

const api = () => { const m = window.api?.merge; if (!m) throw new Error('Mail merge files need the Mythra Quill app.'); return m }
const open = useUi.getState().openDialog

// ----- the list -----
export function setList(list: RecipientList, source: ListSource): void {
  const count = activeRows(list).length, s = useMailings.getState()
  useMailings.setState({ list, source, count, kind: s.kind ?? 'letters', index: Math.min(s.index, Math.max(0, count - 1)) })
  refreshPreview()
  remember()
  const missing = usedFields(docState().doc).filter(f => columnOf(list, f) < 0)
  if (missing.length) toast(`The list has no column for ${missing.slice(0, 3).map(f => `«${f}»`).join(', ')}${missing.length > 3 ? ` and ${missing.length - 3} more` : ''}. These fields stay empty.`, 8000)
}
/** Keep the link between this document and its list on this computer. Nothing is written into the document. */
export function remember(): void {
  const { source, kind } = useMailings.getState()
  if (source && useDoc.getState().filePath) void window.api?.merge?.remember({ sheet: source.sheet, kind: kind ?? 'letters' }).catch(() => {})
}
async function load(file: { name: string; bytes: Uint8Array }, sheet?: string | null): Promise<void> {
  const { table, sheets, sheet: used } = await readMergeFile(file.name, file.bytes, sheet ?? undefined)
  if (!table.rows.length) throw new Error(`${file.name} has column names but no records.`)
  bytes = sheets.length > 1 ? file : null
  setList(newRecipientList(table), { name: file.name, kind: 'file', sheet: used, sheets })
}
/** The workbook last read, kept so another sheet can be chosen. */
let bytes: { name: string; bytes: Uint8Array } | null = null
export async function chooseList(): Promise<void> {
  const file = await api().chooseData()
  if (!file) return
  await load(file)
  const { list, source, count } = useMailings.getState()
  if (source!.sheets.length > 1) open({ type: 'recipients', mode: 'edit' })
  else toast(`${file.name}: ${count.toLocaleString()} recipient${count === 1 ? '' : 's'}, ${list!.fields.length} fields.`)
}
export async function readSheet(sheet: string): Promise<{ list: RecipientList; source: ListSource } | null> {
  if (!bytes) return null
  const r = await readMergeFile(bytes.name, bytes.bytes, sheet)
  return { list: newRecipientList(r.table), source: { name: bytes.name, kind: 'file', sheet: r.sheet, sheets: r.sheets } }
}
export async function reconnect(): Promise<void> {
  const info = await api().remembered(), file = await api().reconnect()
  if (!file) return
  if (info) useMailings.setState({ kind: info.kind as MergeKind })
  await load(file, info?.sheet)
  const { count } = useMailings.getState()
  toast(`${file.name}: ${count.toLocaleString()} recipient${count === 1 ? '' : 's'}.`)
}
/** Save the list as CSV; it becomes the file this document uses. */
export async function saveList(list: RecipientList, name: string): Promise<string | null> {
  return api().saveList(tableToCsv(list), name.replace(/\.[^.]+$/, ''))
}
export function setKind(kind: MergeKind | null): void {
  if (kind) { useMailings.setState({ kind }); remember(); return }
  useMailings.setState({ kind: null, list: null, source: null, count: 0, index: 0, remembered: null })
  setPreview(false)
  bytes = null
  void window.api?.merge?.remember(null).catch(() => {})
  toast('This is a normal document again. Its merge fields stay until you delete them.')
}

// ----- preview -----
let timer: ReturnType<typeof setTimeout> | undefined
/** Show the current record in the document, or the field names again. */
export function refreshPreview(): void {
  clearTimeout(timer)
  const { preview, list, index } = useMailings.getState(), { state } = useDoc.getState()
  const on = preview && list !== null
  if (!on && mergePreviewKey.getState(state) === undefined) return
  dispatchTr(state.tr.setMeta(mergePreviewKey, { values: on ? previewValues(state.doc, list, index) : null }).setMeta('addToHistory', false))
  previewStories()
}
/** Headers, footers and notes are drawn by the page layout; their fields are filled in place. */
export function previewStories(): void {
  const { preview, list, index } = useMailings.getState()
  for (const el of Array.from(document.querySelectorAll<HTMLElement>('.q-canvas .q-field[data-merge]'))) {
    el.dataset.label ??= el.textContent ?? ''
    const text = preview && list ? previewField(el.dataset.merge!, list, index) : el.dataset.label
    if (el.textContent !== text) el.textContent = text
  }
}
previewHooks.changed = () => {
  if (!useMailings.getState().preview) return
  clearTimeout(timer)
  timer = setTimeout(refreshPreview, 200)
}
export function setPreview(on: boolean): void {
  if (on && !useMailings.getState().list) throw new Error('Choose a recipient list first: Mailings > Select Recipients.')
  if (useMailings.getState().preview === on) return
  useMailings.setState({ preview: on })
  refreshPreview()
}
export function goToRecord(to: number): void {
  const { count, preview } = useMailings.getState()
  if (!count) return
  useMailings.setState({ index: Math.max(0, Math.min(count - 1, Math.round(to))), preview: true })
  if (!preview) toast('Preview Results is on.')
  refreshPreview()
}

// ----- finishing -----
export interface MergeRange { from: number; to: number }
function ready(): { doc: PMNode; list: RecipientList; kind: MergeKind } {
  const { list, kind } = useMailings.getState()
  if (!list) throw new Error('Choose a recipient list first: Mailings > Select Recipients.')
  return { doc: docState().doc, list, kind: kind ?? 'letters' }
}
/** Let the window draw and react. Timers would slow to one a second while the window is covered or minimised. */
const nextTask = (): Promise<void> => new Promise(resolve => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); resolve() }; c.port2.postMessage(null) })
/** Runs with the progress dialog. Work is done in short slices, so the window stays usable and Cancel works. */
async function run<T>(title: string, total: number, work: (options: { signal: { readonly aborted: boolean }; pause: () => Promise<void>; onProgress: (done: number, total: number) => void }, note: (text: string) => void) => Promise<T>): Promise<T | null> {
  if (useMailings.getState().task) throw new Error('A merge is already running.')
  const patch = (p: object) => useMailings.setState(s => s.task ? { task: { ...s.task, ...p } } : {})
  useMailings.setState({ task: { title, done: 0, total, note: null, cancelled: false } })
  open({ type: 'mergeProgress' })
  let shown = 0
  try {
    return await work({
      signal: { get aborted() { return useMailings.getState().task?.cancelled ?? true } },
      pause: nextTask,
      onProgress: (done, of) => { const now = performance.now(); if (now - shown > 80 || done === of) { shown = now; patch({ done, total: of }) } }
    }, note => patch({ note }))
  } catch (e) {
    if (e instanceof MergeCancelled || useMailings.getState().task?.cancelled) { toast('The merge was cancelled.'); return null }
    throw e
  } finally {
    useMailings.setState({ task: null })
    if (useUi.getState().dialog?.type === 'mergeProgress') useUi.getState().closeDialog()
    void window.api?.merge?.end().catch(() => {})
  }
}
export function cancelMerge(): void {
  useMailings.setState(s => s.task ? { task: { ...s.task, cancelled: true, note: 'Cancelling…' } } : {})
  void window.api?.merge?.end().catch(() => {})
}
const TITLES: Record<MergeKind, string> = { letters: 'Letters', envelopes: 'Envelopes', labels: 'Labels', directory: 'Directory' }
const numbers: Partial<Record<MergeKind, number>> = {}
export const mergedTitle = (kind: MergeKind): string => `${TITLES[kind]}${numbers[kind] = (numbers[kind] ?? 0) + 1}`
/** Merged documents are new: a preview or a protected form must not carry over. */
export const openInNewWindow = (doc: PMNode, title: string): Promise<void> => api().openDocument(JSON.stringify(doc.toJSON()), title)

export async function mergeToNewDocument(range: MergeRange): Promise<void> {
  const { doc, list, kind } = ready()
  await run('Merging to a new document', range.to - range.from + 1, async (options, note) => {
    const merged = await mergeToDocument(doc, list, { ...options, kind, range })
    note('Opening the merged document…')
    await options.pause()
    await openInNewWindow(merged.doc, mergedTitle(kind))
  })
}
export async function mergeToPrinter(range: MergeRange): Promise<void> {
  const { doc, list, kind } = ready()
  const printed = await run('Merging to the printer', range.to - range.from + 1, async (options, note) => {
    const merged = await mergeToDocument(doc, list, { ...options, kind, range })
    note('Laying out the pages…')
    await options.pause()
    return { ok: await api().print(JSON.stringify(merged.doc.toJSON())), records: merged.records }
  })
  if (printed?.ok) toast(`${printed.records.toLocaleString()} record${printed.records === 1 ? '' : 's'} sent to the printer.`)
}
export async function printDocument(doc: PMNode): Promise<boolean> { try { return await api().print(JSON.stringify(doc.toJSON())) } finally { focusEditor() } }

export async function mergeToFiles(range: MergeRange, format: 'docx' | 'pdf', pattern: string): Promise<void> {
  const { doc, list, kind } = ready()
  const { exportDocx } = await import('@core/io')
  let files = 0
  const done = await run(`Merging to ${format === 'pdf' ? 'PDF files' : 'Word documents'}`, range.to - range.from + 1, async options => {
    for await (const record of mergeEach(doc, list, { ...options, kind, range })) {
      if (options.signal.aborted) throw new MergeCancelled()
      const name = fileNameFor(pattern, list, record.row, record.index + 1) || `${TITLES[kind]} ${record.index + 1}`
      if (format === 'pdf') await api().writePdf(name, JSON.stringify(record.doc.toJSON()))
      else await api().write(name, await exportDocx(record.doc))
      files++
      options.onProgress(record.index - range.from + 1, range.to - range.from + 1)
    }
    return true
  }).catch(e => { throw files ? new Error(`${e instanceof Error ? e.message : e} ${files} document${files === 1 ? ' was' : 's were'} already saved.`) : e })
  if (files) open({ type: 'message', title: 'Mail Merge', message: `${done ? '' : 'The merge was cancelled. '}${files.toLocaleString()} document${files === 1 ? '' : 's'} saved in the folder you chose.`, buttons: ['Open Folder', 'Close'], onResult: b => { if (b === 'Open Folder') void api().openFolder().catch(e => toast(String(e))) } })
}

/** Put a new main document (envelope or label sheet) in this window as one undo step. */
export function replaceContent(section: PMNode): void {
  const { state } = useDoc.getState(), tr = state.tr.replaceWith(0, state.doc.content.size, section)
  dispatchTr(tr.setSelection(TextSelection.atStart(tr.doc)).scrollIntoView())
  focusEditor()
}
