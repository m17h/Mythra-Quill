/** Small byte helpers shared by the importers/exporters (no Node or DOM APIs). */
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const LOOKUP = new Uint8Array(128).fill(255)
for (let i = 0; i < 64; i++) LOOKUP[ALPHABET.charCodeAt(i)] = i

export function toBase64(bytes: Uint8Array): string {
  const parts: string[] = []
  for (let start = 0; start < bytes.length; start += 24573) {
    let s = ''
    const end = Math.min(bytes.length, start + 24573)
    for (let i = start; i < end; i += 3) {
      const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0)
      s += ALPHABET[n >>> 18] + ALPHABET[(n >>> 12) & 63] + (i + 1 < bytes.length ? ALPHABET[(n >>> 6) & 63] : '=') + (i + 2 < bytes.length ? ALPHABET[n & 63] : '=')
    }
    parts.push(s)
  }
  return parts.join('')
}
export function fromBase64(text: string): Uint8Array {
  const clean = text.replace(/[^A-Za-z0-9+/]/g, ''), out = new Uint8Array(Math.floor(clean.length * 3 / 4))
  let o = 0
  for (let i = 0; i < clean.length; i += 4) {
    const a = LOOKUP[clean.charCodeAt(i)], b = LOOKUP[clean.charCodeAt(i + 1)] || 0, c = LOOKUP[clean.charCodeAt(i + 2)] || 0, d = LOOKUP[clean.charCodeAt(i + 3)] || 0
    const n = (a << 18) | (b << 12) | (c << 6) | d
    if (o < out.length) out[o++] = n >>> 16
    if (o < out.length) out[o++] = (n >>> 8) & 255
    if (o < out.length) out[o++] = n & 255
  }
  return out
}
export interface DataUrl { mime: string; bytes: Uint8Array }
/** Decode an embedded picture. Returns null for external URLs (exports never fetch anything). */
export function readDataUrl(src: string): DataUrl | null {
  const m = /^data:([^;,]*)((?:;[^;,]+)*?)(;base64)?,/.exec(src)
  if (!m) return null
  const body = src.slice(m[0].length)
  if (m[3]) return { mime: m[1] || 'application/octet-stream', bytes: fromBase64(body) }
  try { return { mime: m[1] || 'text/plain', bytes: new TextEncoder().encode(decodeURIComponent(body)) } } catch { return null }
}
export const dataUrl = (mime: string, bytes: Uint8Array): string => `data:${mime};base64,${toBase64(bytes)}`
export const IMAGE_EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/svg+xml': 'svg', 'image/webp': 'webp', 'image/bmp': 'bmp', 'image/tiff': 'tif', 'image/emf': 'emf', 'image/x-emf': 'emf', 'image/wmf': 'wmf', 'image/x-wmf': 'wmf' }
export const MIME_BY_EXT: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp', bmp: 'image/bmp', tif: 'image/tiff', tiff: 'image/tiff', emf: 'image/emf', wmf: 'image/wmf' }
