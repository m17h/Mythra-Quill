/** File helpers: atomic writes, change stamps and readable error messages. */
import { basename, dirname, join } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { readFile, realpath, rename, stat, unlink, writeFile } from 'node:fs/promises'
import type { FileStamp } from '../../shared/files'

const code = (e: unknown): string => (e as NodeJS.ErrnoException | null)?.code ?? ''

/** Write beside the target, then swap it in, so an interrupted save never leaves half a file. */
export async function atomicWrite(path: string, data: Uint8Array | string): Promise<void> {
  // Saving through a link updates the file it points to instead of replacing the link.
  const target = await realpath(path).catch(() => path)
  const temp = join(dirname(target), `.${basename(target)}.${randomUUID()}.tmp`)
  try {
    await writeFile(temp, data, { flag: 'wx' })
    for (let attempt = 0; ; attempt++) {
      try { await rename(temp, target); break } catch (e) {
        // Virus scanners and sync tools hold a file for a moment; a program that has it open does not let go.
        if (attempt >= 5 || !['EPERM', 'EBUSY', 'EACCES'].includes(code(e))) throw e
        await new Promise(r => setTimeout(r, 60 * (attempt + 1)))
      }
    }
  } finally { await unlink(temp).catch(() => {}) }
}

/** What Save and Open failures mean, in words that say what to do. */
export function explain(error: unknown, path: string, action: 'open' | 'save'): Error {
  const name = basename(path)
  switch (code(error)) {
    case 'ENOENT': return new Error(action === 'open' ? `“${name}” was not found. It may have been moved, renamed or deleted.` : `The folder for “${name}” was not found. Use Save As to choose another place.`)
    case 'EBUSY': case 'EPERM': case 'EACCES': return new Error(action === 'open' ? `“${name}” can't be opened. You may not have permission, or another program is using it.` : `“${name}” can't be saved. It is read-only or open in another program. Close it there, or use Save As to save a copy.`)
    case 'ENOSPC': return new Error(`“${name}” can't be saved because the disk is full.`)
    case 'EISDIR': return new Error(`“${name}” is a folder.`)
    default: return error instanceof Error ? error : new Error(String(error))
  }
}

export const sha = (data: Uint8Array): string => createHash('sha256').update(data).digest('hex')
/** Identifies what is on disk: time and size as a quick check, the hash when those moved. */
export async function stampOf(path: string, data: Uint8Array): Promise<FileStamp> { const s = await stat(path); return { mtime: s.mtimeMs, size: s.size, hash: sha(data) } }
/** Whether the file still is what `stamp` describes. A deleted file counts as unchanged: there is nothing to lose. */
export async function unchanged(path: string, stamp: FileStamp): Promise<boolean> {
  let s
  try { s = await stat(path) } catch { return true }
  if (s.mtimeMs === stamp.mtime && s.size === stamp.size) return true
  return s.size === stamp.size && sha(await readFile(path)) === stamp.hash
}
