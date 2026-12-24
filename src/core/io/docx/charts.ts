import JSZip from 'jszip'
import { all, child, kids, txt, val, tag, esc, xml, parse, pathTo, type X } from './xml'
import type { Props } from './properties'
import type { ColorReader } from './theme'
import type { ChartOptions } from '../../model/schema'
import { canStack, isRound, isSecondary, seriesColor, seriesType } from '../../model/chartData'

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
const PALETTE = ['#156082', '#e97132', '#196b24', '#0f9ed5', '#a02b93', '#4ea72e', '#7f7f7f', '#c00000']
const LEGEND: Record<string, string> = { right: 'r', left: 'l', top: 't', bottom: 'b' }
const srgb = (c: string) => tag('a:solidFill', {}, tag('a:srgbClr', { val: c.replace('#', '') }))
const txPr = (size: number, color = '#595959', rot?: number) => tag('c:txPr', {}, tag('a:bodyPr', rot === undefined ? {} : { rot, vert: 'horz' }) + tag('a:lstStyle') + tag('a:p', {}, tag('a:pPr', {}, tag('a:defRPr', { sz: size, b: 0 }, srgb(color))) + tag('a:endParaRPr', { lang: 'en-US' })))
const richTitle = (text: string, size: number, rot?: number) => tag('c:title', {}, tag('c:tx', {}, tag('c:rich', {}, tag('a:bodyPr', rot === undefined ? {} : { rot, vert: 'horz' }) + tag('a:lstStyle') + tag('a:p', {}, tag('a:pPr', {}, tag('a:defRPr', { sz: size, b: 0 }, srgb('#404040'))) + tag('a:r', {}, tag('a:rPr', { lang: 'en-US', sz: size, b: 0 }, srgb('#404040')) + tag('a:t', {}, esc(text)))))) + cv('overlay', 0))
/** c:chartSpace for a chart node. Children follow the order required by the chart schema. */
export function chartXml(a: Props, workbookRel: string): string {
  const d = data(a), o = (a.options ?? {}) as ChartOptions, type = String(a.chartType), scatter = type === 'scatter', round = isRound(type), horizontal = type === 'bar', labels = o.dataLabels ?? 'none'
  const cache = (values: (string | number)[], number: boolean) => (number ? tag('c:formatCode', {}, 'General') : '') + cv('ptCount', values.length) + values.map((v, i) => tag('c:pt', { idx: i }, tag('c:v', {}, esc(v)))).join('')
  const ref = (name: string, col: number, values: (string | number)[], number: boolean) => tag('c:' + name, {}, tag(number ? 'c:numRef' : 'c:strRef', {}, tag('c:f', {}, `Sheet1!$${column(col)}$2:$${column(col)}$${Math.max(2, values.length + 1)}`) + tag(number ? 'c:numCache' : 'c:strCache', {}, cache(values, number))))
  const categories = scatter ? d.categories.map(numeric) : d.categories, format = o.numberFormat
  const onDark = (hex: string) => { const v = parseInt(hex.slice(1), 16) || 0; return 0.299 * (v >> 16) + 0.587 * (v >> 8 & 255) + 0.114 * (v & 255) < 150 ? '#ffffff' : '#404040' }
  const dLbls = (i: number, t: string) => labels === 'none' ? '' : tag('c:dLbls', {}, (format && labels === 'value' ? tag('c:numFmt', { formatCode: format, sourceLinked: 0 }) : labels === 'percent' && round ? tag('c:numFmt', { formatCode: '0%', sourceLinked: 0 }) : '') + tag('c:spPr', {}, tag('a:noFill') + tag('a:ln', {}, tag('a:noFill'))) + txPr(900, type === 'doughnut' ? '#ffffff' : t === 'area' || (['column', 'bar'].includes(t) && (o.grouping ?? 'clustered') !== 'clustered') ? onDark(seriesColor(o, i, PALETTE)) : '#404040') + (t === 'line' || scatter ? cv('dLblPos', 't') : type === 'pie' ? cv('dLblPos', 'outEnd') : '') + cv('showLegendKey', 0) + cv('showVal', labels === 'value' || (labels === 'percent' && !round) ? 1 : 0) + cv('showCatName', labels === 'category' ? 1 : 0) + cv('showSerName', 0) + cv('showPercent', labels === 'percent' && round ? 1 : 0) + cv('showBubbleSize', 0))
  const ser = (i: number) => {
    const s = d.series[i], t = seriesType(type, o, i), color = seriesColor(o, i, PALETTE), lineLike = t === 'line' || scatter
    const look = round ? '' : tag('c:spPr', {}, t === 'line' ? tag('a:ln', { w: 28575, cap: 'rnd' }, srgb(color) + tag('a:round')) : scatter ? tag('a:ln', { w: 19050 }, tag('a:noFill')) : srgb(color))
    const marker = lineLike ? tag('c:marker', {}, t === 'line' && o.markers === false ? cv('symbol', 'none') : cv('symbol', 'circle') + cv('size', scatter ? 6 : 5) + tag('c:spPr', {}, srgb(color) + tag('a:ln', { w: 9525 }, srgb(color)))) : ''
    const points = round ? d.categories.map((_, k) => tag('c:dPt', {}, cv('idx', k) + cv('bubble3D', 0) + tag('c:spPr', {}, srgb(seriesColor({ colors: o.colors }, k, PALETTE)) + tag('a:ln', { w: 12700 }, srgb('#ffffff'))))).join('') : ''
    const trend = o.seriesOptions?.[i]?.trendline && !round && (o.grouping ?? 'clustered') === 'clustered' ? tag('c:trendline', {}, tag('c:spPr', {}, tag('a:ln', { w: 19050, cap: 'rnd' }, srgb(color) + tag('a:prstDash', { val: 'sysDot' }))) + cv('trendlineType', 'linear') + cv('dispRSqr', 0) + cv('dispEq', 0)) : ''
    return tag('c:ser', {}, cv('idx', i) + cv('order', i) + tag('c:tx', {}, tag('c:strRef', {}, tag('c:f', {}, `Sheet1!$${column(i + 1)}$1`) + tag('c:strCache', {}, cache([s.name], false)))) + look + (['column', 'bar'].includes(t) ? cv('invertIfNegative', 0) : '') + marker + points + dLbls(i, t) + trend + ref(scatter ? 'xVal' : 'cat', 0, categories, scatter) + ref(scatter ? 'yVal' : 'val', i + 1, s.values, true) + (lineLike ? cv('smooth', o.smooth ? 1 : 0) : ''))
  }
  const grouping = o.grouping ?? 'clustered'
  const group = (t: string, list: number[], ids: string) => {
    const sers = list.map(ser).join(''), kind = t === 'column' || t === 'bar' ? 'barChart' : t + 'Chart'
    const head = kind === 'barChart' ? cv('barDir', t === 'bar' ? 'bar' : 'col') + cv('grouping', grouping) : scatter ? cv('scatterStyle', 'lineMarker') : round ? '' : cv('grouping', grouping === 'clustered' ? 'standard' : grouping)
    return tag('c:' + kind, {}, head + cv('varyColors', round ? 1 : 0) + sers + (kind === 'barChart' ? cv('gapWidth', o.gapWidth ?? 50) + (grouping === 'clustered' ? o.overlap ? cv('overlap', o.overlap) : '' : cv('overlap', 100)) : '') + (kind === 'lineChart' ? cv('marker', 1) : '') + (round ? cv('firstSliceAng', 0) + (type === 'doughnut' ? cv('holeSize', o.holeSize ?? 50) : '') : ids))
  }
  const groups: string[] = [], primary = cv('axId', 100) + cv('axId', 200), second = cv('axId', 300) + cv('axId', 400), indices = d.series.map((_, i) => i); let hasSecond = false
  if (round || scatter || !indices.length) groups.push(group(['column', 'bar', 'line', 'pie', 'area', 'scatter', 'doughnut'].includes(type) ? type : 'column', indices, primary))
  // An axis pair needs at least one chart: if every series is secondary they all go on the primary axes.
  else { const onSecond = (i: number) => isSecondary(type, o, i) && !indices.every(k => isSecondary(type, o, k)); for (const sec of [false, true]) for (const t of ['area', 'column', 'bar', 'line']) { const list = indices.filter(i => seriesType(type, o, i) === t && onSecond(i) === sec); if (list.length) { groups.push(group(t, list, sec ? second : primary)); if (sec) hasSecond = true } } }
  const rule = (c = '#d9d9d9') => tag('c:spPr', {}, tag('a:ln', { w: 9525 }, srgb(c))), g = o.gridlines ?? {}, percent = grouping === 'percentStacked' && canStack(type)
  const axis = (id: number, cross: number, value: boolean, pos: string, x: { grid?: boolean; title?: string; hidden?: boolean; crosses?: string; limits?: boolean; format?: string }) => tag(value ? 'c:valAx' : 'c:catAx', {}, cv('axId', id) + tag('c:scaling', {}, cv('orientation', 'minMax') + (x.limits && o.yMax != null ? cv('max', o.yMax) : '') + (x.limits && o.yMin != null ? cv('min', o.yMin) : '')) + cv('delete', x.hidden ? 1 : 0) + cv('axPos', pos) + (x.grid ? tag('c:majorGridlines', {}, rule('#e6e6e6')) : '') + (x.title ? richTitle(x.title, 1000, pos === 'l' || pos === 'r' ? -5400000 : undefined) : '') + (value ? tag('c:numFmt', { formatCode: x.format ?? 'General', sourceLinked: x.format ? 0 : 1 }) : '') + cv('majorTickMark', 'none') + cv('minorTickMark', 'none') + cv('tickLblPos', value ? 'nextTo' : 'low') + tag('c:spPr', {}, tag('a:ln', { w: 9525 }, value && !scatter ? tag('a:noFill') : srgb('#bfbfbf'))) + txPr(900) + cv('crossAx', cross) + cv('crosses', x.crosses ?? 'autoZero') + (value ? cv('crossBetween', scatter ? 'midCat' : 'between') : cv('auto', 1) + cv('lblAlgn', 'ctr') + cv('lblOffset', 100) + cv('noMultiLvlLbl', 0)))
  const axes = round ? '' : axis(100, 200, scatter, horizontal ? 'l' : 'b', { grid: g.vertical, title: o.xTitle }) + axis(200, 100, true, horizontal ? 'b' : 'l', { grid: g.major !== false, title: o.yTitle, limits: true, format: percent ? '0%' : format }) + (hasSecond ? axis(300, 400, false, 'b', { hidden: true }) + axis(400, 300, true, 'r', { crosses: 'max', title: o.y2Title }) : '')
  const legend = a.legend ? tag('c:legend', {}, cv('legendPos', LEGEND[o.legendPosition ?? 'bottom']) + cv('overlay', 0) + txPr(900)) : ''
  return xml(tag('c:chartSpace', { 'xmlns:c': C, 'xmlns:a': A, 'xmlns:r': R }, cv('date1904', 0) + cv('lang', 'en-US') + cv('roundedCorners', 0) + tag('c:chart', {}, (a.title ? richTitle(a.title, 1400) : '') + cv('autoTitleDeleted', a.title ? 0 : 1) + tag('c:plotArea', {}, tag('c:layout') + groups.join('') + axes) + legend + cv('plotVisOnly', 1) + cv('dispBlanksAs', 'gap')) + tag('c:spPr', {}, srgb('#ffffff') + tag('a:ln', { w: 9525 }, srgb('#d9d9d9'))) + txPr(1000) + tag('c:externalData', { 'r:id': workbookRel }, cv('autoUpdate', 0))))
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
const CHART_ELEMENTS = ['barChart', 'bar3DChart', 'lineChart', 'line3DChart', 'pieChart', 'pie3DChart', 'ofPieChart', 'doughnutChart', 'areaChart', 'area3DChart', 'scatterChart']
export function readChart(tree?: X, color?: ColorReader): Props | null {
  const plot = all(tree, 'plotArea')[0], kinds = plot?.children.filter(c => CHART_ELEMENTS.includes(c.name)) ?? []
  if (!kinds.length) return null
  const points = (x?: X) => {
    const pts = all(x, 'pt').filter(p => Number.isInteger(Number(p.attrs.idx)) && Number(p.attrs.idx) >= 0).sort((a, b) => Number(a.attrs.idx) - Number(b.attrs.idx))
    const declared = Number(all(x, 'ptCount')[0]?.attrs.val ?? 0)
    const count = Math.min(100000, Math.max(Number.isFinite(declared) ? Math.floor(declared) : 0, ...pts.map(p => Number(p.attrs.idx) + 1), 0)), out = Array<string>(count).fill('')
    for (const pt of pts) { const i = Number(pt.attrs.idx); if (i < count) out[i] = txt(child(pt, 'v')) }
    return out
  }
  const typeOf = (x: X) => x.name.startsWith('bar') ? val(x, 'barDir') === 'bar' ? 'bar' : 'column' : x.name === 'ofPieChart' ? 'pie' : x.name.replace(/(3D)?Chart$/, '')
  // Combo charts: the first bar (or area) group names the chart, other series keep their own type.
  const first = kinds.find(k => k.name.startsWith('bar')) ?? kinds.find(k => k.name.startsWith('area')) ?? kinds[0], type = typeOf(first)
  const entries = kinds.flatMap(k => kids(k, 'ser').map(s => ({ s, k }))).sort((a, b) => numeric(val(a.s, 'order')) - numeric(val(b.s, 'order'))), series = entries.map(e => e.s), categories = points(child(series[0], 'cat') ?? child(series[0], 'xVal'))
  const chart = all(tree, 'chart')[0], title = child(chart, 'title'), textOf = (t?: X) => all(t, 't').map(txt).join('') || all(t, 'v').map(txt).join('')
  const autoTitle = !title && val(chart, 'autoTitleDeleted') !== '1' && series.length === 1 ? '' : textOf(title), o: ChartOptions = {}, axes = plot.children.filter(c => ['catAx', 'valAx', 'dateAx', 'serAx'].includes(c.name)), axisOf = (k: X, value: boolean) => axes.find(x => kids(k, 'axId').some(id => id.attrs.val === val(x, 'axId')) && (type === 'scatter' ? ['l', 'r'].includes(val(x, 'axPos') ?? '') === value : (x.name === 'valAx') === value))
  const grouping = val(first, 'grouping'); if (grouping === 'stacked' || grouping === 'percentStacked') o.grouping = grouping
  const fillOf = (s: X | undefined, line: boolean) => { const pr = child(s, 'spPr'), c = line ? color?.(child(child(pr, 'ln'), 'solidFill')) ?? color?.(child(child(child(s, 'marker'), 'spPr'), 'solidFill')) : color?.(child(pr, 'solidFill')) ?? color?.(all(child(pr, 'gradFill'), 'gs')[0]); return c?.hex }
  const round = isRound(type), found = round ? (() => { const pts = kids(series[0], 'dPt'); return categories.map((_, i) => fillOf(pts.find(p => Number(val(p, 'idx')) === i), false)) })() : entries.map(e => fillOf(e.s, ['line', 'scatter'].includes(typeOf(e.k))))
  if (found.length && found.every(Boolean) && found.some((c, i) => c !== PALETTE[i % PALETTE.length])) o.colors = found as string[]
  const extra = entries.map(({ s, k }): NonNullable<ChartOptions['seriesOptions']>[number] => { const t = typeOf(k), sec = axisOf(k, true) !== axisOf(first, true); return { ...(t !== type && ['column', 'line', 'area'].includes(t) && ['column', 'line', 'area'].includes(type) ? { type: t as 'line' } : {}), ...(sec ? { secondary: true } : {}), ...(child(s, 'trendline') ? { trendline: true } : {}) } })
  if (!round && extra.some(e => Object.keys(e).length)) o.seriesOptions = extra
  const pos = Object.keys(LEGEND).find(k => LEGEND[k] === (val(all(tree, 'legend')[0], 'legendPos') ?? 'r').replace('tr', 'r')); if (all(tree, 'legend').length && pos && pos !== 'bottom') o.legendPosition = pos as ChartOptions['legendPosition']
  if (!round) {
    const valueAxis = axisOf(first, true), catAxis = axisOf(first, false), second = entries.map(e => axisOf(e.k, true)).find(x => x && x !== valueAxis)
    if (textOf(child(catAxis, 'title'))) o.xTitle = textOf(child(catAxis, 'title')); if (textOf(child(valueAxis, 'title'))) o.yTitle = textOf(child(valueAxis, 'title')); if (textOf(child(second, 'title'))) o.y2Title = textOf(child(second, 'title'))
    const major = !!child(valueAxis, 'majorGridlines'), vertical = !!child(catAxis, 'majorGridlines'); if (valueAxis && (!major || vertical)) o.gridlines = { ...(major ? {} : { major: false }), ...(vertical ? { vertical: true } : {}) }
    const nf = child(valueAxis, 'numFmt')?.attrs; if (nf?.formatCode && nf.formatCode !== 'General' && !(o.grouping === 'percentStacked' && nf.formatCode === '0%')) o.numberFormat = nf.formatCode
    const sc = child(valueAxis, 'scaling'); if (val(sc, 'min') !== undefined) o.yMin = numeric(val(sc, 'min')); if (val(sc, 'max') !== undefined) o.yMax = numeric(val(sc, 'max'))
    const gap = val(first, 'gapWidth'), lap = val(first, 'overlap'); if (gap && gap !== '50') o.gapWidth = Math.min(500, numeric(gap)); if (lap && !o.grouping && lap !== '0') o.overlap = numeric(lap)
    if (series.some(s => val(s, 'smooth') === '1')) o.smooth = true
    if (entries.some(e => typeOf(e.k) === 'line') && entries.filter(e => typeOf(e.k) === 'line').every(e => val(child(e.s, 'marker'), 'symbol') === 'none')) o.markers = false
  } else if (type === 'doughnut') { const hole = numeric(val(first, 'holeSize') ?? 50); if (hole !== 50) o.holeSize = Math.min(90, Math.max(10, hole)) }
  const lab = child(series[0], 'dLbls') ?? child(first, 'dLbls'), shows = (n: string) => val(lab, n) === '1'
  if (lab && val(lab, 'delete') !== '1') { if (shows('showPercent')) o.dataLabels = 'percent'; else if (shows('showVal')) o.dataLabels = 'value'; else if (shows('showCatName')) o.dataLabels = 'category' }
  return { chartType: type, title: autoTitle, legend: !!all(tree, 'legend').length, categories, series: series.map(s => ({ name: txt(all(child(s, 'tx'), 'v')[0]), values: points(child(s, 'val') ?? child(s, 'yVal')).map(numeric) })), options: Object.keys(o).length ? o : null }
}
