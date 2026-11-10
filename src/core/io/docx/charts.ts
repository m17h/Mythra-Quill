import JSZip from 'jszip'
import { all, child, kids, txt, val, tag, esc, xml, parse, pathTo, type X } from './xml'
import type { Props } from './properties'

const C = 'http://schemas.openxmlformats.org/drawingml/2006/chart'
const A = 'http://schemas.openxmlformats.org/drawingml/2006/main'
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const S = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const P = 'http://schemas.openxmlformats.org/package/2006/relationships'
const cv = (name: string, value: unknown) => tag('c:' + name, { val: value })
const numeric = (n: unknown) => Number.isFinite(Number(n)) ? Number(n) : 0
function column(i: number): string { let s = ''; for (i++; i; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + (i - 1) % 26) + s; return s }

/** Editable chart caches and the embedded workbook always use the same rectangular data. */
function data(a: Props): { categories: string[]; series: { name: string; values: number[] }[] } {
  const series = (a.series ?? []).map((s: Props, i: number) => ({ name: String(s.name ?? `Series ${i + 1}`), values: (s.values ?? []).map(numeric) }))
  const count = Math.max(a.categories?.length ?? 0, ...series.map((s: { values: number[] }) => s.values.length), 0)
  return { categories: Array.from({ length: count }, (_, i) => String(a.categories?.[i] ?? i + 1)), series }
}
export function chartXml(a: Props, workbookRel: string): string {
  const d = data(a), scatter = a.chartType === 'scatter', pie = a.chartType === 'pie'
  const cache = (values: (string | number)[], number: boolean) => (number ? tag('c:formatCode', {}, 'General') : '') + cv('ptCount', values.length) + values.map((v, i) => tag('c:pt', { idx: i }, tag('c:v', {}, esc(v)))).join('')
  const ref = (name: string, col: number, values: (string | number)[], number: boolean) => tag('c:' + name, {}, tag(number ? 'c:numRef' : 'c:strRef', {}, tag('c:f', {}, `Sheet1!$${column(col)}$2:$${column(col)}$${Math.max(2, values.length + 1)}`) + tag(number ? 'c:numCache' : 'c:strCache', {}, cache(values, number))))
  const categories = scatter ? d.categories.map(numeric) : d.categories
  const series = d.series.map((s, i) => tag('c:ser', {}, cv('idx', i) + cv('order', i) + tag('c:tx', {}, tag('c:strRef', {}, tag('c:f', {}, `Sheet1!$${column(i + 1)}$1`) + tag('c:strCache', {}, cache([s.name], false)))) + ref(scatter ? 'xVal' : 'cat', 0, categories, scatter) + ref(scatter ? 'yVal' : 'val', i + 1, s.values, true) + (a.chartType === 'line' || scatter ? cv('smooth', 0) : ''))).join('')
  const kind = ['bar', 'column'].includes(a.chartType) ? 'barChart' : ['line', 'pie', 'area', 'scatter'].includes(a.chartType) ? a.chartType + 'Chart' : 'barChart'
  const options = kind === 'barChart' ? cv('barDir', a.chartType === 'bar' ? 'bar' : 'col') + cv('grouping', 'clustered') : scatter ? cv('scatterStyle', 'lineMarker') : pie ? '' : cv('grouping', 'standard')
  const axis = (id: number, cross: number, value: boolean, pos: string) => tag(value ? 'c:valAx' : 'c:catAx', {}, cv('axId', id) + tag('c:scaling', {}, cv('orientation', 'minMax')) + cv('delete', 0) + cv('axPos', pos) + (value ? tag('c:numFmt', { formatCode: 'General', sourceLinked: 1 }) : '') + cv('majorTickMark', 'none') + cv('minorTickMark', 'none') + cv('tickLblPos', 'nextTo') + cv('crossAx', cross) + cv('crosses', 'autoZero') + (value ? cv('crossBetween', 'between') : cv('auto', 1) + cv('lblAlgn', 'ctr') + cv('lblOffset', 100)))
  const axes = pie ? '' : axis(100, 200, scatter, a.chartType === 'bar' ? 'l' : 'b') + axis(200, 100, true, a.chartType === 'bar' ? 'b' : 'l')
  const title = a.title ? tag('c:title', {}, tag('c:tx', {}, tag('c:rich', {}, tag('a:bodyPr') + tag('a:lstStyle') + tag('a:p', {}, tag('a:r', {}, tag('a:t', {}, esc(a.title)))))) + tag('c:layout') + cv('overlay', 0)) : ''
  return xml(tag('c:chartSpace', { 'xmlns:c': C, 'xmlns:a': A, 'xmlns:r': R }, cv('date1904', 0) + cv('lang', 'en-US') + tag('c:chart', {}, title + cv('autoTitleDeleted', a.title ? 0 : 1) + tag('c:plotArea', {}, tag('c:layout') + tag('c:' + kind, {}, options + cv('varyColors', pie ? 1 : 0) + series + (pie ? cv('firstSliceAng', 0) : cv('axId', 100) + cv('axId', 200))) + axes) + (a.legend ? tag('c:legend', {}, cv('legendPos', 'r') + tag('c:layout') + cv('overlay', 0)) : '') + cv('plotVisOnly', 1) + cv('dispBlanksAs', 'gap')) + tag('c:externalData', { 'r:id': workbookRel }, cv('autoUpdate', 0))))
}
export async function chartWorkbook(a: Props): Promise<Uint8Array> {
  const d = data(a), scatter = a.chartType === 'scatter', zip = new JSZip()
  const cell = (row: number, col: number, value: string | number) => tag('c', { r: `${column(col)}${row}`, t: typeof value === 'number' ? undefined : 'inlineStr' }, typeof value === 'number' ? tag('v', {}, String(value)) : tag('is', {}, tag('t', { 'xml:space': 'preserve' }, esc(value))))
  const rows = tag('row', { r: 1 }, cell(1, 0, scatter ? 'X' : 'Category') + d.series.map((s, i) => cell(1, i + 1, s.name)).join('')) + d.categories.map((c, i) => tag('row', { r: i + 2 }, cell(i + 2, 0, scatter ? numeric(c) : c) + d.series.map((s, j) => s.values[i] === undefined ? '' : cell(i + 2, j + 1, s.values[i])).join(''))).join('')
  zip.file('xl/worksheets/sheet1.xml', xml(tag('worksheet', { xmlns: S }, tag('dimension', { ref: `A1:${column(d.series.length)}${d.categories.length + 1}` }) + tag('sheetData', {}, rows))))
  zip.file('xl/workbook.xml', xml(tag('workbook', { xmlns: S, 'xmlns:r': R }, tag('sheets', {}, tag('sheet', { name: 'Sheet1', sheetId: 1, 'r:id': 'rId1' })))))
  const rels = (type: string, target: string) => xml(tag('Relationships', { xmlns: P }, tag('Relationship', { Id: 'rId1', Type: R + '/' + type, Target: target })))
  zip.file('_rels/.rels', rels('officeDocument', 'xl/workbook.xml'))
  zip.file('xl/_rels/workbook.xml.rels', rels('worksheet', 'worksheets/sheet1.xml'))
  zip.file('[Content_Types].xml', xml(tag('Types', { xmlns: 'http://schemas.openxmlformats.org/package/2006/content-types' }, tag('Default', { Extension: 'rels', ContentType: 'application/vnd.openxmlformats-package.relationships+xml' }) + tag('Default', { Extension: 'xml', ContentType: 'application/xml' }) + tag('Override', { PartName: '/xl/workbook.xml', ContentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml' }) + tag('Override', { PartName: '/xl/worksheets/sheet1.xml', ContentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml' }))))
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
}
/** Word can omit caches when the source is an embedded workbook. Never follow external links. */
export async function hydrateChartCaches(chart: X, bytes: Uint8Array): Promise<void> {
  const zip = await JSZip.loadAsync(bytes), trees = new Map<string, X>(); let size = 0
  for (const [path, part] of Object.entries(zip.files)) if (!part.dir && /\.(xml|rels)$/.test(path)) {
    const source = await part.async('string'); size += source.length
    if (size > 16 * 1024 * 1024) throw new Error('Embedded chart workbook XML is too large')
    trees.set(path, parse(source))
  }
  const main = all(trees.get('_rels/.rels'), 'Relationship').find(r => r.attrs.Type?.endsWith('/officeDocument'))?.attrs.Target.replace(/^\//, '') ?? 'xl/workbook.xml'
  const p = main.split('/'), filename = p.pop()!, rels = all(trees.get([...p, '_rels', filename + '.rels'].join('/')), 'Relationship')
  const sharedPath = rels.find(r => r.attrs.Type?.endsWith('/sharedStrings'))?.attrs.Target ?? 'sharedStrings.xml', strings = all(trees.get(pathTo(main, sharedPath)), 'si').map(s => all(s, 't').map(txt).join(''))
  const sheets = new Map<string, Map<string, string>>()
  for (const sheet of all(trees.get(main), 'sheet')) {
    const relationship = rels.find(r => r.attrs.Id === sheet.attrs.id)
    if (!relationship || relationship.attrs.TargetMode === 'External') continue
    const cells = new Map<string, string>()
    for (const c of all(trees.get(pathTo(main, relationship.attrs.Target)), 'c')) {
      const value = txt(child(c, 'v'))
      cells.set(c.attrs.r?.toUpperCase(), c.attrs.t === 's' ? strings[Number(value)] ?? '' : c.attrs.t === 'inlineStr' ? all(c, 't').map(txt).join('') : value)
    }
    sheets.set(sheet.attrs.name, cells)
  }
  const make = (name: string, attrs: Record<string, string> = {}, children: X[] = [], text = ''): X => ({ name, attrs, children, text })
  const colIndex = (s: string) => [...s.toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1
  for (const ref of [...all(chart, 'numRef'), ...all(chart, 'strRef')]) {
    if (all(ref, 'pt').length) continue
    const formula = txt(child(ref, 'f')).replace(/^\[0\]/, ''), match = /^(?:'((?:[^']|'')+)'|([^!]+))!\$?([A-Z]+)\$?(\d+)(?::\$?([A-Z]+)\$?(\d+))?$/i.exec(formula)
    if (!match) continue
    const cells = sheets.get((match[1] ?? match[2]).replace(/''/g, "'")); if (!cells) continue
    const fromCol = colIndex(match[3]), toCol = colIndex(match[5] ?? match[3]), fromRow = Number(match[4]), toRow = Number(match[6] ?? match[4])
    const count = (toCol - fromCol + 1) * (toRow - fromRow + 1)
    if (count < 1 || count > 100000 || fromRow < 1 || toRow > 1048576 || toCol > 16383) continue
    const values: string[] = []
    for (let row = fromRow; row <= toRow; row++) for (let col = fromCol; col <= toCol; col++) values.push(cells.get(column(col) + row) ?? '')
    const cacheName = ref.name === 'numRef' ? 'numCache' : 'strCache'
    ref.children = ref.children.filter(c => c.name !== cacheName)
    ref.children.push(make(cacheName, {}, [make('ptCount', { val: String(values.length) }), ...values.map((value, i) => make('pt', { idx: String(i) }, [make('v', {}, [make('#text', {}, [], value)])]))]))
  }
}
export function readChart(tree?: X): Props | null {
  const plot = all(tree, 'plotArea')[0], kinds = plot?.children.filter(c => ['barChart', 'lineChart', 'pieChart', 'areaChart', 'scatterChart'].includes(c.name)) ?? []
  if (!kinds.length) return null
  const points = (x?: X) => {
    const pts = all(x, 'pt').filter(p => Number.isInteger(Number(p.attrs.idx)) && Number(p.attrs.idx) >= 0).sort((a, b) => Number(a.attrs.idx) - Number(b.attrs.idx))
    const declared = Number(all(x, 'ptCount')[0]?.attrs.val ?? 0)
    const count = Math.min(100000, Math.max(Number.isFinite(declared) ? Math.floor(declared) : 0, ...pts.map(p => Number(p.attrs.idx) + 1), 0)), out = Array<string>(count).fill('')
    for (const pt of pts) { const i = Number(pt.attrs.idx); if (i < count) out[i] = txt(child(pt, 'v')) }
    return out
  }
  const first = kinds[0], series = kinds.flatMap(k => kids(k, 'ser')).sort((a, b) => numeric(val(a, 'order')) - numeric(val(b, 'order'))), categories = points(child(series[0], 'cat') ?? child(series[0], 'xVal'))
  const title = child(all(tree, 'chart')[0], 'title')
  return { chartType: first.name === 'barChart' ? val(first, 'barDir') === 'bar' ? 'bar' : 'column' : first.name.replace('Chart', ''), title: all(title, 't').map(txt).join('') || all(title, 'v').map(txt).join(''), legend: !!all(tree, 'legend').length, categories, series: series.map(s => ({ name: txt(all(child(s, 'tx'), 'v')[0]), values: points(child(s, 'val') ?? child(s, 'yVal')).map(numeric) })) }
}
