/** Renderer file actions. One serialized queue; dirty-save requests deliberately bypass it. */
import { useEffect } from 'react'
import { extensionOf, formatForPath, isForeignPath } from '@core/io/paths'
import { documentTitle, useDoc } from '@renderer/state/doc'
import { toast, useUi } from '@renderer/state/ui'
import { commitControls } from '@renderer/editor/nodeviews/controlView'
import type { AppCommand } from '../../../shared/appCommands'
import type { PdfOptions, SaveFormat } from '../../../shared/files'
import { askMessage, tell } from './ask'
import { docxBytes, EXPORT_FORMATS, formatBytes, lostIn, type ExportFormat } from './formats'
import { autoSaveOn, fileInfo, isNativePath, setFileInfo, useAutoSave } from './fileInfo'
import { importOpened, placeOf, readWithPassword } from './openFile'
import { exportPdf, printDocument } from './pdf'
export { loadFileFormats, type ExportFormat } from './formats'

const isFormat = (v: unknown): v is ExportFormat => typeof v === 'string' && (EXPORT_FORMATS as readonly string[]).includes(v)
const FORMAT_NAMES: Record<string, string> = { rtf: 'Rich Text Format', odt: 'OpenDocument Text' }
export interface SaveRequest { saveAs?: boolean; format?: SaveFormat; auto?: boolean; suggested?: string }

/** Ribbon/backstage entry points; installed by the single mounted useFileCommands hook. */
let handlers: { export(format: ExportFormat): Promise<void>; save(request?: SaveRequest): Promise<boolean>; pdf(options: PdfOptions): Promise<void> } | null = null
export async function exportAs(format: ExportFormat): Promise<void> { if (handlers) await handlers.export(format) }
export async function savePdf(options: PdfOptions): Promise<void> { if (handlers) await handlers.pdf(options) }
/** Save now; asks for a place when there is none. Resolves to whether everything is on disk. */
export async function saveDocument(request?: SaveRequest): Promise<boolean> { return handlers ? handlers.save(request) : false }

/** AutoSave waits this long after the last edit; slow documents wait longer, and steady typing saves once a minute. */
const AUTO_DELAY = 2000, AUTO_LIMIT = 60000

export function useFileCommands(): void {
  useEffect(() => {
    const api = window.api
    if (!api?.files || !api?.app) return
    let disposed = false, queue = Promise.resolve(), saving: Promise<boolean> | null = null, recovering = false
    const report = (error: unknown) => {
      const message = (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']*': (?:\w*Error: )?/, '')
      console.error('Mythra Quill file operation:', message); void api.app.showError(message).catch(() => {})
    }
    let shownTitle = ''
    // Runs for every transaction: only tell the main process when the title bar changes.
    const syncTitle = () => {
      const s = useDoc.getState(), title = { path: s.filePath, dirty: s.dirty, title: documentTitle(s) }, key = JSON.stringify(title)
      if (key !== shownTitle) { shownTitle = key; api.app.setTitle(title) }
    }

    // ----- save -----
    /** Things to settle before writing `format`; null means don't save. Nothing about the document changes until the file is written. */
    const agree = async (format: string): Promise<{ dropPassword: boolean } | null> => {
      const dropPassword = Boolean(FORMAT_NAMES[format] && fileInfo().protection)
      if (!FORMAT_NAMES[format]) return { dropPassword }
      if (dropPassword) {
        if (await askMessage('Password Protection', `${FORMAT_NAMES[format]} files can't have a password. Save this one without it?`, ['Save Without Password', 'Cancel']) !== 'Save Without Password') return null
      }
      const lost = fileInfo().accepted.includes(format) ? [] : lostIn(useDoc.getState().state.doc, format)
      if (lost.length) {
        const answer = await askMessage('Some Formatting Will Change', `${FORMAT_NAMES[format]} can't keep everything in this document: ${lost.join('; ')}. A Word document keeps all of it.`, ['Save as Word Document', `Save as .${format}`, 'Cancel'])
        if (answer === 'Save as Word Document') { followUp = { saveAs: true, format: 'docx' }; return null }
        if (answer !== `Save as .${format}`) return null
      }
      setFileInfo({ accepted: [...fileInfo().accepted, format] })
      return { dropPassword }
    }
    let followUp: SaveRequest | null = null
    const writeOnce = async ({ saveAs = false, format, auto = false, suggested }: SaveRequest, overwrite = false): Promise<boolean> => {
      commitControls()
      const initial = useDoc.getState(), generation = initial.generation, same = () => !disposed && useDoc.getState().generation === generation
      let path = isNativePath(initial.filePath) && !saveAs ? initial.filePath : undefined
      if (!path) { if (auto) return false; path = await api.files.saveAsDialog(suggested ?? initial.filePath ?? initial.untitledName, format) ?? undefined }
      if (!path || !same()) return false
      const type = extensionOf(path) as SaveFormat
      const agreed = await agree(type)
      if (!agreed) { const next = followUp; followUp = null; return next ? writeOnce(next) : false }
      if (!same()) return false
      const before = useDoc.getState(), metadata = before.state.doc.attrs.metadata ?? {}
      before.dispatch(before.state.tr.setDocAttribute('metadata', { ...metadata, modified: new Date().toISOString(), lastModifiedBy: metadata.author || metadata.lastModifiedBy || 'Mythra Quill', revision: (Number(metadata.revision) || 0) + 1 }).setMeta('addToHistory', false).setMeta('quill:origin', 'system'))
      const snapshot = useDoc.getState(), version = snapshot.version
      const bytes = await formatBytes(snapshot.state.doc, type) as Uint8Array
      const info = fileInfo(), result = await api.files.save(bytes, path, { protection: agreed.dropPassword ? null : info.protection, expected: overwrite || path !== initial.filePath ? null : info.stamp, auto })
      if (disposed) return false
      if (result.status === 'changed') return same() ? resolveConflict(path, auto) : false
      if (!same()) return false
      const current = useDoc.getState()
      if (current.version === version) current.markSaved(result.path)
      else useDoc.setState({ filePath: result.path, dirty: true })
      setFileInfo({ stamp: result.stamp, autosavePaused: false, leftOut: [], ...(agreed.dropPassword && fileInfo().protection === info.protection ? { protection: null } : {}) })
      syncTitle(); return !useDoc.getState().dirty
    }
    /** Another program saved the file meanwhile. Nothing is overwritten without the user saying so. */
    const resolveConflict = async (path: string, auto: boolean): Promise<boolean> => {
      setFileInfo({ autosavePaused: true })
      const name = path.split(/[\\/]/).at(-1) ?? path
      const answer = await askMessage('This File Has Changed', `“${name}” was changed by another program after you opened it here. Save your version as a copy, overwrite the file (its current contents stay in Version History), or reload the file and lose your unsaved changes here.`, ['Save a Copy', 'Overwrite', 'Reload', 'Cancel'])
      if (answer === 'Save a Copy') return writeOnce({ saveAs: true, suggested: path.replace(/(\.[^.\\/]+)$/, ' - Copy$1') })
      if (answer === 'Overwrite') return writeOnce({ auto }, true)
      if (answer === 'Reload') {
        // The version being given up is still kept in the file's history.
        await api.files.addVersion(path, await docxBytes(useDoc.getState().state.doc), fileInfo().protection, 'before').catch(() => {})
        await load(path, { confirm: false })
        return false
      }
      if (auto) toast('AutoSave is paused until you save this document.', 6000)
      return false
    }
    const save = (request: SaveRequest = {}): Promise<boolean> => {
      if (saving) {
        const running = saving
        // Another plain save is already covered; anything else waits its turn.
        if (request.auto) return running
        return running.catch(() => false).then(() => save(request))
      }
      const run = writeOnce(request).finally(() => { if (saving === run) saving = null })
      saving = run
      return run
    }

    // ----- open -----
    const load = async (path: string, { recovery = false, confirm = true } = {}): Promise<void> => {
      const file = await readWithPassword(password => api.files.open(path, password))
      if (!file || disposed) return
      const doc = await importOpened(file)
      if (confirm && !await api.app.confirmReplace() || disposed) return
      const place = placeOf(file, recovery)
      useDoc.getState().setDocument(doc, place.path)
      if (place.name || place.dirty) useDoc.setState({ ...(place.name ? { untitledName: place.name } : {}), ...(place.dirty ? { dirty: true } : {}) })
      setFileInfo({ protection: file.protection, stamp: place.path ? file.stamp : null, macros: file.macros, leftOut: [...(file.customXml ? ['custom XML data'] : []), ...(file.macros ? ['macros'] : [])] })
      syncTitle()
      if (recovery) api.app.recovered(path)
      if (file.macros) tell('Macros Are Not Included', 'This file contains macros. Mythra Quill never runs macros and doesn’t keep them, so its contents opened as a new document. The original file is unchanged; a copy you save here won’t contain the macros.')
    }
    const open = async (path?: string, recovery = false) => {
      path ??= await api.files.openDialog() ?? undefined
      if (path) await load(path, { recovery })
    }

    // ----- export -----
    const doPdf = async (options: PdfOptions) => { const path = await exportPdf(options); if (path && !options.open) toast('PDF saved.') }
    const doExport = async (format: ExportFormat): Promise<void> => {
      if (!isFormat(format)) throw new Error('Unsupported export type.')
      commitControls()
      if (format === 'pdf') return doPdf({})
      const s = useDoc.getState(), info = fileInfo()
      const path = await api.files.export(format, await formatBytes(s.state.doc, format, documentTitle(s)), s.filePath ?? s.untitledName, info.protection)
      if (path) toast(`Saved ${path.split(/[\\/]/).at(-1)}`)
    }

    const enqueue = (work: () => Promise<unknown>): Promise<void> => { queue = queue.then(async () => { if (!disposed) await work() }).catch(report); return queue }
    const dialog = useUi.getState().openDialog
    const run = async (id: AppCommand, arg?: unknown) => {
      switch (id) {
        case 'file.new': await api.app.newWindow(); break
        case 'file.open': await open(typeof arg === 'string' ? arg : undefined); break
        case 'file.save': await save(); break
        case 'file.saveAs': await save({ saveAs: true, format: typeof arg === 'string' ? arg as SaveFormat : undefined }); break
        case 'file.close': api.app.close(); break
        case 'file.print': await printDocument(); break
        case 'file.exportPdf': if (arg && typeof arg === 'object') await doPdf(arg as PdfOptions); else dialog({ type: 'exportPdf' }); break
        case 'file.export': if (isFormat(arg)) await doExport(arg); else useUi.getState().set({ backstage: 'export' }); break
        case 'file.saveAsTemplate': dialog({ type: 'saveTemplate' }); break
        case 'file.encrypt': dialog({ type: 'encrypt' }); break
        case 'file.inspect': dialog({ type: 'inspect' }); break
        case 'file.versionHistory': dialog({ type: 'versionHistory' }); break
        case 'file.autoSave': await toggleAutoSave(); break
        // Page Setup/Properties are dialogs handled by chrome, not shell operations.
      }
    }
    const command = (id: AppCommand, arg?: unknown) => { if (typeof id === 'string' && id.startsWith('file.')) void enqueue(() => run(id, arg)) }

    // ----- AutoSave -----
    let timer = 0, waitingSince = 0, cost = 0, seen = useDoc.getState().version
    const autoReady = () => { const s = useDoc.getState(); return !disposed && s.dirty && autoSaveOn(s.filePath) && !fileInfo().autosavePaused }
    const autoSave = async () => {
      window.clearTimeout(timer); timer = 0; waitingSince = 0
      if (!autoReady() || saving) { if (saving) schedule(); return }
      const start = performance.now()
      try { await save({ auto: true }); cost = performance.now() - start } catch (e) { setFileInfo({ autosavePaused: true }); report(e) }
    }
    const schedule = () => {
      if (!autoReady()) return
      const now = Date.now(); waitingSince ||= now
      window.clearTimeout(timer)
      timer = window.setTimeout(() => { void autoSave() }, Math.max(0, Math.min(Math.max(AUTO_DELAY, cost * 10), waitingSince + AUTO_LIMIT - now)))
    }
    const toggleAutoSave = async () => {
      if (!isNativePath(useDoc.getState().filePath) && !await save()) return
      const path = useDoc.getState().filePath; if (!path) return
      const on = !autoSaveOn(path)
      useAutoSave.getState().set(path, on)
      if (on) { setFileInfo({ autosavePaused: false }); await autoSave() }
    }
    const onBlur = () => { if (timer) void autoSave() }

    const offCommand = api.app.onCommand(command)
    const offDirty = api.app.onDirtyQuery(q => {
      if (q.action === 'query') commitControls()
      const answer = (saved?: boolean) => api.app.respondDirtyQuery(q.id, { dirty: useDoc.getState().dirty, ...(saved === undefined ? {} : { saved }) })
      // With AutoSave on, closing writes the last edits instead of asking about them.
      if (q.action === 'query') { if (autoReady()) void save({ auto: true }).catch(() => {}).then(() => answer()); else answer() }
      else void save().then(answer).catch(e => { report(e); api.app.respondDirtyQuery(q.id, { dirty: true, saved: false }) })
    })
    const offOpen = api.app.onOpenFile(path => { void enqueue(() => open(path)) })
    const offRecovery = api.app.onRecovery(path => { void enqueue(() => open(path, true)) })
    const offDoc = useDoc.subscribe(() => { syncTitle(); const v = useDoc.getState().version; if (v !== seen) { seen = v; schedule() } })
    const custom = (e: Event) => { const detail = (e as CustomEvent<AppCommand | { id: AppCommand; arg?: unknown }>).detail; if (typeof detail === 'string') command(detail); else if (detail && typeof detail.id === 'string') command(detail.id, detail.arg) }
    const customExport = (e: Event) => { const format = (e as CustomEvent<ExportFormat>).detail; if (isFormat(format)) void enqueue(() => doExport(format)) }
    const drag = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault() }
    // Only intercept drops that contain openable documents; images etc. fall through to the editor's handleDrop.
    const drop = (e: DragEvent) => { const docs = Array.from(e.dataTransfer?.files ?? []).map(f => api.files.pathForFile(f)).filter(p => formatForPath(p) || isForeignPath(p)); if (!docs.length) return; e.preventDefault(); e.stopPropagation(); for (const path of docs) void enqueue(() => open(path)) }
    // Bubble-phase fallback: a file dropped outside the editor must never navigate the window.
    const dropFallback = (e: DragEvent) => { if (e.dataTransfer?.files.length) e.preventDefault() }
    const recover = async () => {
      const s = useDoc.getState(); if (disposed || recovering || !s.dirty) return
      recovering = true
      try {
        const bytes = await docxBytes(s.state.doc), now = useDoc.getState()
        if (!disposed && now.dirty && now.generation === s.generation) {
          await api.app.saveRecovery(bytes, fileInfo().protection)
          // The same copy goes to version history; the main process keeps one every ten minutes.
          if (isNativePath(now.filePath)) await api.files.addVersion(now.filePath, bytes, fileInfo().protection)
        }
      } catch (e) { console.warn('AutoRecover:', e) } finally { recovering = false }
    }
    const interval = window.setInterval(() => { void recover() }, 120000)
    handlers = { export: format => enqueue(() => doExport(format)), pdf: options => enqueue(() => doPdf(options)), save: request => save(request).catch(e => { report(e); return false }) }
    window.addEventListener('quill:command', custom); window.addEventListener('quill:export', customExport)
    window.addEventListener('dragover', drag, true); window.addEventListener('drop', drop, true); window.addEventListener('drop', dropFallback)
    window.addEventListener('blur', onBlur)
    syncTitle()
    return () => { disposed = true; handlers = null; window.clearInterval(interval); window.clearTimeout(timer); offCommand(); offDirty(); offOpen(); offRecovery(); offDoc(); window.removeEventListener('quill:command', custom); window.removeEventListener('quill:export', customExport); window.removeEventListener('dragover', drag, true); window.removeEventListener('drop', drop, true); window.removeEventListener('drop', dropFallback); window.removeEventListener('blur', onBlur) }
  }, [])
}
