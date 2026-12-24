import JSZip from 'jszip'
import type { Node as PMNode, Mark } from 'prosemirror-model'
import { schema } from '../../model/schema'
import { blocksFromJSON, docAttrs } from '../../model/document'
import { resolveParagraphStyle } from '../../model/styles'
import { tag, esc, w, xml, wrap, orderedXml } from './xml'
import { drawing, shapeXml, SHAPE_URI } from './drawing'
import { chartXml, chartWorkbook } from './charts'
import { blipEffects, effectList, pictureGeometry, textEffectXml } from './effects'
import { EMPTY_PNG, rasterize, rasterKey } from './raster'
import { pageBordersXml } from './pageBorders'
import { THEME_TYPE, themeXml, withThemeRefs } from './theme'
import { themeOf } from '../../model/themes'
import type { ObjectEffects } from '../../model/schema'
import { latexToOmml } from './math'
import { ControlWriter } from './controls'
import { fieldXml } from './fieldCode'
import { CUSTOM_PROPERTIES_TYPE, finalPropertyXml, protectionXml } from './protection'
import { citationXml, fieldBegin, fieldEnd, listXml, markerFieldXml, sourcesPropsXml, sourcesXml } from './references'
import { listCode, type ListAttrs } from '../../refs/listCodes'
import { findStyle } from '../../model/styles'
import { mapSections, toWordMarks } from './paragraphMarks'
import { revisionAttrs, writePara, writeRun, writeBorders, rgb, type Props } from './properties'
import { writeProofing } from './proofing'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/'
const CT = 'application/vnd.openxmlformats-officedocument.wordprocessingml.'
/** Word's current layout rules; without this the file opens in Compatibility Mode. */
const COMPAT = tag('w:compat', {}, Object.entries({ compatibilityMode: 15, overrideTableStyleFontSizeAndJustification: 1, enableOpenTypeFeatures: 1, doNotFlipMirrorIndents: 1, differentiateMultirowTableHeaders: 1 }).map(([name, value]) => tag('w:compatSetting', { 'w:name': name, 'w:uri': 'http://schemas.microsoft.com/office/word', 'w:val': value })).join(''))
/** Word asks before it updates fields, so only ask for it when a result is missing. */
function needsFieldUpdate(doc: PMNode): boolean {
  let stale = false
  doc.descendants(n => { if (n.type.name === 'toc' && (!n.attrs.entries?.length || ['toc', 'figures'].includes(n.attrs.kind) && n.attrs.showPageNumbers && n.attrs.entries.some((e: Props) => e.page == null))) stale = true; return !stale })
  return stale
}
interface Relationship { id: string; type: string; target: string; external?: boolean }
export interface DocxOptions {
  /** Write a Word template (.dotx) instead of a document. */
  template?: boolean
}
export async function exportDocx(doc: PMNode, options: DocxOptions = {}): Promise<Uint8Array> {
  doc.check()
  doc = mapSections(doc, toWordMarks)
  const zip = new JSZip(), attrs = docAttrs(doc), types = new Map<string, string>(), relationships = new Map<string, Relationship[]>(), nums = new Map(attrs.numbering.map((n, i) => [n.id, i + 1]))
  const comments = new Map(attrs.comments.map((c, i) => [c.id, i])), noteLists: Record<string, { id: number; content: PMNode[] }[]> = { footnote: [], endnote: [] }
  const theme = themeOf(attrs.settings), rasters = await rasterize(doc), mediaFiles = new Map<string, { file: string; mime: string }>()
  let imageId = 0, bookmarkId = 0, shapeId = 0, headerId = 0, chartId = 0, drawingId = 0
  const pending: Promise<void>[] = [], bookmarkRanges = new Map<string, number>()
  const commentTotals = new Map<string, Map<string, number>>(), commentSeen = new Map<string, Map<string, number>>()
  const countComments = (parent: PMNode, part: string) => {
    const counts = commentTotals.get(part) ?? new Map<string, number>()
    parent.descendants(n => { for (const m of n.marks) if (m.type.name === 'comment') counts.set(m.attrs.id, (counts.get(m.attrs.id) ?? 0) + 1) })
    commentTotals.set(part, counts)
  }
  countComments(doc, 'word/document.xml')
  const anchorName = (id: string) => String(id).startsWith('_quill_') ? String(id) : '_quill_' + String(id).replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 32)
  const addPart = (path: string, body: string, type: string) => { zip.file(path, path.startsWith('word/') && !path.includes('/charts/') ? withThemeRefs(orderedXml(body), theme) : orderedXml(body)); types.set('/' + path, type) }
  const rel = (part: string, kind: string, target: string, external = false) => { const list = relationships.get(part) ?? []; const found = list.find(r => r.type === kind && r.target === target && r.external === external); if (found) return found.id; const id = 'rId' + (list.length + 1); list.push({ id, type: kind, target, external }); relationships.set(part, list); return id }
  const run = (body: string, props = '') => tag('w:r', {}, (props ? tag('w:rPr', {}, props) : '') + body)
  const textRun = (text: string, props = '', deleted = false) => run(tag(deleted ? 'w:delText' : 'w:t', { 'xml:space': 'preserve' }, esc(text)), props)
  function markProps(marks: readonly Mark[]): string {
    const p: Props = {}; let extra = ''
    for (const m of marks) if (m.type.name === 'run_off') for (const prop of m.attrs.props as string[]) {
      const key = ({ bold: 'bold', italic: 'italic', strike: 'strike', caps: 'caps', small_caps: 'smallCaps', hidden: 'hidden', underline: 'underline', vert_align: 'vertAlign' } as Props)[prop]
      if (key) p[key] = prop === 'underline' ? 'none' : prop === 'vert_align' ? 'baseline' : false
      if (prop === 'strike') p.doubleStrike = false
    }
    for (const m of marks) switch (m.type.name) {
      case 'bold': p.bold = true; break; case 'italic': p.italic = true; break; case 'caps': p.caps = true; break; case 'small_caps': p.smallCaps = true; break; case 'hidden': p.hidden = true; break
      case 'font_family': p.fontFamily = m.attrs.name; break; case 'font_size': p.fontSize = m.attrs.size; break; case 'text_color': p.color = m.attrs.color; break; case 'highlight': p.highlight = m.attrs.color; break; case 'char_spacing': p.charSpacing = m.attrs.value; break; case 'vert_align': p.vertAlign = m.attrs.value; break
      case 'underline': delete p.underline; extra += tag('w:u', { 'w:val': m.attrs.style, 'w:color': m.attrs.color ? rgb(m.attrs.color) : undefined }); break
      case 'strike': p[m.attrs.double ? 'doubleStrike' : 'strike'] = true; break
      case 'text_effect': extra += textEffectXml(m.attrs); break
      case 'char_style': extra += w('rStyle', m.attrs.styleId); break
      case 'proofing': extra += writeProofing(m); break
    }
    for (const m of marks) if (m.type.name === 'format_change') extra += tag('w:rPrChange', revisionAttrs(m.attrs), tag('w:rPr', {}, markProps((m.attrs.before ?? []).filter((m: Props) => m.type !== 'format_change').map((m: Props) => schema.markFromJSON(m)))))
    return extra + writeRun(p)
  }
  function field(instruction: string, result: string, props = '', deleted = false): string { return fieldXml(instruction, textRun(result, props, deleted), deleted) }
  const controls = new ControlWriter()
  function media(src: string): { file: string; mime: string } | null {
    const match = /^data:([^;,]+)(?:;[^,]*)?;base64,([\s\S]+)$/.exec(src); if (!match) return null
    const known = mediaFiles.get(src); if (known) return known
    const mime = match[1], ext = ({ 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/gif': 'gif', 'image/svg+xml': 'svg', 'image/webp': 'webp', 'image/bmp': 'bmp', 'image/tiff': 'tiff', 'image/emf': 'emf', 'image/wmf': 'wmf' } as Props)[mime] ?? 'bin', file = `image${++imageId}.${ext}`
    zip.file('word/media/' + file, match[2], { base64: true, ...(/^(jpeg|png|gif|webp)$/.test(ext) ? { compression: 'STORE' as const } : {}) }); // already compressed: deflating again only takes time
    types.set('/word/media/' + file, mime)
    const out = { file, mime }; mediaFiles.set(src, out); return out
  }
  let sdtId = 910000000, textWidth = 468
  // Word has no notes-and-bibliography style: locked fields keep the text Quill formatted.
  const notesStyle = attrs.settings.bibliography?.style === 'chicago-notes'
  const refs = (part: string) => ({ run, textRun, anchorName, sdtId: () => ++sdtId, hyperlink: (url: string, body: string) => tag('w:hyperlink', { 'r:id': rel(part, 'hyperlink', url, true) }, body) })
  const codeOf = (n: PMNode) => listCode(n.attrs as ListAttrs, id => findStyle(attrs.styles, id)?.name ?? id)
  function image(n: PMNode, part: string): string {
    const a = n.attrs, original = media(a.src), svg = original?.mime === 'image/svg+xml'
    if (!original) return textRun(a.alt || '[Image]') // Never fetch external URLs during export.
    const png = rasters.get(rasterKey(a)), shown = png || svg ? media('data:image/png;base64,' + (png ?? EMPTY_PNG))! : original, embed = (file: string) => rel(part, 'image', 'media/' + file)
    const width = Math.max(1 / 12700, a.width ?? 144), height = Math.max(1 / 12700, a.height ?? 108), cx = Math.round(width * 12700), cy = Math.round(height * 12700), fx = a.effects as ObjectEffects | null
    const layer = fx?.saturation !== undefined && !svg ? tag('a:ext', { uri: '{BEBA8EAE-BF5A-486C-A8C5-ECC9F3942E4B}' }, tag('a14:imgProps', { 'xmlns:a14': 'http://schemas.microsoft.com/office/drawing/2010/main' }, tag('a14:imgLayer', { 'r:embed': embed(original.file) }, tag('a14:imgEffect', {}, tag('a14:saturation', { sat: Math.round(fx.saturation * 1000) }))))) : ''
    const ext = layer + (svg ? tag('a:ext', { uri: '{96DAC541-7B7A-43D3-8B79-37D633B846F1}' }, tag('asvg:svgBlip', { 'xmlns:asvg': 'http://schemas.microsoft.com/office/drawing/2016/SVG/main', 'r:embed': embed(original.file) })) : '')
    const crop = a.crop ? tag('a:srcRect', Object.fromEntries(['left', 'top', 'right', 'bottom'].filter(k => a.crop[k]).map(k => [k[0], Math.round(Number(a.crop[k]) * 1000)]))) : ''
    const pic = tag('pic:pic', {}, tag('pic:nvPicPr', {}, tag('pic:cNvPr', { id: 0, name: original.file, descr: a.alt }) + tag('pic:cNvPicPr')) + tag('pic:blipFill', {}, tag('a:blip', { 'r:embed': embed(shown.file) }, blipEffects(fx) + (ext ? tag('a:extLst', {}, ext) : '')) + crop + tag('a:stretch', {}, tag('a:fillRect'))) + tag('pic:spPr', {}, tag('a:xfrm', { rot: Math.round((a.rotation ?? 0) * 60000), flipH: fx?.flipH ? 1 : undefined, flipV: fx?.flipV ? 1 : undefined }, tag('a:off', { x: 0, y: 0 }) + tag('a:ext', { cx, cy })) + pictureGeometry(a) + (a.border ? tag('a:ln', { w: Math.round((a.border.width ?? .75) * 12700) }, tag('a:solidFill', {}, tag('a:srgbClr', { val: rgb(a.border.color ?? '#000000') })) + tag('a:prstDash', { val: ({ dashed: 'dash', dotted: 'dot' } as Props)[a.border.style] ?? 'solid' })) : '') + effectList(fx)))
    return run(drawing({ ...a, width, height }, ++drawingId, 'Picture ' + drawingId, 'http://schemas.openxmlformats.org/drawingml/2006/picture', pic))
  }
  function inline(n: PMNode, part: string): string {
    const a = n.attrs, props = markProps(n.marks), deleted = n.marks.some(m => m.type.name === 'deletion'); let out = ''
    switch (n.type.name) {
      case 'text': out = textRun(n.text!, props, deleted); break
      case 'tab': out = run(tag('w:tab'), props); break
      case 'hard_break': out = run(tag('w:br', { 'w:type': a.type === 'column' ? 'column' : 'textWrapping' }), props); break
      case 'field': if (a.fieldType === 'CITATION' || a.fieldType === 'XE') {
          out = a.fieldType === 'XE' ? markerFieldXml(refs(part), a.instruction) : citationXml(refs(part), a as { instruction: string; result: string; format: string | null }, props, notesStyle)
          if (deleted) out = out.replace(/(<\/?w:)(instrText|t)(?=[ >])/g, (_m, open: string, name: string) => open + (name === 't' ? 'delText' : 'delInstrText'))
          break
        }
        out = field(a.instruction || a.fieldType, a.result ?? '', props, deleted); break
      case 'bookmark': {
        if (a.kind === 'end') { const id = bookmarkRanges.get(part + ':' + a.name); if (id != null) { out = tag('w:bookmarkEnd', { 'w:id': id }); bookmarkRanges.delete(part + ':' + a.name) } }
        else { const id = bookmarkId++; out = tag('w:bookmarkStart', { 'w:id': id, 'w:name': a.name }); if (a.kind === 'start') bookmarkRanges.set(part + ':' + a.name, id); else out += tag('w:bookmarkEnd', { 'w:id': id }) }
        break
      }
      case 'footnote': { const kind = a.kind === 'endnote' ? 'endnote' : 'footnote', list = noteLists[kind], id = list.length + 1; list.push({ id, content: toWordMarks(blocksFromJSON(a.content)) }); out = run(tag(`w:${kind}Reference`, { 'w:id': id }), w('rStyle', 'FootnoteReference')); break }
      case 'image': out = image(n, part); break
      case 'equation': out = latexToOmml(a.latex, a.display); break
      case 'shape': out = run(drawing(a, ++drawingId, 'Shape', SHAPE_URI, shapeXml(a))); break
      case 'chart': out = chart(n, part); break
      case 'content_control': out = controls.xml(a, props, deleted); break
    }
    for (const m of n.marks) if (m.type.name === 'insertion' || m.type.name === 'deletion') out = tag(m.type.name === 'insertion' ? 'w:ins' : 'w:del', { 'w:id': /^\d+$/.test(m.attrs.id) ? m.attrs.id : ++shapeId, 'w:author': m.attrs.author, 'w:date': m.attrs.date || undefined }, out)
    const link = n.marks.find(m => m.type.name === 'link')
    if (link) { const href = String(link.attrs.href); out = tag('w:hyperlink', href.startsWith('#') ? { 'w:anchor': href.slice(1) } : { 'r:id': rel(part, 'hyperlink', href, true), 'w:tooltip': link.attrs.title }, out) }
    for (const m of n.marks) if (m.type.name === 'comment' && comments.has(m.attrs.id)) {
      const id = comments.get(m.attrs.id), seen = commentSeen.get(part) ?? new Map<string, number>(), count = (seen.get(m.attrs.id) ?? 0) + 1
      seen.set(m.attrs.id, count); commentSeen.set(part, seen)
      // Replies share their parent's range; Word drops comments the text never refers to.
      const ids = [id, ...attrs.comments.filter(c => c.parentId === m.attrs.id && !commentTotals.get('word/document.xml')?.has(c.id)).map(c => comments.get(c.id))]
      if (count === 1) out = ids.map(id => tag('w:commentRangeStart', { 'w:id': id })).join('') + out
      if (count === (commentTotals.get(part)?.get(m.attrs.id) ?? 1)) out += ids.map(id => tag('w:commentRangeEnd', { 'w:id': id }) + run(tag('w:commentReference', { 'w:id': id }))).join('')
    }
    return out
  }
  function chart(n: PMNode, part: string): string {
    const id = ++chartId, path = 'word/charts/chart' + id + '.xml', workbook = 'Microsoft_Excel_Worksheet' + id + '.xlsx'
    const rid = rel(part, 'chart', 'charts/chart' + id + '.xml'), dataRel = rel(path, 'package', '../embeddings/' + workbook)
    addPart(path, chartXml(n.attrs, dataRel), 'application/vnd.openxmlformats-officedocument.drawingml.chart+xml')
    const embeddedPath = 'word/embeddings/' + workbook
    types.set('/' + embeddedPath, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    pending.push(chartWorkbook(n.attrs).then(bytes => { zip.file(embeddedPath, bytes) }))
    return run(drawing(n.attrs, ++drawingId, 'Chart ' + id, 'http://schemas.openxmlformats.org/drawingml/2006/chart', tag('c:chart', { 'r:id': rid })))
  }
  function margins(name: string, p?: Props): string { return p ? tag(`w:${name}`, {}, Object.entries(p).map(([k, v]) => tag('w:' + k, { 'w:w': Math.round(Number(v) * 20), 'w:type': 'dxa' })).join('')) : '' }
  function table(n: PMNode, part: string): string {
    const a = n.attrs, grid: number[] = []; let maxCol = 0
    const occupiedUntil = new Map<number, number>(); let rowIndex = 0
    n.forEach(row => { let col = 0; row.forEach(cell => { while ((occupiedUntil.get(col) ?? 0) > rowIndex) col++; const widths = cell.attrs.colwidth; for (let i = 0; i < cell.attrs.colspan; i++) { if (widths?.[i]) grid[col + i] ??= widths[i]; occupiedUntil.set(col + i, rowIndex + cell.attrs.rowspan) } col += cell.attrs.colspan }); maxCol = Math.max(maxCol, col); rowIndex++ })
    const look: Props = {}; if (a.look) for (const [key, attr, inverse] of [['firstRow', 'firstRow', false], ['lastRow', 'lastRow', false], ['firstCol', 'firstColumn', false], ['lastCol', 'lastColumn', false], ['bandedRows', 'noHBand', true], ['bandedCols', 'noVBand', true]] as const) look['w:' + attr] = (inverse ? !a.look[key] : a.look[key]) ? 1 : 0
    const pr = w('tblStyle', a.styleId) + tag('w:tblW', { 'w:type': a.widthType ?? 'auto', 'w:w': a.width == null ? 0 : Math.round(a.width * (a.widthType === 'pct' ? 50 : 20)) }) + w('jc', a.align) + tag('w:tblInd', { 'w:w': Math.round((a.indent ?? 0) * 20), 'w:type': 'dxa' }) + tag('w:tblLayout', { 'w:type': a.layout === 'fixed' ? 'fixed' : 'autofit' }) + writeBorders('tblBorders', a.borders) + margins('tblCellMar', a.cellMargins) + tag('w:tblLook', look)
    const active = new Map<number, { remaining: number; span: number; attrs: Props }>(); const rows: string[] = []
    n.forEach(row => {
      let col = 0, cells = ''; const ra = row.attrs
      const tc = (ca: Props, body: string, merge?: string) => { let cp = ca.colspan > 1 ? w('gridSpan', ca.colspan) : ''; if (merge) cp += tag('w:vMerge', { 'w:val': merge }); if (ca.background) cp += tag('w:shd', { 'w:val': 'clear', 'w:fill': rgb(ca.background) }); cp += w('vAlign', ca.vAlign) + writeBorders('tcBorders', ca.borders) + margins('tcMar', ca.padding); if (ca.textDirection) cp += w('textDirection', ca.textDirection); return tag('w:tc', {}, tag('w:tcPr', {}, cp) + body) }
      const continuations = () => { while (active.has(col)) { const x = active.get(col)!; cells += tc(x.attrs, tag('w:p'), 'continue'); if (--x.remaining <= 0) active.delete(col); col += x.span } }
      row.forEach(cell => { continuations(); const ca = cell.attrs; cells += tc(ca, blocks(cell, part) + (cell.lastChild?.type.name === 'table' ? tag('w:p') : ''), ca.rowspan > 1 ? 'restart' : undefined); if (ca.rowspan > 1) active.set(col, { remaining: ca.rowspan - 1, span: ca.colspan, attrs: ca }); col += ca.colspan }); continuations()
      const rp = (ra.revision ? tag(ra.revision.type === 'delete' ? 'w:del' : 'w:ins', revisionAttrs(ra.revision)) : '') + (ra.height != null ? tag('w:trHeight', { 'w:val': Math.round(ra.height * 20), 'w:hRule': ra.heightRule }) : '') + (ra.header ? w('tblHeader') : '') + (ra.cantSplit ? w('cantSplit') : '')
      rows.push(tag('w:tr', {}, (rp ? tag('w:trPr', {}, rp) : '') + cells))
    })
    return tag('w:tbl', {}, tag('w:tblPr', {}, pr) + tag('w:tblGrid', {}, Array.from({ length: Math.max(grid.length, maxCol) }, (_, i) => tag('w:gridCol', { 'w:w': Math.round((grid[i] ?? 96) * 15) })).join('')) + rows.join(''))
  }
  // Text shown without a number stays without one when its style carries a list.
  const listStyles = new Set(attrs.styles.styles.filter(s => resolveParagraphStyle(attrs.styles, s.id).para.numId).map(s => s.id))
  const noList = (a: Props): string => !a.numId && listStyles.has(a.styleId) ? tag('w:numPr', {}, w('ilvl', 0) + w('numId', 0)) : ''
  function block(n: PMNode, part: string, sect = '', prefix = '', suffix = '', open = true, close = true): string {
    const a = n.attrs
    if (n.type.name === 'paragraph') { let content = prefix; n.forEach(c => { content += inline(c, part) }); content += suffix; if (a.id) { const id = bookmarkId++; content = tag('w:bookmarkStart', { 'w:id': id, 'w:name': anchorName(a.id) }) + content + tag('w:bookmarkEnd', { 'w:id': id }) } return tag('w:p', {}, tag('w:pPr', {}, writePara(a, nums) + noList(a) + sect) + content) }
    if (n.type.name === 'table') return table(n, part)
    if (n.type.name === 'page_break') { const br = run(tag('w:br', { 'w:type': 'page' })), rev = a.revision; return tag('w:p', {}, rev ? tag('w:pPr', {}, writePara({ markRevision: rev }, nums)) + tag(rev.type === 'delete' ? 'w:del' : 'w:ins', revisionAttrs(rev), br) : br) }
    if (n.type.name === 'horizontal_rule') return tag('w:p', {}, tag('w:pPr', {}, (a.revision ? writePara({ markRevision: a.revision }, nums) : '') + writeBorders('pBdr', { bottom: { style: 'single', width: .5, color: '#000000' } })))
    if (n.type.name === 'toc') return listXml(refs(part), n, codeOf(n), textWidth, { open, close, lock: a.kind === 'bibliography' && notesStyle })
    return ''
  }
  function blocks(parent: PMNode, part: string): string { let s = ''; parent.forEach(c => { s += block(c, part) }); return s }
  function watermark(): string {
    const wm = attrs.settings.watermark; if (!wm?.text) return ''
    const shape = tag('v:shapetype', { id: '_x0000_t136', coordsize: '21600,21600', 'o:spt': 136, adj: 10800, path: 'm@7,l@8,m@5,21600l@6,21600e' }, tag('v:path', { textpathok: 't' }) + tag('v:textpath', { on: 't', fitshape: 't' })) + tag('v:shape', { id: 'PowerPlusWaterMarkObjectQuill', type: '#_x0000_t136', style: `position:absolute;width:468pt;height:117pt;rotation:${wm.layout === 'diagonal' ? 315 : 0};z-index:-251654144;mso-position-horizontal:center;mso-position-horizontal-relative:margin;mso-position-vertical:center;mso-position-vertical-relative:margin`, fillcolor: wm.color, stroked: 'f', 'o:allowincell': 'f' }, tag('v:fill', { opacity: wm.opacity }) + tag('v:textpath', { style: `font-family:${wm.font};font-size:1pt`, string: wm.text }) + tag('o:lock', { 'v:ext': 'edit', text: 't', shapetype: 't' }))
    return run(tag('w:pict', {}, shape))
  }
  /** In the header's own last paragraph, so saving again and again adds none. */
  const withWatermark = (header: string): string => { const mark = watermark(); return !mark ? header : header.endsWith('</w:p>') ? header.slice(0, -6) + mark + '</w:p>' : header + tag('w:p', {}, mark) }
  let sectionIndex = 0
  function section(a: Props): string {
    const firstSection = sectionIndex++ === 0
    let out = ''
    for (const [kind, key] of [['header', 'headers'], ['footer', 'footers']]) for (const [variant, json] of Object.entries({ ...(firstSection && kind === 'header' && attrs.settings.watermark ? { default: [] } : {}), ...(a[key] ?? {}) })) {
      const filename = `${kind}${++headerId}.xml`, part = 'word/' + filename, text = toWordMarks(blocksFromJSON(json as Props[])).map(n => block(n, part)).join(''), content = kind === 'header' && variant === 'default' ? withWatermark(text) : text
      addPart(part, wrap(kind === 'header' ? 'hdr' : 'ftr', content), CT + kind + '+xml'); out += tag(`w:${kind}Reference`, { 'w:type': variant, 'r:id': rel('word/document.xml', kind, filename) })
    }
    out += w('type', a.breakType) + tag('w:pgSz', { 'w:w': Math.round(a.pageWidth * 20), 'w:h': Math.round(a.pageHeight * 20), 'w:orient': a.orientation }) + tag('w:pgMar', Object.fromEntries(Object.entries(a.margins ?? {}).map(([k, v]) => ['w:' + k, Math.round(Number(v) * 20)])))
    out += pageBordersXml(a.pageBorders)
    if (a.columns) out += tag('w:cols', { 'w:num': a.columns.count, 'w:space': Math.round(a.columns.space * 20), 'w:sep': a.columns.separator ? 1 : 0, 'w:equalWidth': a.columns.equalWidth === false ? 0 : 1 }, a.columns.equalWidth === false ? (a.columns.cols ?? []).map((c: Props) => tag('w:col', { 'w:w': Math.round(c.width * 20), 'w:space': Math.round(c.space * 20) })).join('') : '')
    if (a.lineNumbers) out += tag('w:lnNumType', { 'w:countBy': a.lineNumbers.countBy, 'w:start': a.lineNumbers.start, 'w:distance': Math.round(a.lineNumbers.distance * 20), 'w:restart': a.lineNumbers.restart })
    if (a.titlePage) out += w('titlePg'); out += tag('w:pgNumType', { 'w:start': a.pageNumberStart, 'w:fmt': a.pageNumberFormat }) + w('vAlign', a.vAlign)
    return tag('w:sectPr', {}, out)
  }
  // Word starts an INDEX field in the section before a columned index and ends it in the one after.
  const indexSection = (i: number) => { const s = i > 0 && i < doc.childCount - 1 ? doc.child(i) : null, n = s?.childCount === 1 && s.attrs.breakType === 'continuous' ? s.firstChild! : null; return n?.type.name === 'toc' && n.attrs.kind === 'index' ? n : null }
  let body = ''; doc.forEach((s, _offset, i) => { const sp = section(s.attrs), next = indexSection(i + 1), start = next ? fieldBegin(refs('word/document.xml'), codeOf(next)) : '', own = indexSection(i), end = indexSection(i - 1) ? fieldEnd(refs('word/document.xml')) : '', cols = s.attrs.columns
    textWidth = s.attrs.pageWidth - s.attrs.margins.left - s.attrs.margins.right - (s.attrs.margins.gutter || 0); if (cols?.count > 1) textWidth = (textWidth - cols.space * (cols.count - 1)) / cols.count
    if (end && s.firstChild?.type.name !== 'paragraph') body += tag('w:p', {}, end)
    s.forEach((b, _o, j) => { const last = j === s.childCount - 1 && b.type.name === 'paragraph'; body += block(b, 'word/document.xml', i < doc.childCount - 1 && last ? sp : '', j === 0 && b.type.name === 'paragraph' ? end : '', last ? start : '', !own, !own) }); if (i === doc.childCount - 1) body += sp; else if (s.lastChild?.type.name !== 'paragraph') body += tag('w:p', {}, tag('w:pPr', {}, sp) + start) })
  addPart('word/document.xml', wrap('document', (attrs.settings.pageColor ? tag('w:background', { 'w:color': rgb(attrs.settings.pageColor) }) : '') + tag('w:body', {}, body)), CT + (options.template ? 'template.main+xml' : 'document.main+xml'))
  let styles = tag('w:docDefaults', {}, tag('w:rPrDefault', {}, tag('w:rPr', {}, writeRun(attrs.styles.defaults.run) + tag('w:lang', { 'w:val': attrs.settings.language }))) + tag('w:pPrDefault', {}, tag('w:pPr', {}, writePara(attrs.styles.defaults.para, nums))))
  for (const s of attrs.styles.styles) { let content = w('name', s.name) + (s.basedOn ? w('basedOn', s.basedOn) : '') + (s.next ? w('next', s.next) : '') + (s.quick ? w('qFormat') : '') + (s.hidden ? w('hidden') : '') + (s.priority != null ? w('uiPriority', s.priority) : '') + tag('w:pPr', {}, writePara(s.para ?? {}, nums)) + tag('w:rPr', {}, writeRun(s.run ?? {}))
    if (s.table) { const t = s.table; content += tag('w:tblPr', {}, w('tblStyleRowBandSize', 1) + w('tblStyleColBandSize', 1) + writeBorders('tblBorders', t.borders) + margins('tblCellMar', t.cellMargins)); if (t.fill) content += tag('w:tcPr', {}, tag('w:shd', { 'w:fill': rgb(t.fill), 'w:val': 'clear' })); for (const [type, fill, r] of [['firstRow', t.headerFill, { bold: t.headerBold, color: t.headerColor }], ['band1Horz', t.bandFill, {}], ['firstCol', undefined, { bold: t.firstColBold }]] as const) if (fill || Object.values(r).some(v => v != null)) content += tag('w:tblStylePr', { 'w:type': type }, tag('w:rPr', {}, writeRun(r)) + (fill ? tag('w:tcPr', {}, tag('w:shd', { 'w:val': 'clear', 'w:fill': rgb(fill) })) : '')) }
    styles += tag('w:style', { 'w:type': s.type, 'w:styleId': s.id, 'w:customStyle': s.builtin ? undefined : 1, 'w:default': s.id === 'Normal' ? 1 : undefined }, content)
  }
  addPart('word/styles.xml', wrap('styles', styles), CT + 'styles+xml'); rel('word/document.xml', 'styles', 'styles.xml')
  zip.file('word/theme/theme1.xml', themeXml(theme)); types.set('/word/theme/theme1.xml', THEME_TYPE); rel('word/document.xml', 'theme', 'theme/theme1.xml')
  let numbering = ''; attrs.numbering.forEach((n, i) => { const levels = n.levels.map((l, k) => tag('w:lvl', { 'w:ilvl': k }, w('start', l.start) + w('numFmt', l.format) + w('lvlText', l.text) + w('lvlJc', l.align ?? 'left') + w('suff', l.suffix ?? 'tab') + tag('w:pPr', {}, writePara({ indentLeft: l.indent, indentFirstLine: -l.hanging })) + (l.font ? tag('w:rPr', {}, writeRun({ fontFamily: l.font })) : ''))).join(''); numbering += tag('w:abstractNum', { 'w:abstractNumId': i }, w('multiLevelType', n.kind === 'multilevel' ? 'multilevel' : 'hybridMultilevel') + (n.name ? w('name', n.name) : '') + levels) }); attrs.numbering.forEach((_, i) => { numbering += tag('w:num', { 'w:numId': i + 1 }, w('abstractNumId', i)) })
  addPart('word/numbering.xml', wrap('numbering', numbering), CT + 'numbering+xml'); rel('word/document.xml', 'numbering', 'numbering.xml')
  addPart('word/settings.xml', wrap('settings', (attrs.settings.pageColor ? w('displayBackgroundShape') : '') + w('defaultTabStop', Math.round(attrs.settings.defaultTabStop * 20)) + (attrs.settings.evenAndOddHeaders ? w('evenAndOddHeaders') : '') + (attrs.settings.trackChanges ? w('trackRevisions') : '') + protectionXml(attrs.settings) + (needsFieldUpdate(doc) ? w('updateFields', 1) : '') + COMPAT), CT + 'settings+xml'); rel('word/document.xml', 'settings', 'settings.xml')
  const fonts = new Set([attrs.styles.defaults.run.fontFamily ?? 'Aptos']); doc.descendants(n => { for (const m of n.marks) if (m.type.name === 'font_family') fonts.add(m.attrs.name) }); for (const s of attrs.styles.styles) if (s.run?.fontFamily) fonts.add(s.run.fontFamily)
  addPart('word/fontTable.xml', wrap('fonts', [...fonts].map(name => tag('w:font', { 'w:name': name })).join('')), CT + 'fontTable+xml'); rel('word/document.xml', 'fontTable', 'fontTable.xml')
  for (const kind of ['footnote', 'endnote']) if (noteLists[kind].length) { const part = `word/${kind}s.xml`; let notes = [-1, 0].map((id, i) => tag(`w:${kind}`, { 'w:type': i ? 'continuationSeparator' : 'separator', 'w:id': id }, tag('w:p', {}, run(tag(i ? 'w:continuationSeparator' : 'w:separator'))))).join(''); for (let i = 0; i < noteLists[kind].length && i < 10000; i++) { const note = noteLists[kind][i]; notes += tag(`w:${kind}`, { 'w:id': note.id }, (note.content[0]?.type.name !== 'paragraph' ? tag('w:p', {}, run(tag('w:' + kind + 'Ref'), w('vertAlign', 'superscript'))) : '') + note.content.map((n, j) => block(n, part, '', j === 0 ? run(tag('w:' + kind + 'Ref'), w('vertAlign', 'superscript')) : '')).join('')) } addPart(part, wrap(kind + 's', notes), CT + kind + 's+xml'); rel('word/document.xml', kind + 's', kind + 's.xml') }
  if (attrs.comments.length) { let content = '', extended = ''; attrs.comments.forEach((c, i) => { const pid = (i + 1).toString(16).toUpperCase().padStart(8, '0'); content += tag('w:comment', { 'w:id': i, 'w:author': c.author, 'w:initials': c.initials, 'w:date': c.date || undefined }, c.text.split('\n').map((line, k, all) => tag('w:p', k === all.length - 1 ? { 'w14:paraId': pid } : {}, textRun(line))).join('')); extended += tag('w15:commentEx', { 'w15:paraId': pid, 'w15:done': c.resolved ? 1 : 0, 'w15:paraIdParent': c.parentId && comments.has(c.parentId) ? (comments.get(c.parentId)! + 1).toString(16).toUpperCase().padStart(8, '0') : undefined }) }); addPart('word/comments.xml', wrap('comments', content), CT + 'comments+xml'); rel('word/document.xml', 'comments', 'comments.xml'); addPart('word/commentsExtended.xml', xml(`<w15:commentsEx xmlns:w15="http://schemas.microsoft.com/office/word/2012/wordml">${extended}</w15:commentsEx>`), CT + 'commentsExtended+xml'); const rid = rel('word/document.xml', 'commentsExtended', 'commentsExtended.xml'); relationships.get('word/document.xml')!.find(r => r.id === rid)!.type = 'http://schemas.microsoft.com/office/2011/relationships/commentsExtended' }
  if (attrs.settings.bibliography && (attrs.settings.bibliography.sources.length || attrs.settings.bibliography.style !== 'apa')) { let k = 1; while (zip.file(`customXml/item${k}.xml`)) k++; addPart(`customXml/item${k}.xml`, sourcesXml(attrs.settings.bibliography), 'application/xml'); addPart(`customXml/itemProps${k}.xml`, sourcesPropsXml(), 'application/vnd.openxmlformats-officedocument.customXmlProperties+xml'); rel('word/document.xml', 'customXml', `../customXml/item${k}.xml`); rel(`customXml/item${k}.xml`, 'customXmlProps', `itemProps${k}.xml`) }
  const meta = attrs.metadata; const core = Object.entries({ 'dc:title': meta.title, 'dc:subject': meta.subject, 'dc:creator': meta.author, 'cp:keywords': meta.keywords, 'dc:description': meta.description, 'cp:lastModifiedBy': meta.lastModifiedBy, 'cp:revision': meta.revision, ...(attrs.settings.markedFinal ? { 'cp:contentStatus': 'Final' } : {}) }).map(([k, v]) => tag(k, {}, esc(v))).join('') + ['created', 'modified'].map(k => tag('dcterms:' + k, { 'xsi:type': 'dcterms:W3CDTF' }, esc((meta as unknown as Props)[k]))).join('')
  addPart('docProps/core.xml', xml(`<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">${core}</cp:coreProperties>`), 'application/vnd.openxmlformats-package.core-properties+xml')
  addPart('docProps/app.xml', xml('<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Mythra Quill</Application><AppVersion>1.0</AppVersion></Properties>'), 'application/vnd.openxmlformats-officedocument.extended-properties+xml')
  if (attrs.settings.markedFinal) { zip.file('docProps/custom.xml', finalPropertyXml()); types.set('/docProps/custom.xml', CUSTOM_PROPERTIES_TYPE); rel('', 'custom-properties', 'docProps/custom.xml') }
  const glossary = controls.glossary(); if (glossary) { addPart('word/glossary/document.xml', wrap('glossaryDocument', glossary), CT + 'document.glossary+xml'); rel('word/document.xml', 'glossaryDocument', 'glossary/document.xml') }
  rel('', 'officeDocument', 'word/document.xml'); rel('', 'extended-properties', 'docProps/app.xml'); const coreId = rel('', 'core-properties', 'docProps/core.xml'); relationships.get('')!.find(r => r.id === coreId)!.type = 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties'
  await Promise.all(pending)
  for (const [part, list] of relationships) { const p = part.split('/'), filename = p.pop()!; zip.file([...p.filter(Boolean), '_rels', filename + '.rels'].join('/'), xml(tag('Relationships', { xmlns: 'http://schemas.openxmlformats.org/package/2006/relationships' }, list.map(r => tag('Relationship', { Id: r.id, Type: r.type.startsWith('http') ? r.type : REL + r.type, Target: r.target, TargetMode: r.external ? 'External' : undefined })).join('')))) }
  zip.file('[Content_Types].xml', xml(tag('Types', { xmlns: 'http://schemas.openxmlformats.org/package/2006/content-types' }, tag('Default', { Extension: 'rels', ContentType: 'application/vnd.openxmlformats-package.relationships+xml' }) + tag('Default', { Extension: 'xml', ContentType: 'application/xml' }) + [...types].map(([PartName, ContentType]) => tag('Override', { PartName, ContentType })).join(''))))
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
}







