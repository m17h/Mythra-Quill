/** Types shared by the file handlers in the main process, the preload bridge and the renderer. */
import type { ImportFormat } from '../core/io/paths'

/** What the file looked like when it was last read or written, to notice changes by other programs. */
export interface FileStamp { mtime: number; size: number; hash: string }
/** An opaque name for a password the main process holds. The password itself never comes back to the page. */
export type ProtectionToken = string
export type OpenResult =
  | { status: 'ok'; path: string; bytes: Uint8Array; format: ImportFormat; stamp: FileStamp | null; protection: ProtectionToken | null; macros: boolean; customXml: boolean }
  | { status: 'password'; name: string; wrong: boolean }
  | { status: 'unsupported'; message: string }
export type SaveResult = { status: 'saved'; path: string; stamp: FileStamp } | { status: 'changed' }
export interface SaveOptions { protection?: ProtectionToken | null; expected?: FileStamp | null; auto?: boolean }
export type SaveFormat = 'docx' | 'dotx' | 'rtf' | 'odt'
export interface VersionInfo { id: string; at: number; kind: 'original' | 'save' | 'auto' | 'before'; size: number; format: string; protected: boolean }
export interface UserTemplate { path: string; name: string; modified: number; size: number }
export interface PdfOptions {
  title?: string
  /** "1-3, 5"; empty for the whole document. */
  pages?: string
  tagged?: boolean
  bookmarks?: boolean
  open?: boolean
  info?: { title: string; author: string; subject: string; keywords: string }
}
