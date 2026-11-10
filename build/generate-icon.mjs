// Reproducible dependency-free placeholder icon (page with text lines + quill nib). Run: node build/generate-icon.mjs
import { deflateSync } from 'node:zlib'
import { writeFileSync } from 'node:fs'
const size = 1024, scan = Buffer.alloc((size * 4 + 1) * size)
for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
  const i = y * (size * 4 + 1) + 1 + x * 4
  const dx = Math.max(120 - x, 0, x - 903), dy = Math.max(120 - y, 0, y - 903)
  const inside = dx * dx + dy * dy < 120 * 120
  const page = x >= 250 && x <= 774 && y >= 190 && y <= 834
  const line = page && x >= 320 && x <= 704 && [330, 420, 510, 600, 690].some(l => y >= l && y < l + 26) && !(y >= 690 && x > 560)
  const nib = Math.abs((x - 640) - (y - 620) * 0.55) < 18 && y > 560 && y < 760 && x > 600
  const rgb = !inside ? [0, 0, 0, 0] : nib ? [217, 119, 87, 255] : line ? [24, 90, 189, 255] : page ? [248, 247, 243, 255] : [24, 90, 189, 255]
  for (let k = 0; k < 4; k++) scan[i + k] = rgb[k]
}
const crc = data => {
  let c = 0xffffffff
  for (const b of data) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ ((c & 1) ? 0xedb88320 : 0) }
  return (c ^ 0xffffffff) >>> 0
}
const chunk = (type, data) => { const t = Buffer.from(type), len = Buffer.alloc(4), sum = Buffer.alloc(4); len.writeUInt32BE(data.length); sum.writeUInt32BE(crc(Buffer.concat([t, data]))); return Buffer.concat([len, t, data, sum]) }
const header = Buffer.alloc(13); header.writeUInt32BE(size, 0); header.writeUInt32BE(size, 4); header[8] = 8; header[9] = 6
writeFileSync(new URL('icon.png', import.meta.url), Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(scan)), chunk('IEND', Buffer.alloc(0))]))
