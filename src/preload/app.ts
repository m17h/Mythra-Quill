import { ipcRenderer, webFrame } from 'electron'
import type { AppCommand } from '../shared/appCommands'

export interface ContextMenuInfo { misspelledWord: string; suggestions: string[]; x: number; y: number; isEditable: boolean; selectionText: string }
export interface DirtyQuery { id: string; action: 'query' | 'save' }
export interface DirtyResponse { dirty: boolean; saved?: boolean }
export interface DocumentState { path: string | null; dirty: boolean; title?: string }

function listen<T>(channel: string, cb: (value: T) => void): () => void {
  const handler = (_event: Electron.IpcRendererEvent, value: T) => cb(value)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}
export const appApi = {
  onContextMenu: (cb: (info: ContextMenuInfo) => void): (() => void) => listen('app:context-menu', cb),
  replaceMisspelling: (word: string): void => ipcRenderer.send('app:replace-misspelling', word),
  addToDictionary: (word: string): void => ipcRenderer.send('app:add-to-dictionary', word),
  /** Languages the system spelling checker should use (documents that are not in English). */
  setSpellLanguages: (languages: string[]): void => ipcRenderer.send('app:set-spell-languages', languages),
  spell: { isMisspelled: (word: string): boolean => webFrame.isWordMisspelled(word), suggestions: (word: string): string[] => webFrame.getWordSuggestions(word) },
  saveRecovery: (bytes: Uint8Array, protection?: string | null): Promise<void> => ipcRenderer.invoke('app:save-recovery', bytes, protection),
  /** The recovery copy at this path is open now, so main may delete it once the document is saved or closed. */
  recovered: (path: string): void => ipcRenderer.send('app:recovered', path),
  onRecovery: (cb: (path: string) => void): (() => void) => listen('app:restore-recovery', cb),
  onCommand: (cb: (command: AppCommand) => void): (() => void) => listen('app:command', cb),
  setTitle: (state: DocumentState): void => ipcRenderer.send('app:document-state', state),
  onDirtyQuery: (cb: (query: DirtyQuery) => void): (() => void) => listen('app:dirty-query', cb),
  respondDirtyQuery: (id: string, response: DirtyResponse): void => ipcRenderer.send('app:dirty-response', id, response),
  onOpenFile: (cb: (path: string) => void): (() => void) => {
    const off = listen('app:open-file', cb)
    ipcRenderer.send('app:files-ready')
    return off
  },
  confirmReplace: (): Promise<boolean> => ipcRenderer.invoke('app:confirm-replace'),
  newWindow: (): Promise<void> => ipcRenderer.invoke('app:new-window'),
  /** Open a document made by the app as a new, unsaved document in its own window. */
  openResult: (bytes: Uint8Array, info: string, protection: string | null = null): Promise<void> => ipcRenderer.invoke('app:open-result', bytes, info, protection),
  resultInfo: (): Promise<string | null> => ipcRenderer.invoke('app:result-info'),
  documents: (): Promise<{ open: string[]; recent: string[] }> => ipcRenderer.invoke('app:documents'),
  close: (): void => ipcRenderer.send('app:close'),
  print: (): Promise<void> => ipcRenderer.invoke('app:print'),
  showError: (message: string): Promise<void> => ipcRenderer.invoke('app:show-error', message),
  version: (): Promise<string> => ipcRenderer.invoke('app:version'),
  /** Checks GitHub for a newer Mythra Quill; main shows the result (or the restart prompt) itself. */
  checkForUpdates: (): Promise<void> => ipcRenderer.invoke('app:check-updates'),
  /** Read the system clipboard via main (renderer clipboard-read permission is denied). */
  readClipboard: (): Promise<{ html?: string; text?: string; rtf?: string; image: string | null }> => ipcRenderer.invoke('app:read-clipboard')
}

