/** Facts about the open document's file that aren't part of the document: its password, disk stamp and origin. */
import { create } from 'zustand'
import './files.css'
import { useDoc } from '@renderer/state/doc'
import type { FileStamp, ProtectionToken } from '../../../shared/files'

export interface FileInfo {
  /** Stands for the password held by the main process; null when the document has none. */
  protection: ProtectionToken | null
  stamp: FileStamp | null
  /** The opened file had macros (which were left out). */
  macros: boolean
  /** Parts of the file on disk that are never written back, in words. */
  leftOut: string[]
  /** Formats whose losses the user has already accepted for this document. */
  accepted: string[]
  /** AutoSave stopped until the user saves: the file changed on disk or a save failed. */
  autosavePaused: boolean
}
const NONE: FileInfo = { protection: null, stamp: null, macros: false, leftOut: [], accepted: [], autosavePaused: false }
interface Store extends FileInfo { generation: number }
const useStore = create<Store>(() => ({ ...NONE, generation: -1 }))

/** The info belongs to one opened document; after New or Open it starts empty. */
export function fileInfo(): FileInfo { const s = useStore.getState(); return s.generation === useDoc.getState().generation ? s : NONE }
export function setFileInfo(patch: Partial<FileInfo>): void { useStore.setState({ ...fileInfo(), ...patch, generation: useDoc.getState().generation }) }
export function useFileInfo<T>(pick: (info: FileInfo) => T): T {
  const generation = useDoc(s => s.generation)
  return useStore(s => pick(s.generation === generation ? s : NONE))
}

/** File types Save writes back to; everything else opens as a new document. */
export const isNativePath = (path: string | null | undefined): path is string => !!path && /\.(docx|dotx|rtf|odt)$/i.test(path)

const KEY = 'quill.autosave'
const key = (path: string): string => window.api?.platform === 'linux' ? path : path.toLowerCase()
const readPaths = (): string[] => { try { const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]'); return Array.isArray(v) ? v.filter((p): p is string => typeof p === 'string') : [] } catch { return [] } }
/** AutoSave is a choice per file, off until switched on. */
export const useAutoSave = create<{ paths: string[]; set(path: string, on: boolean): void }>(set => ({
  paths: typeof localStorage === 'undefined' ? [] : readPaths(),
  set(path, on) {
    const others = readPaths().filter(p => p !== key(path)), paths = on ? [key(path), ...others].slice(0, 200) : others
    try { localStorage.setItem(KEY, JSON.stringify(paths)) } catch { /* storage full */ }
    set({ paths })
  }
}))
export const autoSaveOn = (path: string | null, paths = useAutoSave.getState().paths): boolean => isNativePath(path) && paths.includes(key(path))
