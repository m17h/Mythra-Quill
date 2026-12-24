import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, readFile, readdir, rm, writeFile, utimes, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import * as CFB from 'cfb'
import { createCipheriv, createHash, randomBytes } from 'node:crypto'
import { documentFromText } from '../../core/model/document'
import { exportDocx } from '../../core/io'
import { Documents, ProtectionStore } from './documents'
import { containerKind, decryptPackage, Protection } from './encryption'
import { sniff } from './sniff'
import { contentKey, LIMITS, VersionStore } from './versions'
import { TemplateFolder } from './myTemplates'
import { pageRanges, withInfo } from './pdf'

let root: string, store: VersionStore, protections: ProtectionStore, docs: Documents
beforeEach(async () => { root = await mkdtemp(join(tmpdir(), 'quill-docs-')); store = new VersionStore(join(root, 'versions')); protections = new ProtectionStore(); docs = new Documents(store, protections) })
afterEach(async () => { vi.useRealTimers(); await rm(root, { recursive: true, force: true }) })
/** One document per text: new ones get new block ids, which would count as different contents. */
const made = new Map<string, ReturnType<typeof documentFromText>>()
const node = (text: string) => { if (!made.has(text)) made.set(text, documentFromText(text)); return made.get(text)! }
const docx = (text: string) => exportDocx(node(text))
/** Every file below the version folder, to check what is readable on disk. */
async function allBytes(dir: string): Promise<Buffer> { const parts: Buffer[] = []; for (const e of await readdir(dir, { withFileTypes: true, recursive: true })) if (e.isFile()) parts.push(await readFile(join(e.parentPath, e.name))); return Buffer.concat(parts) }

/** Office 2007 "standard" encryption, written here only to test reading it. */
function standard(plain: Buffer, password: string): Buffer {
  const le = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b }, sha1 = (...p: Buffer[]) => { const h = createHash('sha1'); p.forEach(x => h.update(x)); return h.digest() }
  const salt = randomBytes(16); let h = sha1(salt, Buffer.from(password, 'utf16le')); for (let i = 0; i < 50000; i++) h = sha1(le(i), h); h = sha1(h, le(0))
  const block = Buffer.alloc(64, 0x36); h.forEach((x, i) => { block[i] ^= x })
  const ecb = (d: Buffer) => { const c = createCipheriv('aes-128-ecb', sha1(block).subarray(0, 16), null); c.setAutoPadding(false); return Buffer.concat([c.update(d), c.final()]) }
  const v = randomBytes(16), header = Buffer.concat([le(0x24), le(0), le(0x660e), le(0x8004), le(128), le(0x18), le(0), le(0), Buffer.from('AES\0', 'utf16le')])
  const info = Buffer.concat([Buffer.from([4, 0, 2, 0]), le(0x24), le(header.length), header, le(16), salt, ecb(v), le(20), ecb(Buffer.concat([sha1(v), Buffer.alloc(12)]))])
  const size = Buffer.alloc(8); size.writeBigUInt64LE(BigInt(plain.length))
  const cfb = CFB.utils.cfb_new(); CFB.utils.cfb_add(cfb, '/EncryptionInfo', info); CFB.utils.cfb_add(cfb, '/EncryptedPackage', Buffer.concat([size, ecb(Buffer.concat([plain, Buffer.alloc((16 - plain.length % 16) % 16)]))]))
  return CFB.write(cfb, { type: 'buffer' }) as Buffer
}

describe('password-protected documents', () => {
  it('round-trips with agile AES-256/SHA-512 and rejects a wrong password', async () => {
    const plain = Buffer.from(await docx('Secret text')), locked = await new Protection('Pässwort 1').encrypt(plain)
    expect(containerKind(locked)).toBe('encrypted'); expect(Buffer.from(locked).includes('word/document.xml')).toBe(false)
    const info = Buffer.from(CFB.find(CFB.read(Buffer.from(locked), { type: 'buffer' }), '/EncryptionInfo')!.content as Uint8Array).toString('latin1'); expect(info).toContain('hashAlgorithm="SHA512"'); expect(info).toContain('keyBits="256"'); expect(info).toContain('spinCount="100000"')
    expect(Buffer.from(await decryptPackage(locked, 'Pässwort 1')).equals(plain)).toBe(true); await expect(decryptPackage(locked, 'pässwort 1')).rejects.toThrow('incorrect')
  })
  it('reads standard encryption and notices damage', async () => {
    const plain = Buffer.from(await docx('Old office')), locked = standard(plain, 'abc'); expect(Buffer.from(await decryptPackage(locked, 'abc')).equals(plain)).toBe(true); await expect(decryptPackage(locked, 'abd')).rejects.toThrow('incorrect')
    const agile = Buffer.from(await new Protection('x').encrypt(randomBytes(20000))), cfb = CFB.read(agile, { type: 'buffer' }); (CFB.find(cfb, '/EncryptedPackage')!.content as Uint8Array)[9000] ^= 1
    await expect(decryptPackage(CFB.write(cfb, { type: 'buffer' }) as Buffer, 'x')).rejects.toThrow('damaged')
  })
  it('asks for the password, opens with it, and saves protected again', async () => {
    const path = join(root, 'a.docx'), token = protections.add(1, new Protection('pw')); await docs.save(1, path, await docx('Top secret'), { protection: token })
    expect(await docs.open(2, path)).toEqual({ status: 'password', name: 'a.docx', wrong: false }); expect(await docs.open(2, path, 'no')).toMatchObject({ status: 'password', wrong: true })
    const open = await docs.open(2, path, 'pw'); expect(open).toMatchObject({ status: 'ok', format: 'docx' }); if (open.status !== 'ok') return
    await docs.save(2, path, await docx('Changed'), { protection: open.protection, expected: open.stamp }); expect(containerKind(await readFile(path))).toBe('encrypted')
    await expect(docs.save(3, path, await docx('x'), { protection: open.protection })).rejects.toThrow('password'); await expect(docs.save(2, join(root, 'a.rtf'), new Uint8Array(1), { protection: open.protection })).rejects.toThrow('Word documents')
    protections.release(2); await expect(docs.save(2, path, await docx('x'), { protection: open.protection })).rejects.toThrow('no longer available')
  })
  it('leaves no readable copy in version history once a password is set', async () => {
    const path = join(root, 'b.docx'); await docs.save(1, path, await docx('first')); await docs.save(1, path, await docx('second')); expect((await allBytes(join(root, 'versions'))).includes('word/document.xml')).toBe(true)
    const token = protections.add(1, new Protection('pw')); await docs.save(1, path, await docx('third'), { protection: token })
    expect((await allBytes(join(root, 'versions'))).includes('word/document.xml')).toBe(false); const list = await store.list(path); expect(list).toHaveLength(3); expect(list.every(v => v.protected)).toBe(true)
    const old = await store.read(path, list[2].id); expect(await docs.unlock(1, path, old.bytes)).toMatchObject({ status: 'password' }); expect(await docs.unlock(1, path, old.bytes, undefined, token)).toMatchObject({ status: 'ok', protection: token })
  }, 20000)
})

describe('saving and version history', () => {
  it('refuses to overwrite a file another program changed', async () => {
    const path = join(root, 'c.docx'), first = await docs.save(1, path, await docx('mine')); if (first.status !== 'saved') throw new Error(); await writeFile(path, await docx('someone else'))
    expect(await docs.save(1, path, await docx('mine 2'), { expected: first.stamp })).toEqual({ status: 'changed' }); expect(contentKey(await readFile(path))).toBe(contentKey(await docx('someone else')))
    await docs.save(1, path, await docx('mine 2')); const kinds = (await store.list(path)).map(v => v.kind); expect(kinds).toContain('before'); expect(kinds).toHaveLength(3)
  })
  it('keeps what another window saved while editing before it is overwritten', async () => {
    const path = join(root, 'w.docx'), first = await docs.save(1, path, await docx('shared')); if (first.status !== 'saved') throw new Error()
    await docs.save(2, path, await docx('other window'), { auto: true, expected: first.stamp }); expect(await docs.save(1, path, await docx('this window'), { expected: first.stamp })).toEqual({ status: 'changed' })
    await docs.save(1, path, await docx('this window'), { expected: null }); const keys = await Promise.all((await store.list(path)).map(async v => contentKey((await store.read(path, v.id)).bytes)))
    for (const text of ['shared', 'other window', 'this window']) expect(keys).toContain(contentKey(await docx(text)))
  })
  it('opens a file made for a window with its password once offered, and stops when withdrawn', async () => {
    const path = join(root, 'result.docx'), protection = new Protection('pw'); await writeFile(path, await protection.encrypt(await docx('Compared'))); docs.offer(path, protection)
    const open = await docs.open(5, path); expect(open).toMatchObject({ status: 'ok' }); if (open.status === 'ok') expect(protections.get(5, open.protection)).toBe(protection)
    docs.withdraw(path); expect(await docs.open(5, path)).toMatchObject({ status: 'password' })
  })
  it('accepts a file that was only touched, or deleted', async () => { const path = join(root, 'd.docx'), first = await docs.save(1, path, await docx('x')); if (first.status !== 'saved') throw new Error(); await utimes(path, new Date(), new Date(Date.now() + 5000)); expect((await docs.save(1, path, await docx('y'), { expected: first.stamp })).status).toBe('saved'); await rm(path); expect((await docs.save(1, path, await docx('z'), { expected: first.stamp })).status).toBe('saved') })
  it('keeps the file as it was before the first change here, and stores equal contents once', async () => {
    const path = join(root, 'e.docx'), original = await docx('original'); await writeFile(path, original); await docs.save(1, path, await docx('new')); const again = node('new'); await docs.save(1, path, await exportDocx(again.type.create({ ...again.attrs, metadata: { ...again.attrs.metadata, revision: 9 } }, again.content)))
    const list = await store.list(path); expect(list.map(v => v.kind)).toEqual(['save', 'original']); expect(Buffer.from((await store.read(path, list[1].id)).bytes).equals(Buffer.from(original))).toBe(true)
  })
  it('AutoSave adds a version at most every ten minutes', async () => { const path = join(root, 'f.docx'); await docs.save(1, path, await docx('a')); await docs.save(1, path, await docx('b'), { auto: true }); expect(await store.list(path)).toHaveLength(1); vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 11 * 60000 }); await docs.save(1, path, await docx('c'), { auto: true }); expect((await store.list(path)).map(v => v.kind)).toEqual(['auto', 'save']) })
  it('compresses text formats and drops copies taken while editing first', async () => {
    const path = join(root, 'g.rtf'), body = (n: number) => new Uint8Array(Buffer.from(`{\\rtf1 ${'same words '.repeat(2000)}${n}}`))
    for (let i = 0; i < LIMITS.count + 5; i++) await store.add(path, body(i), i % 2 ? 'auto' : 'save', 'rtf', null, 1e12 + i)
    const list = await store.list(path); expect(list).toHaveLength(LIMITS.count); expect(list.filter(v => v.kind === 'save')).toHaveLength(33); expect(Buffer.from((await store.read(path, list[0].id)).bytes).equals(Buffer.from(body(LIMITS.count + 4)))).toBe(true)
    expect((await allBytes(join(root, 'versions'))).length).toBeLessThan(LIMITS.count * 1500)
    await store.add(path, body(-1), 'save', 'rtf', null, 1e12 + (LIMITS.days + 1) * 86400000); expect(await store.list(path)).toHaveLength(1); await store.sweep(1e12 + (LIMITS.days * 2 + 2) * 86400000); expect(await store.list(path)).toHaveLength(0)
  }, 20000)
  it('gives readable errors', async () => { await expect(docs.open(1, join(root, 'missing.docx'))).rejects.toThrow('“missing.docx” was not found'); await expect(docs.save(1, join(root, 'no folder', 'a.docx'), new Uint8Array([1]))).rejects.toThrow('folder') })
})

describe('file types by content', () => {
  const sniffed = (name: string, data: Uint8Array | string) => sniff(join(root, name), typeof data === 'string' ? new Uint8Array(Buffer.from(data)) : data)
  it('looks inside instead of trusting the name', async () => {
    expect(sniffed('a.doc', '{\\rtf1 hi}')).toMatchObject({ format: 'rtf' }); expect(sniffed('a.doc', '<html><body>x')).toMatchObject({ format: 'html' }); expect(sniffed('a.doc', await docx('x'))).toMatchObject({ format: 'docx', macros: false }); expect(sniffed('a.txt', 'plain')).toMatchObject({ format: 'txt' })
  })
  it('says what to do with .doc, .pages and damaged files', () => {
    const cfb = CFB.utils.cfb_new(); CFB.utils.cfb_add(cfb, '/WordDocument', Buffer.alloc(5000)); const doc = CFB.write(cfb, { type: 'buffer' }) as Buffer
    expect(sniffed('old.doc', doc)).toMatchObject({ kind: 'unsupported', message: expect.stringContaining('.docx') }); expect(sniffed('old.docx', doc)).toMatchObject({ kind: 'unsupported' }); expect(sniffed('a.pages', 'x')).toMatchObject({ message: expect.stringContaining('Export To') }); expect(sniffed('a.docx', 'junk')).toMatchObject({ message: expect.stringContaining('damaged') }); expect(sniffed('a.docx', '')).toMatchObject({ message: expect.stringContaining('empty') })
  })
})

describe('My Templates', () => {
  it('lists, names and replaces templates inside its own folder only', async () => {
    const folder = new TemplateFolder(join(root, 'Templates')); expect(await folder.list()).toEqual([]); await folder.save('Report: Q1/Q2', new Uint8Array([1])); await mkdir(join(root, 'Templates', 'x.dotx')); await writeFile(join(root, 'Templates', '~$lock.dotx'), '')
    expect((await folder.list()).map(t => t.name)).toEqual(['Report Q1 Q2']); expect(await folder.exists('report: q1/q2') || process.platform === 'linux').toBe(true); expect(() => folder.pathFor('..')).toThrow(); expect(() => folder.pathFor('con')).toThrow(); expect(() => folder.check(join(root, 'a.dotx'))).toThrow()
  })
})

describe('PDF options', () => {
  it('reads page ranges', () => { expect(pageRanges('')).toBeNull(); expect(pageRanges(' 1–3, 5 ,7-', 9)).toBe('1-3,5,7-9'); expect(pageRanges('-2', 9)).toBe('1-2'); expect(pageRanges('4-99', 6)).toBe('4-6'); for (const bad of ['x', '3-1', '0', '1..2', '-']) expect(() => pageRanges(bad, 9)).toThrow(); expect(() => pageRanges('12', 9)).toThrow('9 pages') })
  it('adds document properties as an update, and leaves unknown layouts alone', () => {
    const pdf = Buffer.from('%PDF-1.4\n1 0 obj\n<</Type/Catalog>>\nendobj\nxref\n0 2\n0000000000 65535 f \n0000000009 00000 n \ntrailer\n<</Size 2\n/Root 1 0 R>>\nstartxref\n44\n%%EOF\n'), out = Buffer.from(withInfo(pdf, { title: 'Ünï', author: 'A', subject: '', keywords: '' })).toString('latin1')
    expect(out.startsWith(pdf.toString('latin1'))).toBe(true); expect(out).toContain('/Title <feff00dc006e00ef>'); expect(out).not.toContain('/Subject'); expect(out).toContain('/Prev 44'); const at = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(out)![1]); expect(out.slice(at, at + 4)).toBe('xref'); expect(out.slice(Number(/2 1\n(\d{10})/.exec(out)![1])).startsWith('2 0 obj')).toBe(true)
    expect(withInfo(new Uint8Array([1, 2]), { title: 'x', author: '', subject: '', keywords: '' })).toHaveLength(2)
  })
})
