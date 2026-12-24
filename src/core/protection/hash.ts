/**
 * Word's document-protection password hash (w:documentProtection): the password is first reduced to Word's
 * legacy 32-bit key, then hashed with a salt and `spinCount` rounds of SHA. It keeps honest people honest:
 * the document text itself is not encrypted.
 */
import type { DocProtection } from '../model/schema'
import { sha512 } from './sha512'

const INITIAL = [0xE1F0, 0x1D0F, 0xCC9C, 0x84C0, 0x110C, 0x0E10, 0xF1CE, 0x313E, 0x1872, 0xE139, 0xD40F, 0x84F9, 0x280C, 0xA96A, 0x4EC3]
const MATRIX = [
  [0xAEFC, 0x4DD9, 0x9BB2, 0x2745, 0x4E8A, 0x9D14, 0x2A09], [0x7B61, 0xF6C2, 0xFDA5, 0xEB6B, 0xC6F7, 0x9DCF, 0x2BBF], [0x4563, 0x8AC6, 0x05AD, 0x0B5A, 0x16B4, 0x2D68, 0x5AD0],
  [0x0375, 0x06EA, 0x0DD4, 0x1BA8, 0x3750, 0x6EA0, 0xDD40], [0xD849, 0xA0B3, 0x5147, 0xA28E, 0x553D, 0xAA7A, 0x44D5], [0x6F45, 0xDE8A, 0xAD35, 0x4A4B, 0x9496, 0x390D, 0x721A],
  [0xEB23, 0xC667, 0x9CEF, 0x29FF, 0x53FE, 0xA7FC, 0x5FD9], [0x47D3, 0x8FA6, 0x0F6D, 0x1EDA, 0x3DB4, 0x7B68, 0xF6D0], [0xB861, 0x60E3, 0xC1C6, 0x93AD, 0x377B, 0x6EF6, 0xDDEC],
  [0x45A0, 0x8B40, 0x06A1, 0x0D42, 0x1A84, 0x3508, 0x6A10], [0xAA51, 0x4483, 0x8906, 0x022D, 0x045A, 0x08B4, 0x1168], [0x76B4, 0xED68, 0xCAF1, 0x85C3, 0x1BA7, 0x374E, 0x6E9C],
  [0x3730, 0x6E60, 0xDCC0, 0xA9A1, 0x4363, 0x86C6, 0x1DAD], [0x3331, 0x6662, 0xCCC4, 0x89A9, 0x0373, 0x06E6, 0x0DCC], [0x1021, 0x2042, 0x4084, 0x8108, 0x1231, 0x2462, 0x48C4]
]
/** The legacy key as 8 upper-case hex digits, low byte first ([MS-OFFCRYPTO] 2.3.7). Uses the first 15 characters. */
export function legacyKey(password: string): string {
  const chars = Array.from({ length: Math.min(password.length, 15) }, (_, i) => { const c = password.charCodeAt(i); return c & 0xff || c >> 8 })
  let high = 0, low = 0
  if (chars.length) {
    high = INITIAL[chars.length - 1]
    chars.forEach((c, i) => { for (let bit = 0; bit < 7; bit++) if (c & (1 << bit)) high ^= MATRIX[15 - chars.length + i][bit] })
    const rotate = (v: number) => ((v & 0x4000) ? 1 : 0) | ((v << 1) & 0x7fff)
    for (let i = chars.length - 1; i >= 0; i--) low = rotate(low) ^ chars[i]
    low = rotate(low) ^ chars.length ^ 0xCE4B
  }
  return [low & 0xff, low >> 8 & 0xff, high & 0xff, high >> 8 & 0xff].map(b => b.toString(16).padStart(2, '0').toUpperCase()).join('')
}

interface WebCrypto { subtle: { digest(name: string, data: Uint8Array): Promise<ArrayBuffer> }; getRandomValues(a: Uint8Array): Uint8Array }
const webCrypto = (): WebCrypto => (globalThis as unknown as { crypto: WebCrypto }).crypto
const base64 = { encode: (b: Uint8Array): string => (globalThis as unknown as { btoa(s: string): string }).btoa(String.fromCharCode(...b)), decode: (s: string): Uint8Array => Uint8Array.from((globalThis as unknown as { atob(s: string): string }).atob(s), c => c.charCodeAt(0)) }
const utf16 = (s: string): Uint8Array => { const out = new Uint8Array(s.length * 2); for (let i = 0; i < s.length; i++) { out[2 * i] = s.charCodeAt(i) & 0xff; out[2 * i + 1] = s.charCodeAt(i) >> 8 } return out }
const ALGORITHMS: Record<string, string> = { 'SHA-1': 'SHA-1', 'SHA1': 'SHA-1', 'SHA-256': 'SHA-256', 'SHA-384': 'SHA-384', 'SHA-512': 'SHA-512' }
const MAX_SPIN = 10_000_000

/** Runs in slices of about 10 ms, so the window stays responsive. */
async function spin(secret: string, algorithm: string, salt: Uint8Array, spinCount: number, onProgress?: (share: number) => void): Promise<Uint8Array> {
  const digest = async (b: Uint8Array): Promise<Uint8Array> => algorithm === 'SHA-512' ? sha512(b) : new Uint8Array(await webCrypto().subtle.digest(algorithm, b))
  const text = utf16(secret), first = new Uint8Array(salt.length + text.length)
  first.set(salt); first.set(text, salt.length)
  let hash = await digest(first), slice = Date.now()
  const block = new Uint8Array(hash.length + 4)
  for (let i = 0; i < spinCount; i++) {
    block.set(hash); block[hash.length] = i & 0xff; block[hash.length + 1] = i >> 8 & 0xff; block[hash.length + 2] = i >> 16 & 0xff; block[hash.length + 3] = i >>> 24
    hash = algorithm === 'SHA-512' ? sha512(block) : await digest(block)
    if (i % 200 === 0 && Date.now() - slice > 10) { onProgress?.(i / spinCount); await new Promise<void>(done => (globalThis as unknown as { setTimeout(f: () => void, ms: number): void }).setTimeout(done, 0)); slice = Date.now() }
  }
  return hash
}
/** The hash fields for a new password. An empty password gives none. */
export async function hashPassword(password: string, onProgress?: (share: number) => void): Promise<Pick<DocProtection, 'algorithm' | 'hash' | 'salt' | 'spinCount'>> {
  if (!password) return {}
  const salt = webCrypto().getRandomValues(new Uint8Array(16)), spinCount = 100_000
  return { algorithm: 'SHA-512', salt: base64.encode(salt), spinCount, hash: base64.encode(await spin(legacyKey(password), 'SHA-512', salt, spinCount, onProgress)) }
}
export const hasPassword = (p: DocProtection | null | undefined): boolean => Boolean(p?.hash)
/** Check a password. Some other apps hash it without Word's legacy step, so that is tried second. */
export async function verifyPassword(password: string, p: DocProtection, onProgress?: (share: number) => void): Promise<boolean> {
  if (!p.hash) return true
  const algorithm = ALGORITHMS[(p.algorithm ?? 'SHA-512').toUpperCase()]
  if (!algorithm || (p.spinCount ?? 0) > MAX_SPIN) throw new Error('This document uses a password type that is not supported. Stop the protection in Word first.')
  let salt: Uint8Array
  try { salt = base64.decode(p.salt ?? '') } catch { throw new Error('The password information in this document is damaged.') }
  for (const [i, secret] of [legacyKey(password), password].entries()) if (base64.encode(await spin(secret, algorithm, salt, p.spinCount ?? 0, s => onProgress?.((s + i) / 2))) === p.hash.replace(/\s/g, '')) return true
  return false
}
