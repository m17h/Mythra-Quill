/** Text files say nothing about their encoding: byte-order marks, then valid UTF-8, then the Windows code page. */
export function decodeText(bytes: Uint8Array, html = false): string {
  const label = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : ''
  if (label) return new TextDecoder(label).decode(bytes)
  // Notepad's old "Unicode" without a mark: every other byte of plain Latin text is zero.
  const head = bytes.subarray(0, 400); let even = 0, odd = 0
  for (let i = 0; i + 1 < head.length; i += 2) { if (!head[i]) even++; if (!head[i + 1]) odd++ }
  if (head.length > 8 && odd > head.length * .4 && !even) return new TextDecoder('utf-16le').decode(bytes)
  if (html) {
    const named = /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(new TextDecoder('windows-1252').decode(bytes.subarray(0, 2048)))?.[1]
    if (named && !/^utf-?16/i.test(named)) try { return new TextDecoder(named).decode(bytes) } catch { /* unknown name: detect below */ }
  }
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch { return new TextDecoder('windows-1252').decode(bytes) }
}
