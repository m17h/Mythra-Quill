import { ipcRenderer, webUtils } from 'electron'
import type { OpenResult, PdfOptions, ProtectionToken, SaveFormat, SaveOptions, SaveResult, UserTemplate, VersionInfo } from '../shared/files'

export const filesApi = {
  openDialog: (): Promise<string | null> => ipcRenderer.invoke('files:open-dialog'),
  /** Reads a file: real type, decrypted when a password is given. Asks for one with status 'password'. */
  open: (path: string, password?: string): Promise<OpenResult> => ipcRenderer.invoke('files:open', path, password),
  recent: (): Promise<string[]> => ipcRenderer.invoke('files:recent'),
  saveAsDialog: (suggestedPath?: string, format?: SaveFormat): Promise<string | null> => ipcRenderer.invoke('files:save-as-dialog', suggestedPath, format),
  /** Writes the document; 'changed' means another program changed the file since `expected`, and nothing was written. */
  save: (bytes: Uint8Array, path: string, options?: SaveOptions): Promise<SaveResult> => ipcRenderer.invoke('files:save', bytes, path, options),
  /** kind: docx, dotx, rtf, odt, epub, html, md or txt. Writes a copy; the document path is unchanged. */
  export: (kind: string, data: Uint8Array | string, suggestedPath?: string, protection?: ProtectionToken | null): Promise<string | null> => ipcRenderer.invoke('files:export', kind, data, suggestedPath, protection),
  choosePdf: (suggestedPath?: string): Promise<string | null> => ipcRenderer.invoke('files:choose-pdf', suggestedPath),
  /** Prints the current window (print CSS applies) to a PDF. */
  writePdf: (path: string, options?: PdfOptions, pageCount?: number): Promise<string> => ipcRenderer.invoke('files:write-pdf', path, options, pageCount),
  /** Hands the password to the main process and returns a token for later saves. */
  setPassword: (password: string): Promise<ProtectionToken> => ipcRenderer.invoke('files:set-password', password),
  versions: (path: string): Promise<VersionInfo[]> => ipcRenderer.invoke('files:versions', path),
  readVersion: (path: string, id: string, protection?: ProtectionToken | null, password?: string): Promise<OpenResult> => ipcRenderer.invoke('files:version-read', path, id, protection, password),
  addVersion: (path: string, docx: Uint8Array, protection?: ProtectionToken | null, kind?: 'before'): Promise<boolean> => ipcRenderer.invoke('files:version-add', path, docx, protection, kind),
  /** Deletes one version, or all of them. */
  removeVersion: (path: string, id?: string): Promise<void> => ipcRenderer.invoke('files:version-remove', path, id),
  templates: (): Promise<UserTemplate[]> => ipcRenderer.invoke('files:templates'),
  /** Null when a template of that name exists and `replace` is not set. */
  saveTemplate: (name: string, dotx: Uint8Array, replace?: boolean, protection?: ProtectionToken | null): Promise<string | null> => ipcRenderer.invoke('files:template-save', name, dotx, replace, protection),
  removeTemplate: (path: string): Promise<void> => ipcRenderer.invoke('files:template-remove', path),
  openTemplatesFolder: (): Promise<void> => ipcRenderer.invoke('files:templates-folder'),
  /** Electron no longer exposes File.path. webUtils is the supported drag/drop bridge. */
  pathForFile: (file: File): string => webUtils.getPathForFile(file)
}
