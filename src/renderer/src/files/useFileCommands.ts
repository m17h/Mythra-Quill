/** Renderer file actions. One serialized queue; dirty-save requests deliberately bypass it. */
import { useEffect } from 'react'
import { formatForPath } from '@core/io/paths'
import { documentTitle, useDoc } from '@renderer/state/doc'
import { preparePrint } from '@renderer/editor/print'
import type { AppCommand } from '../../../shared/appCommands'
export type ExportFormat = 'pdf' | 'docx' | 'md' | 'html' | 'txt'
const formats = new Set<string>(['pdf', 'docx', 'md', 'html', 'txt'])
/** DOCX/Markdown/HTML import and export (jszip, XML, markdown-it): a lazy chunk, loaded on the first file operation. */
let io: Promise<typeof import('@core/io')> | null = null
export function loadFileFormats(): Promise<typeof import('@core/io')> {
  if (!io) {
    io = Promise.all([import('@core/io'), import('./html')]).then(([m, html]) => { m.registerHtmlImporter(html.importHtml); return m })
    io.catch(() => { io = null }) // a failed chunk load can be retried by the next operation
  }
  return io
}
/** Ribbon/backstage entry point; installed by the single mounted useFileCommands hook. */
let exportHandler: ((format: ExportFormat) => Promise<void>) | null = null
export async function exportAs(format: ExportFormat): Promise<void> { if (exportHandler) await exportHandler(format) }
export function useFileCommands(): void {
  useEffect(() => {
    const api = window.api
    if (!api?.files || !api?.app) return
    let disposed = false, queue = Promise.resolve(), saving: Promise<boolean> | null = null, recovering = false
    const report = (error: unknown) => { console.error('Mythra Quill file operation:', error); void api.app.showError(error instanceof Error ? error.message : String(error)).catch(() => {}) }
    let shownTitle = ''
    // Runs for every transaction: only tell the main process when the title bar changes.
    const syncTitle = () => {
      const s = useDoc.getState(), title = { path: s.filePath, dirty: s.dirty, title: documentTitle(s) }, key = JSON.stringify(title)
      if (key !== shownTitle) { shownTitle = key; api.app.setTitle(title) }
    }
    const save = (saveAs = false): Promise<boolean> => {
      if (saving) return saving
      saving = (async () => {
        const { exportDocx } = await loadFileFormats()
        const initial = useDoc.getState(), generation = initial.generation
        let path = initial.filePath && /\.docx$/i.test(initial.filePath) ? initial.filePath : undefined
        if (saveAs || !path) path = await api.files.saveAsDialog(initial.filePath ?? undefined) ?? undefined
        if (!path || disposed || useDoc.getState().generation !== generation) return false
        const before = useDoc.getState(), metadata = before.state.doc.attrs.metadata ?? {}
        before.dispatch(before.state.tr.setDocAttribute('metadata', { ...metadata, modified: new Date().toISOString(), lastModifiedBy: metadata.author || metadata.lastModifiedBy || 'Mythra Quill', revision: (Number(metadata.revision) || 0) + 1 }).setMeta('addToHistory', false).setMeta('quill:origin', 'system'))
        const snapshot = useDoc.getState(), version = snapshot.version
        const saved = await api.files.save(await exportDocx(snapshot.state.doc), path)
        if (!saved || disposed) return false
        const current = useDoc.getState()
        if (current.generation !== generation) return false
        if (current.version === version) current.markSaved(saved)
        else useDoc.setState({ filePath: saved, dirty: true })
        syncTitle(); return !useDoc.getState().dirty
      })().finally(() => { saving = null })
      return saving
    }
    const open = async (path?: string, recovery = false) => {
      path ??= await api.files.openDialog() ?? undefined
      if (!path) return
      const format = formatForPath(path); if (!format) throw new Error('Unsupported file type.')
      const { importDocument } = await loadFileFormats()
      const doc = await importDocument(await api.files.read(path), format)
      if (!await api.app.confirmReplace() || disposed) return
      useDoc.getState().setDocument(doc, !recovery && format === 'docx' ? path : null)
      if (recovery || format !== 'docx') useDoc.setState({ dirty: true })
      syncTitle()
    }
    const print = async (pdf: boolean) => {
      const restore = await preparePrint()
      try { if (pdf) await api.files.exportPdf(useDoc.getState().filePath ?? undefined); else await api.app.print() } finally { restore() }
    }
    const doExport = async (format: ExportFormat): Promise<void> => {
      if (!formats.has(format)) throw new Error('Unsupported export type.')
      if (format === 'pdf') return print(true)
      const { exportDocx, exportMarkdown, exportHtml, exportText } = await loadFileFormats()
      const s = useDoc.getState(), doc = s.state.doc
      const data = format === 'docx' ? await exportDocx(doc) : format === 'md' ? exportMarkdown(doc) : format === 'html' ? exportHtml(doc) : exportText(doc)
      await api.files.export(format, data, s.filePath ?? undefined)
    }
    const enqueue = (work: () => Promise<unknown>): Promise<void> => { queue = queue.then(async () => { if (!disposed) await work() }).catch(report); return queue }
    const run = async (id: AppCommand, arg?: unknown) => {
      switch (id) {
        case 'file.new': await api.app.newWindow(); break
        case 'file.open': await open(typeof arg === 'string' ? arg : undefined); break
        case 'file.save': await save(); break
        case 'file.saveAs': await save(true); break
        case 'file.close': api.app.close(); break
        case 'file.print': await print(false); break
        case 'file.exportPdf': await doExport('pdf'); break
        case 'file.export': { const format = typeof arg === 'string' && formats.has(arg) ? arg as ExportFormat : await api.files.chooseExportFormat(); if (format) await doExport(format); break }
        // Page Setup/Properties are dialogs handled by chrome, not shell operations.
      }
    }
    const command = (id: AppCommand, arg?: unknown) => { if (typeof id === 'string' && id.startsWith('file.')) void enqueue(() => run(id, arg)) }
    const offCommand = api.app.onCommand(command)
    const offDirty = api.app.onDirtyQuery(q => {
      if (q.action === 'query') api.app.respondDirtyQuery(q.id, { dirty: useDoc.getState().dirty })
      else void save().then(saved => api.app.respondDirtyQuery(q.id, { dirty: useDoc.getState().dirty, saved })).catch(e => { report(e); api.app.respondDirtyQuery(q.id, { dirty: true, saved: false }) })
    })
    const offOpen = api.app.onOpenFile(path => { void enqueue(() => open(path)) })
    const offRecovery = api.app.onRecovery(path => { void enqueue(() => open(path, true)) })
    const offDoc = useDoc.subscribe(syncTitle)
    const custom = (e: Event) => { const detail = (e as CustomEvent<AppCommand | { id: AppCommand; arg?: unknown }>).detail; if (typeof detail === 'string') command(detail); else if (detail && typeof detail.id === 'string') command(detail.id, detail.arg) }
    const customExport = (e: Event) => { const format = (e as CustomEvent<ExportFormat>).detail; if (formats.has(format)) void enqueue(() => doExport(format)) }
    const drag = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault() }
    // Only intercept drops that contain openable documents; images etc. fall through to the editor's handleDrop.
    const drop = (e: DragEvent) => { const docs = Array.from(e.dataTransfer?.files ?? []).map(f => api.files.pathForFile(f)).filter(p => formatForPath(p)); if (!docs.length) return; e.preventDefault(); e.stopPropagation(); for (const path of docs) void enqueue(() => open(path)) }
    // Bubble-phase fallback: a file dropped outside the editor must never navigate the window.
    const dropFallback = (e: DragEvent) => { if (e.dataTransfer?.files.length) e.preventDefault() }
    const recover = async () => {
      const s = useDoc.getState(); if (disposed || recovering || !s.dirty) return
      recovering = true
      try { const { exportDocx } = await loadFileFormats(); const bytes = await exportDocx(s.state.doc); const now = useDoc.getState(); if (!disposed && now.dirty && now.generation === s.generation) await api.app.saveRecovery(bytes) } catch (e) { console.warn('AutoRecover:', e) } finally { recovering = false }
    }
    const interval = window.setInterval(() => { void recover() }, 120000)
    exportHandler = format => enqueue(() => doExport(format))
    window.addEventListener('quill:command', custom); window.addEventListener('quill:export', customExport)
    window.addEventListener('dragover', drag, true); window.addEventListener('drop', drop, true); window.addEventListener('drop', dropFallback)
    syncTitle()
    return () => { disposed = true; exportHandler = null; window.clearInterval(interval); offCommand(); offDirty(); offOpen(); offRecovery(); offDoc(); window.removeEventListener('quill:command', custom); window.removeEventListener('quill:export', customExport); window.removeEventListener('dragover', drag, true); window.removeEventListener('drop', drop, true); window.removeEventListener('drop', dropFallback) }
  }, [])
}

