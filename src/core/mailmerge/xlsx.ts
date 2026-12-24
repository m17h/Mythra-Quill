/** Reads the cell values of an .xlsx worksheet as text (shared/inline strings, numbers, dates, booleans, formula results). */
import JSZip from 'jszip'
import { all, child, kids, parse, pathTo, txt, type X } from '../io/docx/xml'
import { tableFromRows, type MergeTable } from './data'

const MAX_XML = 96 * 1024 * 1024
/** 'BC12' -> 54 (zero-based column). */
export function columnIndex(ref: string): number {
  let n = 0
  for (const c of /^[A-Z]+/i.exec(ref)?.[0].toUpperCase() ?? 'A') n = n * 26 + c.charCodeAt(0) - 64
  return n - 1
}
const BUILTIN_DATES = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58])
/** A number format shows a date/time when a d, m, y, h or s is left outside literals, colours and conditions. */
export const isDateFormat = (code: string): boolean => /[dmyhs]/i.test(code.split(';')[0].replace(/"[^"]*"|\\.|_.|\*.|\[(?!h+\]|m+\]|s+\])[^\]]*\]/gi, '').replace(/general/gi, ''))
/** Excel serial -> 'M/d/yyyy', with 'h:mm:ss AM/PM' when there is a time part (what Word receives from Excel). */
export function serialToText(serial: number, date1904 = false): string {
  let days = Math.floor(serial), seconds = Math.round((serial - days) * 86400)
  if (seconds === 86400) { days++; seconds = 0 }
  const time = () => { const h = Math.floor(seconds / 3600); return `${h % 12 || 12}:${String(Math.floor(seconds / 60) % 60).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}` }
  if (!date1904 && days <= 0) return seconds || days === 0 ? time() : String(serial)
  // 1900 system: serial 60 is the non-existent 29 Feb 1900, so earlier serials are one day later than the epoch suggests.
  const d = new Date(Date.UTC(date1904 ? 1904 : 1899, date1904 ? 0 : 11, date1904 ? 1 : 30) + (days + (!date1904 && days < 60 ? 1 : 0)) * 86400000)
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}/${d.getUTCFullYear()}${seconds ? ' ' + time() : ''}`
}
/** 0.1+0.2 style noise: Excel shows at most 15 significant digits. */
const numberText = (raw: string): string => { const n = Number(raw); return raw === '' || !Number.isFinite(n) ? raw : Math.abs(n) >= 1e15 || Number.isInteger(n) ? String(n) : String(Number(n.toPrecision(15))) }
const richText = (x: X | undefined): string => x ? kids(x, 't').map(txt).join('') + kids(x, 'r').map(r => kids(r, 't').map(txt).join('')).join('') : ''

export async function readWorkbook(bytes: Uint8Array, sheetName?: string): Promise<{ table: MergeTable; sheets: string[]; sheet: string }> {
  let zip: JSZip
  try { zip = await JSZip.loadAsync(bytes) } catch { throw new Error('This is not an Excel workbook, or it is protected with a password.') }
  const part = async (path: string): Promise<X | undefined> => {
    const file = zip.file(path); if (!file) return undefined
    const xml = await file.async('string')
    if (xml.length > MAX_XML) throw new Error('This workbook is too large.')
    return parse(xml)
  }
  const rels = all(await part('_rels/.rels'), 'Relationship').find(r => r.attrs.Type?.endsWith('/officeDocument'))
  const main = rels ? pathTo('', rels.attrs.Target) : 'xl/workbook.xml'
  const workbook = all(await part(main), 'workbook')[0]
  if (!workbook) throw new Error('This is not an Excel workbook, or it is protected with a password.')
  const dir = main.split('/'), file = dir.pop()!
  const targets = new Map(all(await part([...dir, '_rels', file + '.rels'].join('/')), 'Relationship').map(r => [r.attrs.Id, { type: r.attrs.Type ?? '', path: pathTo(main, r.attrs.Target) }]))
  const sheets = kids(child(workbook, 'sheets'), 'sheet').filter(s => targets.get(s.attrs.id)?.type.endsWith('/worksheet'))
  if (!sheets.length) throw new Error('The workbook has no worksheets.')
  const visible = sheets.filter(s => !s.attrs.state || s.attrs.state === 'visible')
  const chosen = sheetName ? sheets.find(s => s.attrs.name === sheetName) : visible[0] ?? sheets[0]
  if (!chosen) throw new Error(`There is no sheet named "${sheetName}".`)
  const partOf = (kind: string) => [...targets.values()].find(t => t.type.endsWith('/' + kind))?.path
  const shared = kids(all(await part(partOf('sharedStrings') ?? ''), 'sst')[0], 'si').map(richText)
  const styles = all(await part(partOf('styles') ?? ''), 'styleSheet')[0]
  const formats = new Map(kids(child(styles, 'numFmts'), 'numFmt').map(f => [Number(f.attrs.numFmtId), f.attrs.formatCode ?? '']))
  const dateStyle = kids(child(styles, 'cellXfs'), 'xf').map(xf => { const id = Number(xf.attrs.numFmtId ?? 0); return formats.has(id) ? isDateFormat(formats.get(id)!) : BUILTIN_DATES.has(id) })
  const date1904 = ['1', 'true'].includes(child(workbook, 'workbookPr')?.attrs.date1904 ?? '')
  const rows: string[][] = []
  for (const row of kids(child(all(await part(targets.get(chosen.attrs.id)!.path), 'worksheet')[0], 'sheetData'), 'row')) {
    const cells: string[] = []
    let next = 0
    for (const c of kids(row, 'c')) {
      const col = c.attrs.r ? columnIndex(c.attrs.r) : next
      next = col + 1
      const raw = txt(child(c, 'v')), type = c.attrs.t ?? 'n'
      cells[col] = type === 's' ? shared[Number(raw)] ?? '' : type === 'inlineStr' ? richText(child(c, 'is')) : type === 'b' ? (raw === '1' ? 'TRUE' : 'FALSE') : type === 'str' || type === 'e' ? raw
        : type === 'd' ? (/^\d{4}-\d\d-\d\d/.test(raw) ? `${Number(raw.slice(5, 7))}/${Number(raw.slice(8, 10))}/${raw.slice(0, 4)}` : raw)
          : raw !== '' && dateStyle[Number(c.attrs.s ?? 0)] && Number.isFinite(Number(raw)) ? serialToText(Number(raw), date1904) : numberText(raw)
    }
    const line = Array.from(cells, v => (v ?? '').trim())
    // Title rows above the header are not guessed at: like Word, the first row with content holds the names.
    if (line.some(Boolean)) rows.push(line)
  }
  if (!rows.length) throw new Error(`The sheet "${chosen.attrs.name}" is empty.`)
  return { table: tableFromRows(rows), sheets: sheets.map(s => s.attrs.name), sheet: chosen.attrs.name }
}
