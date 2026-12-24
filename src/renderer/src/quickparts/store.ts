/**
 * Quick Parts and AutoText saved on this computer (IndexedDB). A copy in memory answers the ribbon and
 * F3 at once.
 */
import { create } from 'zustand'
import { newId } from '@core/model/document'
import { readBuildingBlock, type BuildingBlock } from '@core/proofing/buildingBlocks'
import { builtinBlocks } from './builtins'

const DB = 'mythra-quill', STORE = 'quickParts'
interface QuickPartsState { own: BuildingBlock[]; loaded: boolean }
export const useQuickParts = create<QuickPartsState>(() => ({ own: [], loaded: false }))

let opening: Promise<IDBDatabase> | null = null
const open = (): Promise<IDBDatabase> => opening ??= new Promise<IDBDatabase>((resolve, reject) => {
  const r = indexedDB.open(DB, 1)
  r.onupgradeneeded = () => { r.result.createObjectStore(STORE, { keyPath: 'id' }) }
  r.onsuccess = () => resolve(r.result)
  r.onerror = () => { opening = null; reject(r.error ?? new Error('Storage is not available.')) }
})
async function write(act: (store: IDBObjectStore) => void): Promise<void> {
  const db = await open()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite')
    act(tx.objectStore(STORE))
    tx.oncomplete = () => resolve()
    tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('The Quick Part could not be saved.'))
  })
}
let loading: Promise<void> | null = null
/** Read the saved blocks (once; other windows' changes are picked up on `reload`). */
export function loadQuickParts(reload = false): Promise<void> {
  if (reload) loading = null
  return loading ??= (async () => {
    try {
      const db = await open()
      const rows = await new Promise<unknown[]>((resolve, reject) => { const r = db.transaction(STORE).objectStore(STORE).getAll(); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error) })
      useQuickParts.setState({ own: rows.map(readBuildingBlock).filter(b => b !== null).sort(byName), loaded: true })
    } catch { loading = null; useQuickParts.setState({ loaded: true }) }
  })()
}
const byName = (a: BuildingBlock, b: BuildingBlock): number => a.category.localeCompare(b.category) || a.name.localeCompare(b.name)

/** Every block: the user's own, then the built-in ones they have not replaced by name. */
export function allQuickParts(own = useQuickParts.getState().own): BuildingBlock[] {
  const names = new Set(own.map(b => b.name.toLowerCase()))
  return [...own, ...builtinBlocks().filter(b => !names.has(b.name.toLowerCase()))]
}
export const findQuickPart = (name: string): BuildingBlock | undefined => allQuickParts().find(b => b.name.toLowerCase() === name.trim().toLowerCase())

/** Save a block; one of the user's own with the same name is replaced. */
export async function saveQuickPart(block: Omit<BuildingBlock, 'id' | 'modified'> & { id?: string }): Promise<BuildingBlock> {
  await loadQuickParts()
  const { own } = useQuickParts.getState()
  const old = own.find(b => b.id === block.id) ?? own.find(b => b.name.toLowerCase() === block.name.trim().toLowerCase())
  const next = readBuildingBlock({ ...block, id: old?.id ?? newId('qp'), modified: new Date().toISOString() })
  if (!next) throw new Error('That selection cannot be saved as a Quick Part.')
  await write(s => { s.put(next) })
  useQuickParts.setState({ own: [...own.filter(b => b.id !== next.id), next].sort(byName) })
  return next
}
export async function deleteQuickPart(id: string): Promise<void> {
  await write(s => { s.delete(id) })
  useQuickParts.setState(s => ({ own: s.own.filter(b => b.id !== id) }))
}

export const exportQuickParts = (blocks: BuildingBlock[]): string => JSON.stringify({ format: 'mythra-quill-quick-parts', version: 1, blocks: blocks.map(({ builtin: _b, ...b }) => b) }, null, 1)
/** Add the blocks of an exported file; ones with a name already in use are replaced. Returns how many were read. */
export async function importQuickParts(json: string): Promise<number> {
  let file: { format?: unknown; blocks?: unknown }
  try { file = JSON.parse(json) } catch { throw new Error('This is not a Quick Parts file.') }
  if (file?.format !== 'mythra-quill-quick-parts' || !Array.isArray(file.blocks)) throw new Error('This is not a Quick Parts file.')
  let count = 0
  for (const value of file.blocks) { const b = readBuildingBlock(value); if (b) { await saveQuickPart({ ...b, id: undefined }); count++ } }
  return count
}
