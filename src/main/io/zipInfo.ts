/** Reads a zip's table of contents without unpacking anything. */
export interface ZipEntry { name: string; crc: number; size: number }
export function zipEntries(bytes: Uint8Array): ZipEntry[] | null {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (b.length < 22 || b.readUInt32LE(0) !== 0x04034b50) return null
  const end = b.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]))
  if (end < 0 || end + 20 > b.length) return null
  const out: ZipEntry[] = []; let at = b.readUInt32LE(end + 16), n = b.readUInt16LE(end + 10)
  for (; n > 0; n--) {
    if (at + 46 > b.length || b.readUInt32LE(at) !== 0x02014b50) return null
    const len = b.readUInt16LE(at + 28)
    out.push({ name: b.toString('utf8', at + 46, at + 46 + len), crc: b.readUInt32LE(at + 16), size: b.readUInt32LE(at + 24) })
    at += 46 + len + b.readUInt16LE(at + 30) + b.readUInt16LE(at + 32)
  }
  return out
}
