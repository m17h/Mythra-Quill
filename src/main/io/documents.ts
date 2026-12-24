/** Opening and saving documents: real type, passwords, change checks and version history around each write. */
import { basename } from 'node:path'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { extensionOf } from '../../core/io/paths'
import type { FileStamp, OpenResult, ProtectionToken, SaveOptions, SaveResult } from '../../shared/files'
import { atomicWrite, explain, stampOf, unchanged } from './disk'
import { containerKind, Protection, WrongPasswordError } from './encryption'
import { sniff } from './sniff'
import type { VersionKind, VersionStore } from './versions'

/** While editing, a copy goes to version history at most this often. */
export const VERSION_INTERVAL = 10 * 60 * 1000

/** Passwords of open documents, per window. They live in this process's memory only. */
export class ProtectionStore {
  private readonly held = new Map<ProtectionToken, { owner: number; protection: Protection }>()
  add(owner: number, protection: Protection): ProtectionToken { const token = randomUUID(); this.held.set(token, { owner, protection }); return token }
  /** Throws rather than let a protected document be written without its password. */
  get(owner: number, token: unknown): Protection | null {
    if (token === null || token === undefined) return null
    const found = typeof token === 'string' ? this.held.get(token) : undefined
    if (!found || found.owner !== owner) throw new Error('The password for this document is no longer available. Set it again in File › Info › Protect Document.')
    return found.protection
  }
  release(owner: number): void { for (const [token, h] of this.held) if (h.owner === owner) this.held.delete(token) }
}

export class Documents {
  /** What this app last read or wrote per file, so a save knows whether the file on disk is already in the history. */
  private readonly known = new Map<string, FileStamp>()
  /** Passwords for files this app made itself for one window: it opens them without asking. */
  private readonly offered = new Map<string, Protection>()
  constructor(readonly versions: VersionStore, readonly protections: ProtectionStore) {}

  offer(path: string, protection: Protection): void { this.offered.set(path, protection) }
  withdraw(path: string): void { this.offered.delete(path) }
  async open(owner: number, path: string, password?: string): Promise<OpenResult> {
    let bytes: Uint8Array
    try { bytes = new Uint8Array(await readFile(path)) } catch (e) { throw explain(e, path, 'open') }
    const offered = password === undefined ? this.offered.get(path) : undefined, result = await this.unlock(owner, path, bytes, password, offered && this.protections.add(owner, offered))
    if (result.status === 'ok') result.stamp = await stampOf(path, bytes)
    return result
  }
  /** Decrypt when needed and say what the bytes are. */
  async unlock(owner: number, path: string, bytes: Uint8Array, password?: string, token?: ProtectionToken | null): Promise<OpenResult> {
    let protection: ProtectionToken | null = null, plain = bytes
    if (containerKind(bytes) === 'encrypted') {
      const tries = password !== undefined ? [new Protection(password)] : token ? [this.protections.get(owner, token)!] : []
      if (!tries.length) return { status: 'password', name: basename(path), wrong: false }
      try { plain = await tries[0].decrypt(bytes) } catch (e) { if (e instanceof WrongPasswordError) return { status: 'password', name: basename(path), wrong: password !== undefined }; throw e }
      protection = password === undefined && token ? token : this.protections.add(owner, tries[0])
    }
    const found = sniff(path, plain)
    if (found.kind === 'unsupported') return { status: 'unsupported', message: found.message }
    if (found.kind === 'encrypted') return { status: 'unsupported', message: `“${basename(path)}” can’t be opened.` }
    return { status: 'ok', path, bytes: plain, format: found.format, stamp: null, protection, macros: found.macros, customXml: !!found.customXml }
  }

  async save(owner: number, path: string, bytes: Uint8Array, options: SaveOptions = {}): Promise<SaveResult> {
    const protection = this.protections.get(owner, options.protection), format = extensionOf(path)
    if (protection && format !== 'docx' && format !== 'dotx') throw new Error('Only Word documents can keep a password. Save as a Word Document (.docx), or remove the password first.')
    if (options.expected && !await unchanged(path, options.expected).catch(e => { throw explain(e, path, 'save') })) return { status: 'changed' }
    await this.keepCurrent(path, protection, options.expected === null)
    const data = protection ? await protection.encrypt(bytes) : bytes
    try { await atomicWrite(path, data) } catch (e) { throw explain(e, path, 'save') }
    const stamp = await stampOf(path, data)
    this.known.set(path, stamp)
    if (!options.auto) await this.keep(path, bytes, 'save', protection)
    else if (Date.now() - await this.versions.latest(path) >= VERSION_INTERVAL) await this.keep(path, bytes, 'auto', protection)
    return { status: 'saved', path, stamp }
  }
  /** Before a file is replaced, make sure what it holds now is in its history. `other`: the contents may not be this document's own (Overwrite, Save As over a file). */
  private async keepCurrent(path: string, protection: Protection | null, other: boolean): Promise<void> {
    try {
      const known = this.known.get(path)
      // AutoSave writes that are too recent for the history belong to this document, so its own next save may replace them.
      if (!other && known && await unchanged(path, known)) { if (protection) await this.versions.protect(path, protection); return }
      const current = new Uint8Array(await readFile(path)), kind: VersionKind = await this.versions.latest(path) ? 'before' : 'original', format = extensionOf(path)
      if (!current.length) return
      if (containerKind(current) === 'encrypted') {
        const plain = protection && await protection.decrypt(current).catch(() => null)
        if (plain) await this.versions.add(path, plain, kind, format, protection)
        else await this.versions.addEncrypted(path, current, kind, format)
        if (protection) await this.versions.protect(path, protection)
      }
      else await this.versions.add(path, current, kind, format, protection)
    } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') console.warn('Version history:', (e as Error).message) }
  }
  /** History must never get in the way of saving. */
  async keep(path: string, bytes: Uint8Array, kind: VersionKind, protection: Protection | null): Promise<void> {
    try { await this.versions.add(path, bytes, kind, extensionOf(path), protection) } catch (e) { console.warn('Version history:', (e as Error).message) }
  }
}
