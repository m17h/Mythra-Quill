/**
 * Version history: earlier copies of each saved file, kept in the app's own data folder and keyed by
 * the file's path. Identical contents are stored once, and old copies go when a file has too many, too
 * large or too old ones. Copies of password-protected documents are stored encrypted with that password.
 */
import { join, resolve } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { gunzip, gzip } from 'node:zlib'
import { promisify } from 'node:util'
import { mkdir, readFile, readdir, rm, stat, unlink } from 'node:fs/promises'
import { atomicWrite, sha } from './disk'
import { containerKind, type Protection } from './encryption'
import { zipEntries } from './zipInfo'
import type { VersionInfo } from '../../shared/files'

const zip = promisify(gzip), unzip = promisify(gunzip)
/** original: the file before the first change here · save: Save · auto: while editing · before: replaced by a save, or written by another program. */
export type VersionKind = VersionInfo['kind']
interface Entry extends VersionInfo { key: string; packed: boolean }
interface Index { path: string; versions: Entry[] }

export const LIMITS = { count: 60, bytes: 150 * 1024 * 1024, days: 90, total: 1024 * 1024 * 1024 }
const DAY = 86400000

/** Same contents, same key: ignores the zip's dates and the properties part, which change on every save. */
export function contentKey(bytes: Uint8Array): string {
  const entries = zipEntries(bytes)
  if (!entries) return sha(bytes)
  const hash = createHash('sha256')
  for (const e of entries) if (!/^(docProps\/|meta\.xml$)/.test(e.name)) hash.update(`${e.name}\0${e.crc}\0${e.size}\n`)
  return hash.digest('hex')
}

export class VersionStore {
  private readonly queues = new Map<string, Promise<unknown>>()
  /** Last stored contents of protected files. Kept in memory only: a stored hash could confirm a guess. */
  private readonly lastProtected = new Map<string, string>()
  constructor(private readonly root: string) {}

  folder(path: string): string {
    const full = resolve(path), name = process.platform === 'linux' ? full : full.toLowerCase()
    return join(this.root, createHash('sha256').update(name.normalize('NFC')).digest('hex').slice(0, 24))
  }
  private async index(path: string): Promise<Index> {
    try { const data = JSON.parse(await readFile(join(this.folder(path), 'index.json'), 'utf8')) as Index; if (Array.isArray(data.versions)) return data } catch { /* none yet */ }
    return { path: resolve(path), versions: [] }
  }
  private writeIndex(path: string, index: Index): Promise<void> { return atomicWrite(join(this.folder(path), 'index.json'), JSON.stringify(index)) }
  private file(path: string, id: string): string { if (!/^[\w-]+$/.test(id)) throw new Error('Unknown version'); return join(this.folder(path), id + '.bin') }
  /** One change at a time per file. */
  private queue<T>(path: string, work: () => Promise<T>): Promise<T> {
    const key = this.folder(path), next = (this.queues.get(key) ?? Promise.resolve()).catch(() => {}).then(work)
    this.queues.set(key, next); void next.finally(() => { if (this.queues.get(key) === next) this.queues.delete(key) }).catch(() => {})
    return next
  }

  async list(path: string): Promise<VersionInfo[]> {
    return (await this.index(path)).versions.map(({ id, at, kind, size, format, protected: p }) => ({ id, at, kind, size, format, protected: p })).sort((a, b) => b.at - a.at)
  }
  async latest(path: string): Promise<number> { return Math.max(0, ...(await this.index(path)).versions.map(v => v.at)) }

  /** Store a copy unless the newest one already has the same contents. Resolves to whether it was stored. */
  add(path: string, plain: Uint8Array, kind: VersionKind, format: string, protection: Protection | null, now = Date.now()): Promise<boolean> {
    return this.queue(path, async () => {
      const index = await this.index(path), key = contentKey(plain), last = index.versions.at(-1), folder = this.folder(path)
      if (protection ? this.lastProtected.get(folder) === key && last?.protected : last?.key === key) {
        // A copy taken while editing that turns out to be what was saved is worth keeping as a save.
        if (last && kind === 'save' && last.kind === 'auto') { last.kind = 'save'; await this.writeIndex(path, index) }
        return false
      }
      await mkdir(folder, { recursive: true })
      const id = randomUUID(), packed = !protection && !(plain[0] === 0x50 && plain[1] === 0x4b), data = protection ? await protection.encrypt(plain) : packed ? await zip(plain) : plain
      await atomicWrite(this.file(path, id), data)
      index.versions.push({ id, at: now, kind, size: plain.length, format, protected: !!protection, key: protection ? '' : key, packed })
      if (protection) { this.lastProtected.set(folder, key); await this.protectOlder(path, index, protection) }
      await this.trim(path, index, now)
      await this.writeIndex(path, index)
      return true
    })
  }
  /** Keep a file that is already encrypted, as it is. */
  addEncrypted(path: string, bytes: Uint8Array, kind: VersionKind, format: string, now = Date.now()): Promise<boolean> {
    return this.queue(path, async () => {
      const index = await this.index(path), key = sha(bytes)
      if (index.versions.some(v => v.key === key)) return false
      await mkdir(this.folder(path), { recursive: true })
      const id = randomUUID(); await atomicWrite(this.file(path, id), bytes)
      index.versions.push({ id, at: now, kind, size: bytes.length, format, protected: true, key, packed: false })
      this.lastProtected.delete(this.folder(path))
      await this.trim(path, index, now); await this.writeIndex(path, index); return true
    })
  }
  /** A password was added: the copies from before must not stay readable. */
  private async protectOlder(path: string, index: Index, protection: Protection): Promise<void> {
    for (const v of index.versions) if (!v.protected) {
      const data = await readFile(this.file(path, v.id)).catch(() => null); if (!data) continue
      await atomicWrite(this.file(path, v.id), await protection.encrypt(v.packed ? await unzip(data) : data))
      v.protected = true; v.packed = false; v.key = ''
    }
  }
  protect(path: string, protection: Protection): Promise<void> {
    return this.queue(path, async () => { const index = await this.index(path); if (!index.versions.some(v => !v.protected)) return; await this.protectOlder(path, index, protection); await this.writeIndex(path, index) })
  }
  /** The stored bytes; protected copies come back still encrypted. */
  async read(path: string, id: string): Promise<{ bytes: Uint8Array; format: string; protected: boolean }> {
    const v = (await this.index(path)).versions.find(x => x.id === id); if (!v) throw new Error('This version is no longer available.')
    const data = await readFile(this.file(path, id)).catch(() => { throw new Error('This version is no longer available.') })
    return { bytes: new Uint8Array(v.packed ? await unzip(data) : data), format: v.format, protected: v.protected || containerKind(data) === 'encrypted' }
  }
  remove(path: string, id?: string): Promise<void> {
    return this.queue(path, async () => {
      this.lastProtected.delete(this.folder(path))
      if (!id) { await rm(this.folder(path), { recursive: true, force: true }); return }
      const index = await this.index(path); index.versions = index.versions.filter(v => v.id !== id)
      await unlink(this.file(path, id)).catch(() => {}); await this.writeIndex(path, index)
    })
  }

  private async trim(path: string, index: Index, now: number): Promise<void> {
    const drop = (v: Entry) => { index.versions.splice(index.versions.indexOf(v), 1); return unlink(this.file(path, v.id)).catch(() => {}) }
    for (const v of index.versions.slice(0, -1)) if (now - v.at > LIMITS.days * DAY) await drop(v)
    const size = () => index.versions.reduce((sum, v) => sum + v.size, 0)
    // Copies taken while editing go first, then the oldest of the rest. The newest always stays.
    while (index.versions.length > 1 && (index.versions.length > LIMITS.count || size() > LIMITS.bytes)) { const older = index.versions.slice(0, -1); await drop(older.find(v => v.kind === 'auto') ?? older[0]) }
  }
  /** Startup housekeeping: old copies of files nobody has opened since, and the overall size limit. */
  async sweep(now = Date.now()): Promise<void> {
    const folders: { dir: string; at: number; size: number }[] = []
    for (const name of await readdir(this.root).catch(() => [] as string[])) {
      const dir = join(this.root, name)
      try {
        const index = JSON.parse(await readFile(join(dir, 'index.json'), 'utf8')) as Index, at = Math.max(0, ...index.versions.map(v => v.at))
        if (!index.versions.length || now - at > LIMITS.days * DAY) { await rm(dir, { recursive: true, force: true }); continue }
        let size = 0; for (const f of await readdir(dir)) size += (await stat(join(dir, f))).size
        folders.push({ dir, at, size })
      } catch { /* being written, or not ours */ }
    }
    let total = folders.reduce((n, f) => n + f.size, 0)
    for (const f of folders.sort((a, b) => a.at - b.at)) { if (total <= LIMITS.total) break; await rm(f.dir, { recursive: true, force: true }); total -= f.size }
  }
}
