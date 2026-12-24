/** Small DOM-free helpers for generated SVG pictures (diagrams, icons) stored as data URLs. */
const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
export function bytesToBase64(bytes: Uint8Array): string {
  const out: string[] = []
  for (let i = 0; i < bytes.length; i += 3) { const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0); out.push(CHARS[n >>> 18] + CHARS[(n >>> 12) & 63] + (i + 1 < bytes.length ? CHARS[(n >>> 6) & 63] : '=') + (i + 2 < bytes.length ? CHARS[n & 63] : '=')) }
  return out.join('')
}
export function base64ToBytes(s: string): Uint8Array {
  const clean = s.replace(/[^A-Za-z0-9+/]/g, ''), out = new Uint8Array(Math.floor(clean.length * 3 / 4))
  let o = 0
  for (let i = 0; i < clean.length; i += 4) { const n = [0, 1, 2, 3].reduce((v, k) => v << 6 | Math.max(0, CHARS.indexOf(clean[i + k] ?? 'A')), 0); if (o < out.length) out[o++] = n >> 16 & 255; if (o < out.length) out[o++] = n >> 8 & 255; if (o < out.length) out[o++] = n & 255 }
  return out
}
export function utf8(s: string): Uint8Array {
  const out: number[] = []
  for (const ch of s) { const c = ch.codePointAt(0)!; if (c < 0x80) out.push(c); else if (c < 0x800) out.push(0xc0 | c >> 6, 0x80 | c & 63); else if (c < 0x10000) out.push(0xe0 | c >> 12, 0x80 | c >> 6 & 63, 0x80 | c & 63); else out.push(0xf0 | c >> 18, 0x80 | c >> 12 & 63, 0x80 | c >> 6 & 63, 0x80 | c & 63) }
  return Uint8Array.from(out)
}
export function fromUtf8(b: Uint8Array): string {
  let s = ''
  for (let i = 0; i < b.length;) { const c = b[i++]; const cp = c < 0x80 ? c : c < 0xe0 ? (c & 31) << 6 | b[i++] & 63 : c < 0xf0 ? (c & 15) << 12 | (b[i++] & 63) << 6 | b[i++] & 63 : (c & 7) << 18 | (b[i++] & 63) << 12 | (b[i++] & 63) << 6 | b[i++] & 63; s += String.fromCodePoint(Math.min(cp || 0, 0x10ffff)) }
  return s
}
export const svgDataUrl = (svg: string): string => 'data:image/svg+xml;base64,' + bytesToBase64(utf8(svg))
export function svgFromDataUrl(src: string): string | null {
  const m = /^data:image\/svg\+xml(?:;[^,]*)?,([\s\S]*)$/i.exec(src)
  if (!m) return null
  try { return /;base64,/i.test(src.slice(0, 80)) ? fromUtf8(base64ToBytes(m[1])) : decodeURIComponent(m[1]) } catch { return null }
}
export const escXml = (s: unknown): string => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
const unescXml = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&')

/**
 * The editable origin of a generated picture travels inside the SVG itself. Word keeps an embedded SVG file
 * byte for byte, so a diagram stays editable in Quill even after the document was saved by Word.
 */
export const sourceMetadata = (source: unknown): string => `<metadata id="mythra-quill-source">${escXml(JSON.stringify(source))}</metadata>`
export function readSourceMetadata(svg: string | null): Record<string, unknown> | null {
  const m = svg ? /<metadata id="mythra-quill-source">([\s\S]*?)<\/metadata>/.exec(svg) : null
  if (!m) return null
  try { const o = JSON.parse(unescXml(m[1])) as Record<string, unknown>; return o && ['diagram', 'icon'].includes(String(o.kind)) ? o : null } catch { return null }
}
/** Size of an SVG in points from width/height or its viewBox (px units), or null. */
export function svgSize(svg: string): { width: number; height: number } | null {
  const head = /<svg\b[^>]*>/i.exec(svg)?.[0]; if (!head) return null
  const unit: Record<string, number> = { '': 0.75, px: 0.75, pt: 1, in: 72, cm: 72 / 2.54, mm: 72 / 25.4, pc: 12 }
  const len = (name: string) => { const m = new RegExp(`\\s${name}=["']\\s*([\\d.]+)\\s*(px|pt|in|cm|mm|pc)?\\s*["']`, 'i').exec(head); return m ? Number(m[1]) * unit[(m[2] ?? '').toLowerCase()] : 0 }
  const w = len('width'), h = len('height'); if (w > 0 && h > 0) return { width: w, height: h }
  const v = /\sviewBox=["']\s*[-\d.e]+[\s,]+[-\d.e]+[\s,]+([\d.e]+)[\s,]+([\d.e]+)/i.exec(head)
  if (!v || !(Number(v[1]) > 0) || !(Number(v[2]) > 0)) return null
  const vw = Number(v[1]) * 0.75, vh = Number(v[2]) * 0.75
  return w > 0 ? { width: w, height: w * vh / vw } : h > 0 ? { width: h * vw / vh, height: h } : { width: vw, height: vh }
}

// ----- text layout without a DOM -----
const NARROW = new Set([...'iljtfrI.,:;\'|!()[]{} -/\\']), WIDE = new Set([...'mwMW@%&—…'])
/** Width of a string in em units of a typical sans serif; slightly generous so text never overflows. */
export function textWidth(s: string, size: number, bold = false): number {
  let w = 0
  for (const c of s) w += c.codePointAt(0)! > 0x2e7f ? 1 : NARROW.has(c) ? 0.31 : WIDE.has(c) ? 0.88 : c >= 'A' && c <= 'Z' ? 0.67 : 0.54
  return w * size * (bold ? 1.06 : 1)
}
export function wrapText(text: string, width: number, size: number, bold = false): string[] {
  const out: string[] = []
  for (const para of text.split('\n')) {
    let line = ''
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? line + ' ' + word : word
      if (!line || textWidth(next, size, bold) <= width) line = next
      else { out.push(line); line = word }
    }
    out.push(line)
  }
  return out
}
/** Largest size (whole and half px) at which the text fits the box, down to `min`. */
export function fitSize(text: string, width: number, height: number, max: number, min = 7, bold = false): number {
  for (let size = max; size > min; size -= 0.5) { const lines = wrapText(text, width, size, bold); if (lines.length * size * 1.2 <= height && lines.every(l => textWidth(l, size, bold) <= width)) return size }
  return min
}
