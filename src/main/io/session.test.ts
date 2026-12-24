import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest'
import { mkdtemp, readFile, writeFile, readdir, rm, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { EventEmitter } from 'node:events'
import type { BrowserWindow } from 'electron'
const mock = vi.hoisted(() => ({ root: '', invoke: new Map<string, (...args: any[]) => any>(), events: new Map<string, (...args: any[]) => any>(), windows: new Map<any, any>(), message: vi.fn(), saveDialog: vi.fn() }))
vi.mock('electron', () => ({
  app: { getPath: () => mock.root, addRecentDocument: vi.fn() },
  BrowserWindow: { fromWebContents: (sender: unknown) => mock.windows.get(sender) },
  dialog: { showMessageBox: mock.message, showSaveDialog: mock.saveDialog, showOpenDialog: vi.fn() },
  shell: { openPath: vi.fn(async () => ''), trashItem: vi.fn(async () => {}) },
  ipcMain: { handle: (channel: string, fn: (...args: any[]) => any) => mock.invoke.set(channel, fn), on: (channel: string, fn: (...args: any[]) => any) => mock.events.set(channel, fn) }
}))
import { attachSession, registerFileIpc, confirmDiscard, openInWindow, findRecoveries, restoreInWindow, loadRecentFiles, getRecentFiles } from './session'
import { registerDocumentIpc } from './documentIpc'
let id = 100
const windows: TestWindow[] = []
class TestWindow extends EventEmitter {
  id = ++id; destroyed = false
  webContents = { mainFrame: {}, isDestroyed: () => false, send: vi.fn(), printToPDF: vi.fn(async () => new Uint8Array([37, 80, 68, 70])), print: vi.fn((_opts: unknown, cb: (ok: boolean, reason: string) => void) => cb(true, '')), replaceMisspelling: vi.fn(), session: { addWordToSpellCheckerDictionary: vi.fn() } }
  setTitle = vi.fn(); setDocumentEdited = vi.fn(); setRepresentedFilename = vi.fn(); isDestroyed = () => this.destroyed; isMinimized = () => false; show = vi.fn(); focus = vi.fn(); restore = vi.fn()
  close = () => { const event = { preventDefault: vi.fn() }; this.emit('close', event); if (!event.preventDefault.mock.calls.length) { this.destroyed = true; this.emit('closed') } }
  event() { return { sender: this.webContents, senderFrame: this.webContents.mainFrame } }
  native() { return this as unknown as BrowserWindow }
}
const win = () => { const w = new TestWindow(); mock.windows.set(w.webContents, w); windows.push(w); attachSession(w.native()); return w }
const emit = (channel: string, w: TestWindow, ...args: unknown[]) => mock.events.get(channel)!(w.event(), ...args)
const call = (channel: string, w: TestWindow, ...args: unknown[]) => mock.invoke.get(channel)!(w.event(), ...args)
const settle = () => new Promise(r => setTimeout(r, 30))
beforeEach(async () => { mock.root = await mkdtemp(join(tmpdir(), 'quill-shell-')); mock.message.mockReset(); mock.saveDialog.mockReset(); mock.message.mockResolvedValue({ response: 2 }); registerFileIpc(() => win().native()); registerDocumentIpc(); await loadRecentFiles(() => {}) })
afterEach(async () => { for (const w of windows.splice(0)) { w.destroyed = true; w.emit('closed') } mock.windows.clear(); await settle(); await rm(mock.root, { recursive: true, force: true }) })
describe('native file/session protocol', () => {
  it('validates sender frame, absolute paths and file extensions', async () => { const w = win(); await expect(call('files:open', w, 'relative.docx')).rejects.toThrow(/absolute/); await expect(call('files:save', w, new Uint8Array(), join(mock.root, 'a.exe'))).rejects.toThrow(/Unsupported/); expect(() => mock.events.get('app:close')!({ sender: w.webContents, senderFrame: {} })).toThrow(/Untrusted/); await expect(mock.invoke.get('files:open')!({ sender: {}, senderFrame: {} }, join(mock.root, 'a.docx'))).rejects.toThrow(/Untrusted/) })
  it('writes atomically, cleans temp files and updates recents only after success', async () => { const w = win(), path = join(mock.root, 'a.docx'); await writeFile(path, 'old'); expect(await call('files:save', w, new Uint8Array([1, 2, 3]), path)).toMatchObject({ status: 'saved', path }); expect([...await readFile(path)]).toEqual([1, 2, 3]); expect((await readdir(mock.root)).filter(x => x.endsWith('.tmp'))).toEqual([]); expect(getRecentFiles()[0]).toBe(path) })
  it('buffers OS opens until the renderer has subscribed', () => { const w = win(), path = join(mock.root, 'x.docx'); openInWindow(w.native(), path); expect(w.webContents.send).not.toHaveBeenCalled(); emit('app:files-ready', w); expect(w.webContents.send).toHaveBeenCalledWith('app:open-file', path) })
  it('never closes after cancelled save, or when edits remained dirty during saving', async () => {
    const w = win(); emit('app:files-ready', w); emit('app:document-state', w, { path: null, dirty: true }); mock.message.mockResolvedValue({ response: 0 })
    w.webContents.send.mockImplementation((channel: string, q: any) => { if (channel === 'app:dirty-query') queueMicrotask(() => emit('app:dirty-response', w, q.id, q.action === 'query' ? { dirty: true } : { dirty: true, saved: false })) })
    expect(await confirmDiscard(w.native())).toBe(false)
    w.webContents.send.mockImplementation((channel: string, q: any) => { if (channel === 'app:dirty-query') queueMicrotask(() => emit('app:dirty-response', w, q.id, q.action === 'query' ? { dirty: true } : { dirty: true, saved: true })) })
    expect(await confirmDiscard(w.native())).toBe(false)
  })
  it('accepts Save only when the renderer confirms the saved version is clean', async () => { const w = win(); emit('app:files-ready', w); mock.message.mockResolvedValue({ response: 0 }); w.webContents.send.mockImplementation((channel: string, q: any) => { if (channel === 'app:dirty-query') queueMicrotask(() => emit('app:dirty-response', w, q.id, q.action === 'query' ? { dirty: true } : { dirty: false, saved: true })) }); expect(await confirmDiscard(w.native())).toBe(true) })
  it('stores recovery atomically only while dirty, then removes it on save', async () => { const w = win(), path = join(mock.root, 'recovery', `${w.id}.docx`); emit('app:document-state', w, { path: null, dirty: true }); await call('app:save-recovery', w, new Uint8Array([4, 5])); expect([...await readFile(path)]).toEqual([4, 5]); emit('app:document-state', w, { path: null, dirty: false }); await call('app:save-recovery', w, new Uint8Array([8])); await settle(); await expect(readFile(path)).rejects.toThrow() })
  it('offers startup recoveries and delivers restores separately from ordinary opens', async () => { const dir = join(mock.root, 'recovery'); await mkdir(dir); await writeFile(join(dir, '1.docx'), '{\\rtf1 x}'); mock.message.mockResolvedValue({ response: 0 }); const files = await findRecoveries(); expect(files).toHaveLength(1); expect(files[0]).toContain('restore-'); const w = win(); restoreInWindow(w.native(), files[0]); emit('app:files-ready', w); expect(w.webContents.send).toHaveBeenCalledWith('app:restore-recovery', files[0]); expect((await call('files:open', w, files[0])).bytes).toBeInstanceOf(Uint8Array); expect(getRecentFiles()).not.toContain(files[0]) })
  it('exports source lists as BibTeX and RIS, only under their own extension', async () => {
    const w = win(), save = (name: string) => mock.saveDialog.mockResolvedValue({ canceled: false, filePath: join(mock.root, name) })
    save('a.bib'); expect(await call('files:export', w, 'bib', '@book{x}')).toBe(join(mock.root, 'a.bib')); expect(await readFile(join(mock.root, 'a.bib'), 'utf8')).toBe('@book{x}')
    save('b'); expect(await call('files:export', w, 'ris', 'TY  - BOOK')).toBe(join(mock.root, 'b.ris'))
    save('c.exe'); expect(await call('files:export', w, 'bib', 'x')).toBe(join(mock.root, 'c.exe.bib'))
  })
  it('uses print CSS page size and background for PDF output', async () => { const w = win(), path = join(mock.root, 'out.pdf'); mock.saveDialog.mockResolvedValue({ canceled: false, filePath: path }); expect(await call('files:choose-pdf', w)).toBe(path); expect(await call('files:write-pdf', w, path, { pages: '1-2, 4' }, 9)).toBe(path); expect(w.webContents.printToPDF).toHaveBeenCalledWith(expect.objectContaining({ preferCSSPageSize: true, printBackground: true, pageRanges: '1-2,4', generateTaggedPDF: true, generateDocumentOutline: true })); expect([...await readFile(path)]).toEqual([37, 80, 68, 70]) })
  it('forwards spelling replacements and validates dictionary additions', () => { const w = win(); emit('app:replace-misspelling', w, 'correct'); emit('app:add-to-dictionary', w, 'Quill'); emit('app:add-to-dictionary', w, 'bad\nword'); expect(w.webContents.replaceMisspelling).toHaveBeenCalledWith('correct'); expect(w.webContents.session.addWordToSpellCheckerDictionary).toHaveBeenCalledTimes(1) })
  it('does not treat an unresponsive renderer as permission to discard', async () => { const w = win(); emit('app:files-ready', w); vi.useFakeTimers(); try { const result = confirmDiscard(w.native()); await vi.advanceTimersByTimeAsync(120000); expect(await result).toBe(false); expect(mock.message).toHaveBeenCalledWith(w, expect.objectContaining({ message: 'Mythra Quill could not check for unsaved changes.' })) } finally { vi.useRealTimers() } })
})
