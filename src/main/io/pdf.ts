/** PDF details Chromium leaves out: document properties, added as an incremental update to the finished file. */
import type { PdfOptions } from '../../shared/files'

/** "1-3, 5" as Chromium wants it, or an error that says what is wrong. Null means every page. */
export function pageRanges(text: string | undefined, pageCount = Infinity): string | null {
  const parts = (text ?? '').replace(/[–—]/g, '-').split(',').map(p => p.trim()).filter(Boolean)
  if (!parts.length) return null
  return parts.map(p => {
    const m = /^(\d+)?\s*(-)?\s*(\d+)?$/.exec(p), from = m?.[1] ? Number(m[1]) : 1, to = m?.[3] ? Number(m[3]) : m?.[2] ? pageCount : from
    if (!m || (!m[1] && !m[3]) || from < 1 || to < from) throw new Error(`“${p}” is not a page range. Type page numbers like 1-3, 5.`)
    if (from > pageCount) throw new Error(`This document has ${pageCount} page${pageCount === 1 ? '' : 's'}.`)
    const end = Math.min(to, pageCount)
    return Number.isFinite(end) ? from === end ? String(from) : `${from}-${end}` : `${from}-`
  }).join(',')
}

const hex = (s: string): string => { const b = Buffer.alloc(2 + s.length * 2); b.writeUInt16BE(0xfeff, 0); for (let i = 0; i < s.length; i++) b.writeUInt16BE(s.charCodeAt(i), 2 + i * 2); return `<${b.toString('hex')}>` }
const pdfDate = (d: Date): string => `(D:${d.toISOString().replace(/[-:T]/g, '').slice(0, 14)}Z)`

/** Title, author, subject and keywords. A file laid out differently than expected is returned as it is. */
export function withInfo(pdf: Uint8Array, info: NonNullable<PdfOptions['info']>, now = new Date()): Uint8Array {
  const b = Buffer.from(pdf.buffer, pdf.byteOffset, pdf.byteLength), tail = b.toString('latin1', Math.max(0, b.length - 4096))
  const start = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(tail), trailer = /trailer\s*<<([\s\S]*?)>>\s*startxref/.exec(tail)
  const size = /\/Size\s+(\d+)/.exec(trailer?.[1] ?? ''), root = /\/Root\s+(\d+\s+\d+\s+R)/.exec(trailer?.[1] ?? '')
  if (!start || !size || !root) return pdf
  const id = Number(size[1]), at = b.length + 1
  const values: [string, string][] = [['Title', info.title], ['Author', info.author], ['Subject', info.subject], ['Keywords', info.keywords]]
  const object = `${id} 0 obj\n<<${values.filter(([, v]) => v).map(([k, v]) => `/${k} ${hex(v)}`).join('\n')}\n/Creator ${hex('Mythra Quill')}\n/Producer (Mythra Quill)\n/CreationDate ${pdfDate(now)}\n/ModDate ${pdfDate(now)}>>\nendobj\n`
  const ids = /\/ID\s*\[[^\]]*\]/.exec(trailer![1])?.[0] ?? ''
  const end = `xref\n${id} 1\n${String(at).padStart(10, '0')} 00000 n \ntrailer\n<</Size ${id + 1}\n/Root ${root[1]}\n/Info ${id} 0 R\n/Prev ${start[1]}\n${ids}>>\nstartxref\n${at + object.length}\n%%EOF\n`
  return new Uint8Array(Buffer.concat([b, Buffer.from('\n' + object + end, 'latin1')]))
}
