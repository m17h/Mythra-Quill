/**
 * Password-protected Office files ([MS-OFFCRYPTO]). Reads agile and standard encryption; writes agile
 * with AES-256 and SHA-512, the same settings Word uses. Long loops hand control back to the event loop
 * so windows stay responsive. Nothing here logs or keeps a password.
 */
import * as CFB from 'cfb'
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { XMLParser } from 'fast-xml-parser'

export class WrongPasswordError extends Error { constructor() { super('The password is incorrect.') } }
export class EncryptionError extends Error {}

const SEGMENT = 4096
const SPIN = 100000
/** Word writes 100,000; files asking for far more would only keep the app busy. */
const MAX_SPIN = 10_000_000
const BLOCK = {
  verifierInput: Buffer.from('fea7d2763b4b9e79', 'hex'), verifierValue: Buffer.from('d7aa0f6d3061344e', 'hex'), key: Buffer.from('146e0be7abacd0d6', 'hex'),
  hmacKey: Buffer.from('5fb2ad010cb9e1f6', 'hex'), hmacValue: Buffer.from('a0677f02b22c8433', 'hex')
}
const HASHES: Record<string, string> = { SHA1: 'sha1', 'SHA-1': 'sha1', SHA256: 'sha256', 'SHA-256': 'sha256', SHA384: 'sha384', 'SHA-384': 'sha384', SHA512: 'sha512', 'SHA-512': 'sha512' }

const breathe = (): Promise<void> => new Promise(r => setImmediate(r))
const le32 = (n: number): Buffer => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b }
const digest = (alg: string, ...parts: Uint8Array[]): Buffer => { const h = createHash(alg); for (const p of parts) h.update(p); return h.digest() }
/** Cut or fill (with 0x36) to a length, as the format asks for keys and IVs. */
const fit = (b: Buffer, size: number): Buffer => b.length >= size ? b.subarray(0, size) : Buffer.concat([b, Buffer.alloc(size - b.length, 0x36)])

/** The slow part: thousands of hash rounds over the password. */
async function spin(alg: string, salt: Uint8Array, password: string, count: number): Promise<Buffer> {
  let hash = digest(alg, salt, Buffer.from(password, 'utf16le'))
  const round = Buffer.alloc(4 + hash.length)
  for (let i = 0; i < count; i++) {
    round.writeUInt32LE(i, 0); hash.copy(round, 4)
    hash = createHash(alg).update(round).digest()
    if (i % 4000 === 3999) await breathe()
  }
  return hash
}

function container(bytes: Uint8Array): CFB.CFB$Container | null {
  if (bytes.length < 512 || bytes[0] !== 0xd0 || bytes[1] !== 0xcf || bytes[2] !== 0x11 || bytes[3] !== 0xe0) return null
  try { return CFB.read(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), { type: 'buffer' }) } catch { return null }
}
const stream = (cfb: CFB.CFB$Container, name: string): Buffer | null => { const e = CFB.find(cfb, name); return e?.content ? Buffer.from(e.content as Uint8Array) : null }

export type ContainerKind = 'encrypted' | 'doc' | 'other' | null
/** What an old-style (OLE) file holds: an encrypted Office package, a Word 97-2003 document, or something else. */
export function containerKind(bytes: Uint8Array): ContainerKind {
  const cfb = container(bytes); if (!cfb) return null
  if (CFB.find(cfb, '/EncryptedPackage')) return 'encrypted'
  return CFB.find(cfb, '/WordDocument') ? 'doc' : 'other'
}

export async function decryptPackage(bytes: Uint8Array, password: string): Promise<Uint8Array> {
  const cfb = container(bytes), info = cfb && stream(cfb, '/EncryptionInfo'), data = cfb && stream(cfb, '/EncryptedPackage')
  if (!info || !data || info.length < 8 || data.length < 8) throw new EncryptionError('This file is damaged and can\'t be opened.')
  const major = info.readUInt16LE(0), minor = info.readUInt16LE(2)
  if (major === 4 && minor === 4) return decryptAgile(info.subarray(8).toString('utf8'), data, password)
  if (minor === 2 && major >= 2 && major <= 4) return decryptStandard(info, data, password)
  throw new EncryptionError('This file uses a kind of encryption Mythra Quill can\'t open.')
}

interface AgileParams { saltValue: string; blockSize: string; keyBits: string; hashSize: string; hashAlgorithm: string; cipherAlgorithm: string; cipherChaining: string }
function agileParams(p: AgileParams | undefined) {
  const alg = p && HASHES[p.hashAlgorithm], bits = Number(p?.keyBits), block = Number(p?.blockSize)
  if (!p || !alg || p.cipherAlgorithm !== 'AES' || ![128, 192, 256].includes(bits) || block !== 16) throw new EncryptionError('This file uses a kind of encryption Mythra Quill can\'t open.')
  return { alg, bits, block, hashSize: Number(p.hashSize) || digest(alg).length, salt: Buffer.from(p.saltValue, 'base64'), mode: p.cipherChaining === 'ChainingModeCFB' ? 'cfb8' : 'cbc' }
}
type Params = ReturnType<typeof agileParams>
function aes(p: Params, key: Buffer, iv: Buffer, data: Uint8Array, encrypt = false): Buffer {
  const name = `aes-${p.bits}-${p.mode}` as 'aes-256-cbc', c = encrypt ? createCipheriv(name, key, iv) : createDecipheriv(name, key, iv)
  c.setAutoPadding(false)
  return Buffer.concat([c.update(data), c.final()])
}
const derive = (p: Params, hash: Buffer, block: Buffer): Buffer => fit(digest(p.alg, hash, block), p.bits / 8)

async function decryptAgile(xml: string, data: Buffer, password: string): Promise<Uint8Array> {
  const root = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '', removeNSPrefix: true, isArray: n => n === 'keyEncryptor' }).parse(xml)?.encryption
  const keyData = agileParams(root?.keyData)
  const raw = (root?.keyEncryptors?.keyEncryptor ?? []).map((k: { encryptedKey?: unknown }) => k?.encryptedKey).find((k: { spinCount?: string } | undefined) => k?.spinCount !== undefined)
  if (!raw) throw new EncryptionError('This file is protected with a certificate, not a password. Open it in Word.')
  const p = agileParams(raw), count = Number(raw.spinCount)
  if (!(count >= 0 && count <= MAX_SPIN)) throw new EncryptionError('This file is damaged and can\'t be opened.')
  const hash = await spin(p.alg, p.salt, password, count), iv = fit(p.salt, p.block)
  const input = aes(p, derive(p, hash, BLOCK.verifierInput), iv, Buffer.from(raw.encryptedVerifierHashInput, 'base64')).subarray(0, p.salt.length)
  const expected = aes(p, derive(p, hash, BLOCK.verifierValue), iv, Buffer.from(raw.encryptedVerifierHashValue, 'base64')).subarray(0, p.hashSize)
  const actual = digest(p.alg, input)
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) throw new WrongPasswordError()
  const key = aes(p, derive(p, hash, BLOCK.key), iv, Buffer.from(raw.encryptedKeyValue, 'base64')).subarray(0, keyData.bits / 8)
  const integrity = root.dataIntegrity
  if (integrity?.encryptedHmacKey) {
    const hmacKey = aes(keyData, key, fit(digest(keyData.alg, keyData.salt, BLOCK.hmacKey), keyData.block), Buffer.from(integrity.encryptedHmacKey, 'base64')).subarray(0, keyData.hashSize)
    const want = aes(keyData, key, fit(digest(keyData.alg, keyData.salt, BLOCK.hmacValue), keyData.block), Buffer.from(integrity.encryptedHmacValue, 'base64')).subarray(0, keyData.hashSize)
    const got = createHmac(keyData.alg, hmacKey).update(data).digest()
    if (want.length !== got.length || !timingSafeEqual(want, got)) throw new EncryptionError('This file is damaged: its contents don\'t match its protection.')
  }
  const body = await segments(keyData, key, data.subarray(8), false)
  return new Uint8Array(body.subarray(0, Math.min(body.length, Number(data.readBigUInt64LE(0)))))
}
async function segments(p: Params, key: Buffer, data: Buffer, encrypt: boolean): Promise<Buffer> {
  const out: Buffer[] = []
  for (let i = 0, at = 0; at < data.length; i++, at += SEGMENT) {
    let part: Buffer = data.subarray(at, at + SEGMENT)
    if (part.length % p.block) part = encrypt ? Buffer.concat([part, Buffer.alloc(p.block - part.length % p.block)]) : part.subarray(0, part.length - part.length % p.block)
    out.push(aes(p, key, fit(digest(p.alg, p.salt, le32(i)), p.block), part, encrypt))
    if (i % 512 === 511) await breathe()
  }
  return Buffer.concat(out)
}

async function decryptStandard(info: Buffer, data: Buffer, password: string): Promise<Uint8Array> {
  const headerSize = info.readUInt32LE(8), header = info.subarray(12, 12 + headerSize), verifier = info.subarray(12 + headerSize)
  const algId = header.readUInt32LE(8), bits = header.readUInt32LE(16)
  if (![0x660e, 0x660f, 0x6610].includes(algId) || ![128, 192, 256].includes(bits) || verifier.length < 72) throw new EncryptionError('This file uses a kind of encryption Mythra Quill can\'t open.')
  const saltSize = verifier.readUInt32LE(0), salt = verifier.subarray(4, 4 + saltSize), encrypted = verifier.subarray(4 + saltSize, 20 + saltSize), hashSize = verifier.readUInt32LE(20 + saltSize), encryptedHash = verifier.subarray(24 + saltSize, 56 + saltSize)
  const hash = digest('sha1', await spin('sha1', salt, password, 50000), le32(0))
  const mix = (fill: number): Buffer => { const b = Buffer.alloc(64, fill); for (let i = 0; i < hash.length; i++) b[i] ^= hash[i]; return digest('sha1', b) }
  const key = Buffer.concat([mix(0x36), mix(0x5c)]).subarray(0, bits / 8)
  const ecb = (part: Uint8Array): Buffer => { const c = createDecipheriv(`aes-${bits}-ecb` as 'aes-256-ecb', key, null); c.setAutoPadding(false); return Buffer.concat([c.update(part), c.final()]) }
  if (!digest('sha1', ecb(encrypted)).equals(ecb(encryptedHash).subarray(0, hashSize))) throw new WrongPasswordError()
  const body = data.subarray(8), out: Buffer[] = [], step = 1 << 20
  for (let at = 0; at < body.length; at += step) { const part = body.subarray(at, at + step); out.push(ecb(part.subarray(0, part.length - part.length % 16))); await breathe() }
  const plain = Buffer.concat(out)
  return new Uint8Array(plain.subarray(0, Math.min(plain.length, Number(data.readBigUInt64LE(0)))))
}

/** A password made ready for saving: the slow hashing happens once, not on every save. */
export class Protection {
  private readonly salt = randomBytes(16)
  private ready: Promise<Buffer> | null = null
  constructor(private readonly password: string) {}
  private hash(): Promise<Buffer> { return this.ready ??= spin('sha512', this.salt, this.password, SPIN) }
  decrypt(bytes: Uint8Array): Promise<Uint8Array> { return decryptPackage(bytes, this.password) }

  async encrypt(plain: Uint8Array): Promise<Uint8Array> {
    const hash = await this.hash()
    const p: Params = { alg: 'sha512', bits: 256, block: 16, hashSize: 64, salt: this.salt, mode: 'cbc' }, d: Params = { ...p, salt: randomBytes(16) }
    const key = randomBytes(32), input = randomBytes(16), hmacKey = randomBytes(64)
    const pad = (b: Buffer): Buffer => b.length % 16 ? Buffer.concat([b, Buffer.alloc(16 - b.length % 16)]) : b
    const size = Buffer.alloc(8); size.writeBigUInt64LE(BigInt(plain.length))
    const body = Buffer.concat([size, await segments(d, key, Buffer.from(plain.buffer, plain.byteOffset, plain.byteLength), true)])
    const b64 = (b: Buffer): string => b.toString('base64')
    const own = (block: Buffer, value: Buffer): string => b64(aes(p, derive(p, hash, block), this.salt, pad(value), true))
    const integrity = (block: Buffer, value: Buffer): string => b64(aes(d, key, fit(digest(d.alg, d.salt, block), 16), pad(value), true))
    const common = 'blockSize="16" keyBits="256" hashSize="64" cipherAlgorithm="AES" cipherChaining="ChainingModeCBC" hashAlgorithm="SHA512"'
    const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n<encryption xmlns="http://schemas.microsoft.com/office/2006/encryption" xmlns:p="http://schemas.microsoft.com/office/2006/keyEncryptor/password" xmlns:c="http://schemas.microsoft.com/office/2006/keyEncryptor/certificate"><keyData saltSize="16" ${common} saltValue="${b64(d.salt)}"/><dataIntegrity encryptedHmacKey="${integrity(BLOCK.hmacKey, hmacKey)}" encryptedHmacValue="${integrity(BLOCK.hmacValue, createHmac('sha512', hmacKey).update(body).digest())}"/><keyEncryptors><keyEncryptor uri="http://schemas.microsoft.com/office/2006/keyEncryptor/password"><p:encryptedKey spinCount="${SPIN}" saltSize="16" ${common} saltValue="${b64(this.salt)}" encryptedVerifierHashInput="${own(BLOCK.verifierInput, input)}" encryptedVerifierHashValue="${own(BLOCK.verifierValue, digest('sha512', input))}" encryptedKeyValue="${own(BLOCK.key, key)}"/></keyEncryptor></keyEncryptors></encryption>`
    return wrap(Buffer.concat([Buffer.from([4, 0, 4, 0, 0x40, 0, 0, 0]), Buffer.from(xml, 'utf8')]), body)
  }
}

/** The OLE container Office expects, with its fixed "data spaces" description of the encryption. */
function wrap(info: Buffer, body: Buffer): Uint8Array {
  const text = (s: string): Buffer => { const b = Buffer.from(s, 'utf16le'), fill = (4 - b.length % 4) % 4; return Buffer.concat([le32(b.length), b, Buffer.alloc(fill)]) }
  const version = Buffer.from([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0])
  const entry = Buffer.concat([le32(1), le32(0), text('EncryptedPackage'), text('StrongEncryptionDataSpace')])
  const transformId = text('{FF9A3F03-56EF-4613-BDD5-5A41C1D07246}')
  const transform = Buffer.concat([le32(8 + transformId.length), le32(1), transformId, text('Microsoft.Container.EncryptionTransform'), version, le32(0), le32(0), le32(4)])
  const cfb = CFB.utils.cfb_new(), add = (name: string, content: Buffer) => CFB.utils.cfb_add(cfb, name, content)
  add('/\u0006DataSpaces/Version', Buffer.concat([text('Microsoft.Container.DataSpaces'), version]))
  add('/\u0006DataSpaces/DataSpaceMap', Buffer.concat([le32(8), le32(1), le32(entry.length + 4), entry]))
  add('/\u0006DataSpaces/DataSpaceInfo/StrongEncryptionDataSpace', Buffer.concat([le32(8), le32(1), text('StrongEncryptionTransform')]))
  add('/\u0006DataSpaces/TransformInfo/StrongEncryptionTransform/\u0006Primary', transform)
  add('/EncryptionInfo', info)
  add('/EncryptedPackage', body)
  CFB.utils.cfb_del(cfb, '/\u0001Sh33tJ5')
  return new Uint8Array(CFB.write(cfb, { type: 'buffer' }) as Buffer)
}
