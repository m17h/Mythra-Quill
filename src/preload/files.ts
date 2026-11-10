import { ipcRenderer, webUtils } from 'electron'

export const filesApi = {
  chooseExportFormat: (): Promise<'pdf' | 'docx' | 'md' | 'html' | 'txt' | null> => ipcRenderer.invoke('files:choose-export-format'),
  openDialog: (): Promise<string | null> => ipcRenderer.invoke('files:open-dialog'),
  read: (path: string): Promise<Uint8Array> => ipcRenderer.invoke('files:read', path),
  save: (bytes: Uint8Array, path?: string): Promise<string | null> => ipcRenderer.invoke('files:save', bytes, path),
  saveAsDialog: (suggestedPath?: string): Promise<string | null> => ipcRenderer.invoke('files:save-as-dialog', suggestedPath),
  /** kind: 'docx' | 'txt' | 'md' | 'html'. Writes a copy; the document path is unchanged. */
  export: (kind: string, data: Uint8Array | string, suggestedPath?: string): Promise<string | null> => ipcRenderer.invoke('files:export', kind, data, suggestedPath),
  /** Prints the current window (print CSS applies) to a PDF chosen by the user. */
  exportPdf: (suggestedPath?: string): Promise<string | null> => ipcRenderer.invoke('files:export-pdf', suggestedPath),
  recent: (): Promise<string[]> => ipcRenderer.invoke('files:recent'),
  /** Electron no longer exposes File.path. webUtils is the supported drag/drop bridge. */
  pathForFile: (file: File): string => webUtils.getPathForFile(file)
}

