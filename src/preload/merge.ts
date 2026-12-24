import { ipcRenderer } from 'electron'

export interface MergeFile { name: string; bytes: Uint8Array }
export interface MergeSourceInfo { name: string; sheet: string | null; kind: string; /** The file is no longer where it was. */ missing: boolean }
export interface PressJob { id: string; /** Document JSON. */ doc: string }

export const mergeApi = {
  /** Pick a recipient list in the system dialog. */
  chooseData: (): Promise<MergeFile | null> => ipcRenderer.invoke('merge:choose-data'),
  /** The list last used with the open document, on this computer. */
  remembered: (): Promise<MergeSourceInfo | null> => ipcRenderer.invoke('merge:remembered'),
  reconnect: (): Promise<MergeFile | null> => ipcRenderer.invoke('merge:reconnect'),
  /** Remember the chosen list for the open document (null forgets it). Does nothing until the document is saved. */
  remember: (info: { sheet: string | null; kind: string } | null): Promise<void> => ipcRenderer.invoke('merge:remember', info),
  saveList: (csv: string, suggestedName: string): Promise<string | null> => ipcRenderer.invoke('merge:save-list', csv, suggestedName),
  chooseFolder: (): Promise<string | null> => ipcRenderer.invoke('merge:choose-folder'),
  /** Write into the chosen folder. Existing files are kept; returns the name used. */
  write: (name: string, docx: Uint8Array): Promise<string> => ipcRenderer.invoke('merge:write', name, docx),
  writePdf: (name: string, doc: string): Promise<string> => ipcRenderer.invoke('merge:write-pdf', name, doc),
  openFolder: (): Promise<void> => ipcRenderer.invoke('merge:open-folder'),
  /** Print a document that is not on screen. False when the print dialog was cancelled. */
  print: (doc: string): Promise<boolean> => ipcRenderer.invoke('merge:print', doc),
  /** Close the hidden layout window. */
  end: (): Promise<void> => ipcRenderer.invoke('merge:end'),
  openDocument: (doc: string, title: string): Promise<void> => ipcRenderer.invoke('merge:open-document', doc, title),
  /** The merged document this new window was opened for, once. */
  takeDocument: (): Promise<{ doc: string; title: string } | null> => ipcRenderer.invoke('merge:take-document'),
  press: {
    onJob: (cb: (job: PressJob) => void): (() => void) => {
      const handler = (_e: Electron.IpcRendererEvent, job: PressJob) => cb(job)
      ipcRenderer.on('merge:press-job', handler)
      ipcRenderer.send('merge:press-ready')
      return () => ipcRenderer.removeListener('merge:press-job', handler)
    },
    done: (id: string, error?: string): void => ipcRenderer.send('merge:press-done', id, error)
  }
}
