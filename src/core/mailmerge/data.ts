/**
 * Recipient data for mail merge: reading delimited text (.csv/.tsv/.txt) and .json into a plain table.
 * Spreadsheets are in xlsx.ts. Everything is text, as in Word: number and date switches parse it again.
 */
export interface MergeTable { fields: string[]; rows: string[][] }
export const MAX_RECORDS = 100_000
export const MAX_FIELDS = 255

/** Decode a text file: BOM first, then BOM-less UTF-16 (zero bytes), then strict UTF-8, else Windows-1252. */
export function decodeText(bytes: Uint8Array): string {
  const decode = (encoding: string, b: Uint8Array, fatal = false) => new (globalThis as unknown as { TextDecoder: new (e: string, o?: object) => { decode(b: Uint8Array): string } }).TextDecoder(encoding, { fatal }).decode(b)
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return decode('utf-8', bytes.subarray(3))
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return decode('utf-16le', bytes.subarray(2))
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return decode('utf-16be', bytes.subarray(2))
  const sample = bytes.subarray(0, 4000)
  let even = 0, odd = 0
  sample.forEach((b, i) => { if (!b) { if (i % 2) odd++; else even++ } })
  if (sample.length > 3 && odd > sample.length / 5) return decode('utf-16le', bytes)
  if (sample.length > 3 && even > sample.length / 5) return decode('utf-16be', bytes)
  try { return decode('utf-8', bytes, true) } catch { return decode('windows-1252', bytes) }
}

/** The separator that splits the first lines into the most consistent number of columns. */
export function detectDelimiter(text: string): string {
  const head = text.slice(0, 64 * 1024)
  let best = ',', bestScore = 0
  for (const d of [',', ';', '\t', '|']) {
    const rows = parseDelimited(head, d).slice(0, 20)
    if (head.length < text.length) rows.pop()
    const width = rows[0]?.length ?? 0
    if (width < 2) continue
    const same = rows.filter(r => r.length === width).length / rows.length
    const score = same * 10 + Math.min(width, 50) / 50
    if (score > bestScore) { bestScore = score; best = d }
  }
  return best
}

/** RFC 4180 with the usual leniency: quoted fields may hold separators, line breaks and doubled quotes. */
export function parseDelimited(text: string, delimiter = detectDelimiter(text)): string[][] {
  const rows: string[][] = []
  let row: string[] = [], cell = '', quoted = false, wasQuoted = false
  const endCell = () => { row.push(wasQuoted ? cell : cell.trim()); cell = ''; wasQuoted = false }
  const endRow = () => { endCell(); if (row.length > 1 || row[0] !== '') rows.push(row); row = [] }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c !== '"') { cell += c === '\r' ? (text[i + 1] === '\n' ? '' : '\n') : c; continue }
      if (text[i + 1] === '"') { cell += '"'; i++ } else quoted = false
    } else if (c === '"' && !cell.trim() && !wasQuoted) { cell = ''; quoted = true; wasQuoted = true }
    else if (c === delimiter) endCell()
    else if (c === '\n') endRow()
    else if (c === '\r') { if (text[i + 1] !== '\n') endRow() }
    else if (!(wasQuoted && /\s/.test(c))) cell += c
  }
  if (cell || row.length || wasQuoted) endRow()
  return rows
}

/** First row = field names. Blank names become F1, F2... as in Word; repeated names get a number. */
export function tableFromRows(rows: string[][]): MergeTable {
  if (!rows.length) throw new Error('The recipient list is empty.')
  const width = Math.max(...rows.slice(0, 1000).map(r => r.length))
  if (width > MAX_FIELDS) throw new Error(`A recipient list can have up to ${MAX_FIELDS} columns.`)
  const used = new Set<string>()
  const fields = Array.from({ length: width }, (_, i) => {
    const base = (rows[0][i] ?? '').replace(/\s+/g, ' ').trim() || `F${i + 1}`
    let name = base
    for (let n = 1; used.has(name.toLowerCase()); n++) name = `${base}${n}`
    used.add(name.toLowerCase())
    return name
  })
  const body = rows.slice(1).filter(r => r.some(c => c !== ''))
  if (body.length > MAX_RECORDS) throw new Error(`A recipient list can have up to ${MAX_RECORDS.toLocaleString('en-US')} records.`)
  return { fields, rows: body.map(r => fields.map((_, i) => r[i] ?? '')) }
}

const text = (v: unknown): string => v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)
/** An array of objects, or an array of arrays whose first row is the header. `{ "people": [...] }` wrappers are unwrapped. */
export function tableFromJson(source: string): MergeTable {
  let data: unknown
  try { data = JSON.parse(source) } catch { throw new Error('This file is not valid JSON.') }
  if (data && typeof data === 'object' && !Array.isArray(data)) data = Object.values(data).find(v => Array.isArray(v)) ?? [data]
  if (!Array.isArray(data) || !data.length) throw new Error('The JSON file needs a list (array) of records.')
  if (Array.isArray(data[0])) return tableFromRows((data as unknown[][]).map(r => Array.isArray(r) ? r.map(text) : [text(r)]))
  return tableFromObjects(data as Record<string, unknown>[])
}
/** Rows given as objects (JSON files and the Claude tools). Field order = first appearance. */
export function tableFromObjects(records: Record<string, unknown>[]): MergeTable {
  if (records.some(r => !r || typeof r !== 'object')) throw new Error('Every record must be an object with named fields.')
  const names = new Map<string, number>()
  for (const r of records) for (const k of Object.keys(r)) if (!names.has(k)) names.set(k, names.size)
  if (!names.size) throw new Error('The records have no fields.')
  return tableFromRows([[...names.keys()], ...records.map(r => [...names.keys()].map(k => text(r[k])))])
}

export function tableToCsv(table: MergeTable): string {
  const cell = (s: string) => /[",\r\n]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  return [table.fields, ...table.rows].map(r => r.map(cell).join(',')).join('\r\n') + '\r\n'
}

/** Read a data file by extension. `sheet` picks an .xlsx worksheet. */
export async function readMergeFile(name: string, bytes: Uint8Array, sheet?: string): Promise<{ table: MergeTable; sheets: string[]; sheet: string | null }> {
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? ''
  if (ext === 'xlsx' || ext === 'xlsm') { const { readWorkbook } = await import('./xlsx'); return readWorkbook(bytes, sheet) }
  if (ext === 'xls') throw new Error('Old .xls workbooks are not supported. Save the workbook as .xlsx or .csv first.')
  const source = decodeText(bytes)
  const table = ext === 'json' ? tableFromJson(source) : tableFromRows(parseDelimited(source, ext === 'tsv' ? '\t' : undefined))
  return { table, sheets: [], sheet: null }
}
