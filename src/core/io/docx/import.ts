import JSZip from 'jszip'
import type { Node as PMNode, Mark } from 'prosemirror-model'
import { EditorState } from 'prosemirror-state'
import { schema } from '../../model/schema'
import { resolveTableStyle } from '../../model/styles'
import { defaultDocAttrs, defaultSectionAttrs } from '../../model/document'
import { withBlockIds } from '../../model/state'
import { orderedLevels, type NumberingDef, type LevelDef } from '../../model/numbering'
import { parse, all, child, kids, val, txt, on, pathTo, type X } from './xml'
import { readGeometry } from './drawing'
import { readChart, hydrateChartCaches } from './charts'
import { readProofing, settleLanguage } from './proofing'
import { ommlToLatex } from './math'
import { normalizeParts } from './normalize'
import { fieldTypeOf, parseHyperlink } from '../fieldCodes'
import { unicodeBullets, unicodeSymbols } from '../symbols'
import { isFormField, readControl, readFormField, readPlaceholders, unwrapBlocks, unwrapped, withoutPlaceholderColor } from './controls'
import { nestedSimple } from './fieldCode'
import { readProtection } from './protection'
import { readRevision, readPara, readRun, readStyles, readBorders, styleId, type Props } from './properties'
const node = (name: string, attrs: Props = {}, content: PMNode[] = [], marks: readonly Mark[] = []) => schema.nodes[name].create(attrs, content, marks as Mark[])
const para = () => node('paragraph')
const bytesBase64 = (bytes: Uint8Array) => { const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'; let s = ''; for (let i = 0; i < bytes.length; i += 3) { const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0); s += chars[n >>> 18] + chars[(n >>> 12) & 63] + (i + 1 < bytes.length ? chars[(n >>> 6) & 63] : '=') + (i + 2 < bytes.length ? chars[n & 63] : '=') } return s }
function marksFor(x?: X): Mark[] {
  const p = readRun(x), m: Mark[] = [], add = (type: string, attrs?: Props) => m.push(schema.marks[type].create(attrs))
  for (const [k, type] of Object.entries({ bold: 'bold', italic: 'italic', caps: 'caps', smallCaps: 'small_caps', hidden: 'hidden' })) if (p[k]) add(type)
  for (const [k, type, attr] of [['fontFamily', 'font_family', 'name'], ['fontSize', 'font_size', 'size'], ['color', 'text_color', 'color'], ['highlight', 'highlight', 'color'], ['charSpacing', 'char_spacing', 'value'], ['vertAlign', 'vert_align', 'value']]) if (p[k] != null && !(k === 'vertAlign' && p[k] === 'baseline')) add(type, { [attr]: p[k] })
  if (p.underline && !['none', '0', 'false', 'off'].includes(p.underline)) add('underline', { style: p.underline, color: child(x, 'u')?.attrs.color ? '#' + child(x, 'u')!.attrs.color : null })
  if (p.strike || p.doubleStrike) add('strike', { double: !!p.doubleStrike })
  if (val(x, 'rStyle')) add('char_style', { styleId: styleId(val(x, 'rStyle')) })
  const off: string[] = []
  for (const [k, type] of Object.entries({ bold: 'bold', italic: 'italic', caps: 'caps', smallCaps: 'small_caps', hidden: 'hidden' })) if (p[k] === false) off.push(type)
  if (p.underline === 'none' || ['0', 'false', 'off'].includes(p.underline)) off.push('underline')
  if ((p.strike === false || p.doubleStrike === false) && !p.strike && !p.doubleStrike) off.push('strike')
  if (p.vertAlign === 'baseline') off.push('vert_align')
  if (off.length) add('run_off', { props: off })
  m.push(...readProofing(x))
  const change = child(x, 'rPrChange')
  if (change) add('format_change', { ...readRevision(change), before: marksFor(child(change, 'rPr')).filter(m => m.type.name !== 'format_change').map(m => m.toJSON()) })
  return m
}
/** Fields whose result is blocks of its own; every other field keeps its result as text. */
const tocLevel = (n: PMNode): boolean => n.type.name === 'bookmark' && /^__toc_(level|ref)_/.test(n.attrs.name)
const BLOCK_FIELDS = new Set(['TOC', 'INDEX', 'BIBLIOGRAPHY', 'TOA'])
/** altChunk: another document embedded whole, merged by Word when it opens the file. */
async function readChunks(zip: JSZip, parts: Map<string, X>, relationships: (part: string) => Map<string, { target: string }>): Promise<Map<string, PMNode[]>> {
  const out = new Map<string, PMNode[]>()
  for (const [path, tree] of parts) for (const c of all(tree, 'altChunk')) {
    const file = zip.file(relationships(path).get(c.attrs.id)?.target ?? ''); if (!file) continue
    const { importDocument } = await import('../index'), name = file.name.toLowerCase()
    try {
      const doc = await importDocument(await file.async('uint8array'), /\.docx$/.test(name) ? 'docx' : /\.rtf$/.test(name) ? 'rtf' : /\.html?$/.test(name) ? 'html' : 'txt')
      const blocks: PMNode[] = []; doc.forEach(s => s.forEach(b => { blocks.push(b) })); out.set(path + ':' + c.attrs.id, blocks)
    } catch { out.set(path + ':' + c.attrs.id, []) }
  }
  return out
}
export async function importDocx(bytes: Uint8Array): Promise<PMNode> {
  const zip = await JSZip.loadAsync(bytes)
  // Bound inflated input to avoid accidental zip bombs without depending on Node APIs.
  let size = 0
  const parts = new Map<string, X>(), media = new Map<string, string>()
  for (const [name, f] of Object.entries(zip.files)) {
    if (f.dir) continue
    if (/\.(xml|rels)$/i.test(name)) {
      const s = await f.async('string'); size += s.length; if (size > 64 * 1024 * 1024) throw new Error('Document XML is too large')
      try { parts.set(name, parse(s)) } catch (error) {
        // An unreadable chart must not discard the document's AlternateContent picture fallback.
        if (!/\/charts\/[^/]+\.xml$/i.test(name)) throw error
      }
    }
    else if (name.startsWith('word/media/')) { const data = await f.async('uint8array'); size += data.length; if (size > 128 * 1024 * 1024) throw new Error('Document media is too large'); const ext = name.split('.').at(-1)!.toLowerCase(); media.set(name, `data:${({ jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', svg: 'image/svg+xml', emf: 'image/emf', wmf: 'image/wmf', tif: 'image/tiff', tiff: 'image/tiff', bmp: 'image/bmp', webp: 'image/webp' } as Props)[ext] ?? 'application/octet-stream'};base64,${bytesBase64(data)}`) }
  }
  const relationships = (part: string): Map<string, { target: string; external: boolean; type: string }> => {
    const a = part.split('/'); const file = a.pop()!; const root = parts.get(part === '_root.xml' ? '_rels/.rels' : [...a, '_rels', file + '.rels'].join('/'))
    return new Map(all(root, 'Relationship').map(r => [r.attrs.Id, { target: r.attrs.TargetMode === 'External' ? r.attrs.Target : pathTo(part, r.attrs.Target), external: r.attrs.TargetMode === 'External', type: r.attrs.Type ?? '' }]))
  }
  for (const [path, tree] of parts) if (/\/charts\/[^/]+\.xml$/i.test(path)) {
    if (![...all(tree, 'numRef'), ...all(tree, 'strRef')].some(ref => !all(ref, 'pt').length)) continue
    const external = all(tree, 'externalData')[0], source = external ? relationships(path).get(external.attrs.id) : undefined
    const workbook = source && !source.external ? zip.file(source.target) : null
    if (workbook) {
      try { const bytes = await workbook.async('uint8array'); if (bytes.length <= 32 * 1024 * 1024) await hydrateChartCaches(tree, bytes) } catch { /* A damaged workbook must not discard any usable chart caches. */ }
    }
  }
  normalizeParts(parts, relationships)
  const main = [...relationships('_root.xml').values()].find(r => r.type.endsWith('/officeDocument'))?.target ?? 'word/document.xml'
  const root = all(parts.get(main), 'body')[0]; if (!root) throw new Error('This package contains no Word document body')
  const rels = relationships(main)
  const partFor = (kind: string) => [...rels.values()].find(r => r.type.endsWith('/' + kind))?.target ?? 'word/' + kind + '.xml'
  // Resolve theme-bound fonts/colours before mapping properties to concrete model values.
  const themePath = [...rels.values()].find(r => r.type.endsWith('/theme'))?.target ?? 'word/theme/theme1.xml'
  const theme = parts.get(themePath), scheme = all(theme, 'clrScheme')[0], themeColors = new Map(scheme?.children.map(c => [c.name, c.children[0]?.name === 'sysClr' ? c.children[0]?.attrs.lastClr : c.children[0]?.attrs.val]) ?? [])
  const major = all(all(theme, 'majorFont')[0], 'latin')[0]?.attrs.typeface, minor = all(all(theme, 'minorFont')[0], 'latin')[0]?.attrs.typeface
  const themeColor = (key?: string, tint?: string, shade?: string) => {
    const base = themeColors.get(({ dark1: 'dk1', light1: 'lt1', dark2: 'dk2', light2: 'lt2', text1: 'dk1', text2: 'dk2', background1: 'lt1', background2: 'lt2' } as Props)[key ?? ''] ?? key ?? '')
    if (!base || !/^[a-f\d]{6}$/i.test(base)) return undefined
    return [0, 2, 4].map(i => { let value = parseInt(base.slice(i, i + 2), 16); if (shade) value *= parseInt(shade, 16) / 255; if (tint) value += (255 - value) * (1 - parseInt(tint, 16) / 255); return Math.round(value).toString(16).padStart(2, '0') }).join('')
  }
  for (const tree of parts.values()) {
    for (const font of all(tree, 'rFonts')) for (const key of ['ascii', 'hAnsi', 'eastAsia', 'cs']) { const bound = font.attrs[key + 'Theme']; if (bound && !font.attrs[key]) { const family = bound.startsWith('major') ? major : minor; if (family) font.attrs[key] = family } }
    const visit = (x: X) => { if (x.attrs.themeColor) { const color = themeColor(x.attrs.themeColor, x.attrs.themeTint, x.attrs.themeShade); if (color) x.attrs[x.name === 'color' ? 'val' : 'color'] = color } if (x.attrs.themeFill) { const fill = themeColor(x.attrs.themeFill, x.attrs.themeFillTint, x.attrs.themeFillShade); if (fill) x.attrs.fill = fill } x.children.forEach(visit) }; visit(tree)
  }
  const attrs = defaultDocAttrs()
  attrs.styles = readStyles(all(parts.get(partFor('styles')), 'styles')[0])
  const language = child(child(child(all(parts.get(partFor('styles')), 'styles')[0], 'docDefaults'), 'rPrDefault'), 'rPr')?.children.find(c => c.name === 'lang')?.attrs.val
  if (language) attrs.settings.language = language
  attrs.settings.language = settleLanguage(root, [...parts].filter(([name]) => name !== partFor('styles')).map(([, tree]) => tree), attrs.settings.language)
  const numbering = all(parts.get(partFor('numbering')), 'numbering')[0]
  const level = (x: X, base?: LevelDef): LevelDef => { const p = readPara(child(x, 'pPr')); return { ...(base ?? orderedLevels()[Number(x.attrs.ilvl) || 0]), format: (val(x, 'numFmt') ?? base?.format ?? 'decimal') as LevelDef['format'], text: val(x, 'lvlText') ?? base?.text ?? '%1.', start: Number(val(x, 'start') ?? base?.start ?? 1), indent: p.indentLeft ?? base?.indent ?? 36, hanging: -(p.indentFirstLine ?? -(base?.hanging ?? 18)), align: (val(x, 'lvlJc') ?? base?.align ?? 'left') as LevelDef['align'], suffix: (val(x, 'suff') ?? base?.suffix ?? 'tab') as LevelDef['suffix'], ...(readRun(child(x, 'rPr')).fontFamily ? { font: readRun(child(x, 'rPr')).fontFamily } : {}) } }
  const abstracts = new Map(kids(numbering, 'abstractNum').map(a => { const levels = orderedLevels(); for (const l of kids(a, 'lvl')) levels[Number(l.attrs.ilvl) || 0] = level(l); return [a.attrs.abstractNumId, levels] }))
  const nums: NumberingDef[] = kids(numbering, 'num').map(n => { const levels = (abstracts.get(val(n, 'abstractNumId')!) ?? orderedLevels()).map(l => ({ ...l })); for (const o of kids(n, 'lvlOverride')) { const i = Number(o.attrs.ilvl) || 0; if (child(o, 'lvl')) levels[i] = level(child(o, 'lvl')!, levels[i]); if (val(o, 'startOverride')) levels[i].start = Number(val(o, 'startOverride')) } const abstract = kids(numbering, 'abstractNum').find(a => a.attrs.abstractNumId === val(n, 'abstractNumId')); return { id: n.attrs.numId, kind: val(abstract, 'multiLevelType') === 'multilevel' ? 'multilevel' : levels[0].format === 'bullet' ? 'bullet' : 'ordered', levels, ...(val(abstract, 'name') ? { name: val(abstract, 'name') } : {}) } })
  unicodeBullets(nums)
  if (nums.length) attrs.numbering = nums
  const settings = all(parts.get(partFor('settings')), 'settings')[0]
  attrs.settings = { ...attrs.settings, trackChanges: on(child(settings, 'trackRevisions')), evenAndOddHeaders: on(child(settings, 'evenAndOddHeaders')), defaultTabStop: Number(val(settings, 'defaultTabStop') ?? 720) / 20 }
  Object.assign(attrs.settings, readProtection(settings, parts.get('docProps/custom.xml')))
  const placeholders = readPlaceholders(parts.get([...rels.values()].find(r => r.type.endsWith('/glossaryDocument'))?.target ?? 'word/glossary/document.xml'))
  const core = all(parts.get('docProps/core.xml'), 'coreProperties')[0]
  for (const [key, name] of Object.entries({ title: 'title', subject: 'subject', author: 'creator', keywords: 'keywords', description: 'description', created: 'created', modified: 'modified', lastModifiedBy: 'lastModifiedBy', revision: 'revision' })) { const value = txt(child(core, name)); if (value) (attrs.metadata as unknown as Props)[key] = key === 'revision' ? Number(value) || 1 : value }
  const background = all(parts.get(main), 'background')[0]?.attrs.color
  if (background && background !== 'auto') attrs.settings.pageColor = '#' + background
  for (const [path, part] of parts) if (/word\/header[^/]*\.xml$/.test(path)) {
    const shape = all(part, 'shape').find(s => all(s, 'textpath').length)
    if (shape) { const textpath = all(shape, 'textpath')[0], fill = all(shape, 'fill')[0], style = shape.attrs.style ?? ''; attrs.settings.watermark = { text: textpath.attrs.string ?? '', color: shape.attrs.fillcolor ?? '#bfbfbf', font: /font-family:["']?([^;"']+)/.exec(textpath.attrs.style ?? '')?.[1] ?? 'Calibri', opacity: Number(fill?.attrs.opacity ?? .5), layout: /rotation:(315|-45)/.test(style) ? 'diagonal' : 'horizontal' }; break }
  }
  const partComments = new Map<string, Set<string>>()
  const comments = all(parts.get(partFor('comments')), 'comment')
  const extended = all(parts.get('word/commentsExtended.xml'), 'commentEx')
  const paraIds = new Map(comments.map(c => [all(c, 'p').at(-1)?.attrs.paraId, c.attrs.id]))
  attrs.comments = comments.map(c => { const ext = extended.find(e => e.attrs.paraId === all(c, 'p').at(-1)?.attrs.paraId); return { id: c.attrs.id, author: c.attrs.author ?? '', initials: c.attrs.initials ?? '', date: c.attrs.date ?? '', text: all(c, 'p').map(p => all(p, 't').map(txt).join('')).join('\n'), resolved: ext?.attrs.done === '1', parentId: paraIds.get(ext?.attrs.paraIdParent) ?? null } })
  const bookmarkInfo = new Map<string, Map<string, { name: string; point: boolean }>>()
  for (const [path, tree] of parts) {
    const info = new Map<string, { name: string; point: boolean }>()
    const inspect = (x: X) => { x.children.forEach((c, i) => { if (c.name === 'bookmarkStart') { const next = x.children.slice(i + 1).find(n => n.name !== '#text'); info.set(c.attrs.id, { name: c.attrs.name, point: next?.name === 'bookmarkEnd' && next.attrs.id === c.attrs.id }) } inspect(c) }) }
    inspect(tree); bookmarkInfo.set(path, info)
  }
  const oldLayout = Number(all(settings, 'compatSetting').find(c => c.attrs.name === 'compatibilityMode')?.attrs.val ?? 12) < 15
  const noteBusy = new Set<string>()
  const chunks = await readChunks(zip, parts, relationships)
  type FieldState = { instruction: string; result: PMNode[]; separate: boolean; depth: number; form?: X; /** Depth of a nested field whose cached result is being skipped. */ muted?: number }
  const unfinishedFields = new Map<string, FieldState>()
  const tocCache = new WeakMap<PMNode, Props[]>()
  function inlines(x: X, part: string, inherited: Mark[] = []): PMNode[] {
    const out: PMNode[] = [], r = relationships(part)
    const activeComments = partComments.get(part) ?? new Set<string>()
    partComments.set(part, activeComments)
    const push = (n: PMNode) => out.push(n)
    let field: FieldState | null = unfinishedFields.get(part) ?? null
    unfinishedFields.delete(part)
    const level = Number(/^TOC([1-9])$/.exec(readPara(child(x, 'pPr')).styleId ?? '')?.[1] ?? 1)
    if (field?.separate && field.result.length && x.name === 'p') field.result.push(node('bookmark', { name: '__toc_level_' + level }))
    const emit = (n: PMNode) => { if (field) { if (field.separate) { if (!field.result.length) field.result.push(node('bookmark', { name: '__toc_level_' + level })); field.result.push(n) } } else push(n) }
    const finish = (instruction: string, all: PMNode[], marks: readonly Mark[], form?: X) => {
      const code = instruction.trim(), type = fieldTypeOf(code), result = type === 'TOC' ? all : all.filter(n => !tocLevel(n)), text = result.map(n => n.type.name === 'tab' ? '\t' : n.type.name === 'hard_break' ? '\n' : n.text ?? n.attrs.result ?? '').join('')
      const control = isFormField(type) ? readFormField(type, form, text) : null
      if (control) { emit(node('content_control', control as unknown as Props, [], result.find(n => n.isText)?.marks as Mark[] ?? marks)); return }
      if (type === 'HYPERLINK') { const target = parseHyperlink(code); for (const n of result) emit(target.href ? n.mark(schema.marks.link.create(target).addToSet(n.marks)) : n); return }
      // Pictures, notes, shapes: a field node holds text only, so keep what the field shows.
      if (!BLOCK_FIELDS.has(type) && result.some(n => !['text', 'tab', 'hard_break', 'bookmark', 'field'].includes(n.type.name))) { result.forEach(emit); return }
      const output = node('field', { fieldType: type, instruction: code, result: text, format: /\\[@#]\s+"([^"]+)"/.exec(code)?.[1] ?? null }, [], type === 'TOC' ? marks : result.find(n => n.isText)?.marks ?? marks)
      if (type === 'TOC') {
        const entries: Props[] = []; let entry: Props = { level: 1, target: '' }, cells = ['']
        // Number, text and page are set apart by tabs: the page is a number (or i, ii, iii) after the last one.
        const flush = () => {
          const last = cells.length > 1 ? cells.at(-1)!.trim() : '', paged = cells.length > 1 && (!last || /^(\d+|[ivxlcdm]+)$/i.test(last)), text = (paged ? cells.slice(0, -1) : cells).map(c => c.trim()).filter(Boolean).join(' ')
          if (text || last) entries.push({ text, level: entry.level, target: entry.target, page: /^\d+$/.test(last) ? Number(last) : null })
        }
        for (const n of result) {
          if (n.type.name === 'bookmark' && n.attrs.name.startsWith('__toc_level_')) { flush(); entry = { level: Number(n.attrs.name.slice(12)) || 1, target: '' }; cells = [''] }
          else if (n.type.name === 'bookmark' && n.attrs.name.startsWith('__toc_ref_')) entry.target ||= n.attrs.name.slice(10)
          else if (n.type.name === 'tab') cells.push('')
          else { const s = n.text ?? n.attrs.result ?? ''; cells[cells.length - 1] += s; const link = n.marks.find(m => m.type.name === 'link'); if (link?.attrs.href.startsWith('#')) entry.target = link.attrs.href.slice(1) }
        }
        flush(); tocCache.set(output, entries)
      }
      emit(output)
    }
    const walk = (e: X, marks: Mark[]) => {
      if (e.name === 'commentRangeStart') { activeComments.add(e.attrs.id); return }
      if (e.name === 'commentRangeEnd') { activeComments.delete(e.attrs.id); return }
      const annotations = [...marks, ...[...activeComments].filter(id => !marks.some(m => m.type.name === 'comment' && m.attrs.id === id)).map(id => schema.marks.comment.create({ id }))]
      if (e.name === 'r') { const ms = [...annotations, ...marksFor(child(e, 'rPr'))]; for (const c of e.children) if (c.name !== 'rPr') walk(c, ms); return }
      if (e.name === 't' || e.name === 'delText') { const s = txt(e); if (s) emit(schema.text(s, annotations)); return }
      if (field && !field.separate && field.muted == null && e.name === 'fldSimple') { field.instruction += nestedSimple(e); return }
      if (field && !field.separate && field.muted == null && (e.name === 'cr' || e.name === 'br' || e.name === 'tab')) { field.instruction += e.name === 'tab' ? '\t' : '\n'; return }
      if (e.name === 'sdt') { const c = readControl(e, name => placeholders.get(name)); if (c) emit(node('content_control', c.attrs as unknown as Props, [], [...annotations, ...withoutPlaceholderColor(marksFor(c.rPr))])); else for (const k of child(e, 'sdtContent')?.children ?? []) walk(k, marks); return }
      if (e.name === 'instrText') { if (field && !field.separate && field.muted == null) field.instruction += txt(e); else if (field?.depth) { const ref = /^\s*PAGEREF\s+(\S+)/i.exec(txt(e)); if (ref) field.result.push(node('bookmark', { name: '__toc_ref_' + ref[1] })) } return }
      if (e.name === 'fldChar') { if (e.attrs.fldCharType === 'begin') { if (field) { field.depth++; if (!field.separate && field.muted == null) field.instruction += '{' } else field = { instruction: '', result: [], separate: false, depth: 0, form: child(e, 'ffData') } } else if (e.attrs.fldCharType === 'separate' && field) { if (!field.depth) field.separate = true; else if (!field.separate) field.muted ??= field.depth } else if (e.attrs.fldCharType === 'end' && field) { if (field.depth) { if (field.muted === field.depth) field.muted = undefined; field.depth--; if (!field.separate && field.muted == null) field.instruction += '}' } else { const f = field; field = null; finish(f.instruction, f.result, annotations, f.form) } } return }
      if (e.name === 'fldSimple') { finish(e.attrs.instr ?? '', inlines(e, part, annotations), annotations); return }
      if (e.name === 'hyperlink') { const href = (r.get(e.attrs.id)?.target ?? '') + (e.attrs.anchor ? '#' + e.attrs.anchor : ''); for (const c of e.children) walk(c, [...annotations, schema.marks.link.create({ href, title: e.attrs.tooltip ?? null })]); return }
      if (e.name === 'ins' || e.name === 'del') { for (const c of e.children) walk(c, [...annotations, schema.marks[e.name === 'ins' ? 'insertion' : 'deletion'].create({ id: e.attrs.id, author: e.attrs.author ?? '', date: e.attrs.date ?? '' })]); return }
      if (e.name === 'tab') { emit(node('tab', {}, [], annotations)); return }
      if (e.name === 'br' || e.name === 'cr') { emit(e.attrs.type === 'page' ? node('field', { fieldType: '__PAGE_BREAK' }) : node('hard_break', { type: e.attrs.type === 'column' ? 'column' : 'line' }, [], annotations)); return }
      if (e.name === 'noBreakHyphen' || e.name === 'softHyphen') { emit(schema.text(e.name === 'noBreakHyphen' ? '\u2011' : '\u00ad', annotations)); return }
      if (e.name === 'sym') { let code = parseInt(e.attrs.char, 16); if (code < 0x100) code += 0xf000; if (Number.isFinite(code)) emit(schema.text(String.fromCodePoint(code), [...annotations, schema.marks.font_family.create({ name: e.attrs.font ?? 'Symbol' })])); return }
      if (e.name === 'bookmarkStart' || e.name === 'bookmarkEnd') {
        const info = bookmarkInfo.get(part)?.get(e.attrs.id)
        if (info && info.name !== '_GoBack' && !info.name?.startsWith('_quill_') && !(e.name === 'bookmarkEnd' && info.point)) emit(node('bookmark', { name: info.name, kind: info.point ? 'point' : e.name === 'bookmarkStart' ? 'start' : 'end' }, [], annotations))
        return
      }
      if (e.name === 'footnoteReference' || e.name === 'endnoteReference') { const kind = e.name === 'footnoteReference' ? 'footnote' : 'endnote', key = kind + e.attrs.id; if (noteBusy.has(key)) return; noteBusy.add(key); const path = partFor(kind + 's'), body = all(parts.get(path), kind).find(n => n.attrs.id === e.attrs.id); const content = body ? blocks(body, path) : [para()]; noteBusy.delete(key); emit(node('footnote', { id: e.attrs.id, kind, content: content.map(n => n.toJSON()) }, [], annotations)); return }
      if (e.name === 'drawing' || e.name === 'pict' || e.name === 'object') {
        if (all(e, 'textpath').length) return
        const blip = all(e, 'blip')[0] ?? all(e, 'imagedata')[0], svg = blip && all(blip, 'svgBlip')[0]?.attrs.embed, ref = (svg ? r.get(svg) : undefined) ?? r.get(blip?.attrs.embed ?? blip?.attrs.id), extent = all(e, 'extent')[0], info = all(e, 'docPr')[0], anchor = all(e, 'anchor')[0], shape = ['shape', 'rect', 'roundrect', 'oval', 'line'].flatMap(name => all(e, name))[0]
        const geometry = readGeometry(e)
        if (ref && media.has(ref.target)) { const style = shape?.attrs.style ?? '', dimension = (key: string) => Number(new RegExp(key + ':([\\d.]+)pt').exec(style)?.[1]) || null; emit(node('image', { src: media.get(ref.target), width: extent ? Number(extent.attrs.cx) / 12700 : dimension('width'), height: extent ? Number(extent.attrs.cy) / 12700 : dimension('height'), alt: info?.attrs.descr ?? shape?.attrs.alt ?? '', title: info?.attrs.title ?? '', rotation: Number(all(e, 'xfrm')[0]?.attrs.rot ?? 0) / 60000, crop: all(e, 'srcRect')[0] ? Object.fromEntries(Object.entries(all(e, 'srcRect')[0].attrs).map(([k, v]) => [({ t: 'top', r: 'right', b: 'bottom', l: 'left' } as Props)[k] ?? k, Number(v) / 1000])) : null, border: all(e, 'ln')[0] ? { width: Number(all(e, 'ln')[0].attrs.w ?? 12700) / 12700, color: '#' + (all(all(e, 'ln')[0], 'srgbClr')[0]?.attrs.val ?? '000000'), style: ({ dash: 'dashed', dot: 'dotted', solid: 'solid' } as Props)[val(all(e, 'ln')[0], 'prstDash') ?? 'solid'] ?? 'solid' } : null, align: anchor ? txt(child(all(anchor, 'positionH')[0], 'align')) || null : null, wrap: anchor ? (all(anchor, 'wrapSquare').length ? 'square' : all(anchor, 'wrapTight').length ? 'tight' : all(anchor, 'wrapThrough').length ? 'through' : all(anchor, 'wrapTopAndBottom').length ? 'topBottom' : anchor.attrs.behindDoc === '1' ? 'behind' : 'inFront') : 'inline', ...geometry }, [], annotations)) }
        else if (shape) { const st = shape.attrs.style ?? ''; emit(node('shape', { kind: shape.name === 'oval' ? 'ellipse' : shape.name === 'line' ? 'line' : shape.name === 'roundrect' ? 'roundRect' : shape.name === 'shape' && all(shape, 'textbox').length ? 'textBox' : 'rect', text: all(shape, 'p').length ? all(shape, 'p').map(p => all(p, 't').map(txt).join('')).join('\n') : all(shape, 't').map(txt).join(''), width: Number(/width:([\d.]+)/.exec(st)?.[1]) || 144, height: Number(/height:([\d.]+)/.exec(st)?.[1]) || 72, fill: shape.attrs.fillcolor ?? '#156082', stroke: shape.attrs.strokecolor ?? '#0e2841', strokeWidth: Number(/([0-9.]+)/.exec(shape.attrs.strokeweight ?? '')?.[1] ?? 1), rotation: Number(/rotation:([0-9.-]+)/.exec(st)?.[1] ?? 0), ...geometry }, [], annotations)) }
        else if (all(e, 'wsp').length || all(e, 'sp').length) {
          const sp = all(e, 'wsp')[0] ?? all(e, 'sp')[0], pr = all(sp, 'spPr')[0], line = child(pr, 'ln'), geom = child(pr, 'prstGeom')?.attrs.prst
          emit(node('shape', { kind: child(sp, 'cNvSpPr')?.attrs.txBox === '1' ? 'textBox' : geom === 'line' && all(line, 'tailEnd').some(e => e.attrs.type !== 'none') ? 'arrow' : ['rect', 'roundRect', 'ellipse', 'line', 'triangle'].includes(geom ?? '') ? geom : 'textBox', text: all(sp, 'p').length ? all(sp, 'p').map(p => all(p, 't').map(txt).join('')).join('\n') : all(sp, 't').map(txt).join(''), width: Number(extent?.attrs.cx ?? 1828800) / 12700, height: Number(extent?.attrs.cy ?? 914400) / 12700, fill: child(pr, 'noFill') ? 'none' : '#' + (all(child(pr, 'solidFill'), 'srgbClr')[0]?.attrs.val ?? '156082'), stroke: child(line, 'noFill') ? 'none' : '#' + (all(line, 'srgbClr')[0]?.attrs.val ?? '0e2841'), strokeWidth: Number(line?.attrs.w ?? 12700) / 12700, rotation: Number(child(pr, 'xfrm')?.attrs.rot ?? 0) / 60000, ...geometry }, [], annotations))
        } else if (all(e, 'chart').length) {
          const target = r.get(all(e, 'chart')[0].attrs.id)?.target, chart = readChart(target ? parts.get(target) : undefined)
          if (chart) emit(node('chart', { ...chart, width: Number(extent?.attrs.cx ?? 4572000) / 12700, height: Number(extent?.attrs.cy ?? 2743200) / 12700 }, [], annotations))
        }
        return
      }
      if (e.name === 'AlternateContent') { const chosen = child(e, 'Choice') ?? child(e, 'Fallback'), before = out.length; if (chosen) for (const c of chosen.children) walk(c, annotations); if (out.length === before && chosen?.name === 'Choice') for (const c of child(e, 'Fallback')?.children ?? []) walk(c, annotations); return }
      if (e.name === 'oMath' || e.name === 'oMathPara') { emit(node('equation', { latex: ommlToLatex(e).trimEnd(), display: e.name === 'oMathPara' }, [], annotations)); return }
      if (['pPr', 'rPr', 'bookmarkEnd', 'commentReference', 'proofErr', 'lastRenderedPageBreak'].includes(e.name)) return
      for (const c of e.children) walk(c, annotations)
    }
    for (const e of x.children) walk(e, inherited)
    if (field?.separate && !BLOCK_FIELDS.has(fieldTypeOf(field.instruction))) { const f = field; field = null; f.result.filter(n => !tocLevel(n)).forEach(emit) } // spans paragraphs: keep them
    if (field) unfinishedFields.set(part, field)
    return out
  }
  function table(e: X, part: string, inherited: Mark[] = [], nested = false): PMNode {
    const pr = child(e, 'tblPr'), width = child(pr, 'tblW'), grid = kids(child(e, 'tblGrid'), 'gridCol').map(c => Number(c.attrs.w ?? 0) / 15)
    const a: Props = { styleId: styleId(val(pr, 'tblStyle') ?? 'TableNormal'), align: val(pr, 'jc') ?? 'left', widthType: width?.attrs.type ?? 'auto', width: width?.attrs.type === 'pct' ? Number(width.attrs.w) / 50 : width?.attrs.type === 'dxa' ? Number(width.attrs.w) / 20 : null, indent: Number(child(pr, 'tblInd')?.attrs.w ?? 0) / 20, layout: val(pr, 'tblLayout') === 'fixed' || child(pr, 'tblLayout')?.attrs.type === 'fixed' ? 'fixed' : 'autofit', borders: readBorders(child(pr, 'tblBorders')) ?? null }
    if (child(pr, 'tblCellMar')) a.cellMargins = Object.fromEntries(child(pr, 'tblCellMar')!.children.map(c => [c.name, Number(c.attrs.w ?? 0) / 20]))
    // Before Word 2013 the indent measured to the text of the first cell, not to its edge.
    if (oldLayout && a.align === 'left' && !nested) a.indent -= a.cellMargins?.left ?? resolveTableStyle(attrs.styles, a.styleId).table.cellMargins?.left ?? 5.4
    const look = child(pr, 'tblLook'); if (look) { const bits = parseInt(look.attrs.val ?? '04A0', 16); a.look = {}; for (const [key, attr, bit, inverse] of [['firstRow', 'firstRow', 0x20, false], ['lastRow', 'lastRow', 0x40, false], ['firstCol', 'firstColumn', 0x80, false], ['lastCol', 'lastColumn', 0x100, false], ['bandedRows', 'noHBand', 0x200, true], ['bandedCols', 'noVBand', 0x400, true]] as const) { const enabled = look.attrs[attr] != null ? look.attrs[attr] === '1' : !!(bits & bit); a.look[key] = inverse ? !enabled : enabled } }
    const rows: { attrs: Props; cells: { attrs: Props; content: PMNode[] }[] }[] = [], active = new Map<number, { attrs: Props; content: PMNode[] }>()
    for (const tr of unwrapped(e, 'tr')) {
      const rp = child(tr, 'trPr'), h = child(rp, 'trHeight'), row = { attrs: { height: h ? Number(h.attrs.val) / 20 : null, heightRule: h?.attrs.hRule ?? 'auto', header: on(child(rp, 'tblHeader')), cantSplit: on(child(rp, 'cantSplit')), revision: child(rp, 'ins') || child(rp, 'del') ? { ...readRevision((child(rp, 'ins') ?? child(rp, 'del'))!), type: child(rp, 'del') ? 'delete' : 'insert' } : null }, cells: [] as { attrs: Props; content: PMNode[] }[] }; let col = 0
      for (const tc of unwrapped(tr, 'tc')) { const cp = child(tc, 'tcPr'), span = Math.max(1, Number(val(cp, 'gridSpan') ?? 1)), vm = child(cp, 'vMerge'), previous = active.get(col)
        if (vm && vm.attrs.val !== 'restart' && previous) { previous.attrs.rowspan++; col += span; continue }
        const ca: Props = { colspan: span, rowspan: 1, colwidth: grid.length ? Array.from({ length: span }, (_, i) => grid[col + i] ?? 96) : null, background: child(cp, 'shd')?.attrs.fill && child(cp, 'shd')!.attrs.fill !== 'auto' ? '#' + child(cp, 'shd')!.attrs.fill : null, vAlign: val(cp, 'vAlign') ?? 'top', borders: readBorders(child(cp, 'tcBorders')) ?? null, textDirection: val(cp, 'textDirection') ?? null }
        if (child(cp, 'tcMar')) ca.padding = Object.fromEntries(child(cp, 'tcMar')!.children.map(c => [c.name, Number(c.attrs.w ?? 0) / 20]))
        const content = blocks(tc, part, inherited), cell = { attrs: ca, content: content.length ? content : [para()] }; row.cells.push(cell); for (let i = 0; i < span; i++) { if (vm) active.set(col + i, cell); else active.delete(col + i) } col += span
      }
      rows.push(row)
    }
    return node('table', a, rows.length ? rows.map(r => node('table_row', r.attrs, r.cells.map(c => node('table_cell', c.attrs, c.content)))) : [node('table_row', {}, [node('table_cell', {}, [para()])])])
  }
  function blocks(e: X, part: string, inherited: Mark[] = []): PMNode[] {
    const out: PMNode[] = []
    for (const c of unwrapBlocks(e.children)) {
      if (c.name === 'p') { const a = readPara(child(c, 'pPr')), inline = inlines(c, part, inherited); let run: PMNode[] = []; const flush = () => { out.push(node('paragraph', a, run)); run = [] }
        if (!inline.length && a.borders?.bottom && Object.keys(a.borders).length === 1 && Object.keys(a).every(k => k === 'borders')) { out.push(node('horizontal_rule')); continue }
        const anchor = kids(c, 'bookmarkStart').find(b => b.attrs.name?.startsWith('_quill_'))
        if (anchor) a.id = anchor.attrs.name
        for (const n of inline) {
          if (n.type.name === 'field' && n.attrs.fieldType === '__PAGE_BREAK') { if (run.length) flush(); out.push(node('page_break')) }
          else if (n.type.name === 'field' && n.attrs.fieldType === 'TOC') {
            if (run.length) flush()
            out.push(node('toc', { levels: Number(/"1-(\d)"/.exec(n.attrs.instruction)?.[1] ?? 3), title: '', entries: tocCache.get(n) ?? [], hyperlinks: /\\h\b/.test(n.attrs.instruction), showPageNumbers: !/\\n\b/.test(n.attrs.instruction), leader: a.tabs?.find((t: Props) => t.align === 'right')?.leader ?? 'dot' }))
          } else run.push(n)
        }
        if (run.length || !inline.length && !unfinishedFields.has(part)) flush()
      } else if (c.name === 'tbl') out.push(table(c, part, inherited, e.name === 'tc'))
      else if (c.name === 'customXml') out.push(...blocks(c, part, inherited))
      else if (c.name === 'ins' || c.name === 'del') out.push(...blocks(c, part, [...inherited, schema.marks[c.name === 'ins' ? 'insertion' : 'deletion'].create({ id: c.attrs.id, author: c.attrs.author ?? '', date: c.attrs.date ?? '' })]))
      else if (c.name === 'altChunk') out.push(...chunks.get(part + ':' + c.attrs.id) ?? [])
      else if (!/Pr$|^(#text|bookmark|comment|permStart|permEnd|proofErr|tblGrid)/.test(c.name)) out.push(...blocks(c, part, inherited))
    }
    return out
  }
  function section(pr?: X): Props {
    const a: Props = defaultSectionAttrs(), sz = child(pr, 'pgSz')?.attrs, mar = child(pr, 'pgMar')?.attrs, cols = child(pr, 'cols')?.attrs, num = child(pr, 'pgNumType')?.attrs
    if (sz) { a.pageWidth = Number(sz.w ?? 12240) / 20; a.pageHeight = Number(sz.h ?? 15840) / 20; a.orientation = sz.orient ?? (a.pageWidth > a.pageHeight ? 'landscape' : 'portrait') }
    if (mar) a.margins = { ...a.margins, ...Object.fromEntries(Object.entries(mar).map(([k, v]) => [k, Number(v) / 20])) }
    if (cols) a.columns = { count: Number(cols.num ?? kids(child(pr, 'cols'), 'col').length) || 1, space: Number(cols.space ?? 720) / 20, separator: ['1', 'true', 'on'].includes(cols.sep), ...(cols.equalWidth != null ? { equalWidth: !['0', 'false', 'off'].includes(cols.equalWidth) } : {}), ...(kids(child(pr, 'cols'), 'col').length ? { cols: kids(child(pr, 'cols'), 'col').map(c => ({ width: Number(c.attrs.w ?? 0) / 20, space: Number(c.attrs.space ?? cols.space ?? 0) / 20 })) } : {}) }
    const ln = child(pr, 'lnNumType'); if (ln) a.lineNumbers = { countBy: Number(ln.attrs.countBy ?? 1), start: Number(ln.attrs.start ?? 0), distance: Number(ln.attrs.distance ?? 0) / 20, restart: ln.attrs.restart ?? 'newPage' }
    a.breakType = val(pr, 'type') ?? 'nextPage'; a.titlePage = on(child(pr, 'titlePg')); a.vAlign = val(pr, 'vAlign') ?? 'top'
    if (num) { a.pageNumberStart = num.start != null ? Number(num.start) : null; a.pageNumberFormat = num.fmt ?? 'decimal' }
    for (const [kind, key] of [['header', 'headers'], ['footer', 'footers']]) for (const ref of kids(pr, kind + 'Reference')) { const path = rels.get(ref.attrs.id)?.target, body = path ? all(parts.get(path), kind === 'header' ? 'hdr' : 'ftr')[0] : undefined; if (body && path) a[key][ref.attrs.type ?? 'default'] = blocks(body, path).map(n => n.toJSON()) }
    return a
  }
  const sections: PMNode[] = []; let pending: PMNode[] = []
  for (const c of unwrapBlocks(root.children)) { if (c.name === 'sectPr') { sections.push(node('section', section(c), pending.length ? pending : [para()])); pending = []; continue }
    const sect = child(child(c, 'pPr'), 'sectPr')
    const carrier = sect && pending.length && pending.at(-1)?.type.name !== 'paragraph' && c.children.every(x => x.name === 'pPr') && child(c, 'pPr')?.children.every(x => x.name === 'sectPr')
    if (!carrier) pending.push(...blocks({ name: 'container', attrs: {}, text: '', children: [c] }, main))
    if (sect) { sections.push(node('section', section(sect), pending.length ? pending : [para()])); pending = [] }
  }
  if (pending.length || !sections.length) sections.push(node('section', section(), pending.length ? pending : [para()]))
  // Fold Word's preceding TOC Heading into the model's atomic TOC title.
  const folded = sections.map(s => {
    const content: PMNode[] = []
    s.forEach(n => { const previous = content.at(-1); if (n.type.name === 'toc' && previous?.type.name === 'paragraph' && previous.attrs.styleId === 'TOCHeading') { content.pop(); content.push(node('toc', { ...n.attrs, title: previous.textContent })) } else content.push(n) })
    return node('section', s.attrs, content)
  })
  const withIds = withBlockIds(unicodeSymbols(node('doc', attrs, folded))), anchors = new Map<string, string>()
  withIds.descendants(n => { if (n.type.name === 'paragraph') { n.forEach(c => { if (c.type.name === 'bookmark') anchors.set(c.attrs.name, n.attrs.id) }); return false } return true })
  const tr = EditorState.create({ doc: withIds }).tr
  withIds.descendants((n, pos) => { if (n.type.name === 'toc') { const entries = (n.attrs.entries as Props[]).map(e => ({ ...e, target: anchors.get(e.target) ?? e.target })); tr.setNodeAttribute(pos, 'entries', entries) } })
  const doc = tr.doc; doc.check(); return doc
}









