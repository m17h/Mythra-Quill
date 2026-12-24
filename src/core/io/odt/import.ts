/** OpenDocument Text import (ODF 1.2-1.4 as written by LibreOffice, Word, Google Docs and OnlyOffice). */
import JSZip from 'jszip'
import type { Mark, Node as PMNode } from 'prosemirror-model'
import { schema, type HeaderFooterSet } from '../../model/schema'
import { defaultDocAttrs, defaultSectionAttrs } from '../../model/document'
import { withBlockIds } from '../../model/state'
import { orderedLevels, type LevelDef, type NumberingDef, type NumFormat } from '../../model/numbering'
import { defaultStyleSheet, resolveCharacterStyle, resolveParagraphStyle, type BorderEdge, type Borders, type ParaProps, type RunProps, type StyleDef, type UnderlineStyle } from '../../model/styles'
import { all, child, kids, parse, txt, type X } from '../docx/xml'
import { styleId } from '../docx/properties'
import { dataUrl, MIME_BY_EXT } from '../binary'
import { directPara, linkGenerated, runMarks, type Props } from '../formatting'
import { fieldNode } from '../fieldCodes'
import { unicodeBullets, unicodeSymbols } from '../symbols'
import { mathmlToLatex } from './mathml'

const UNITS: Record<string, number> = { pt: 1, in: 72, cm: 72 / 2.54, mm: 72 / 25.4, pc: 12, px: .75, '': 1 }
/** An ODF length in points; undefined for percentages and keywords. */
export function length(value: string | undefined): number | undefined {
  const m = /^\s*(-?[\d.]+)\s*(pt|in|cm|mm|pc|px|inch)?\s*$/.exec(value ?? '')
  return m ? Math.round(Number(m[1]) * UNITS[m[2] === 'inch' ? 'in' : m[2] ?? ''] * 100) / 100 : undefined
}
const color = (v: string | undefined): string | undefined => v && /^#[\da-f]{6}$/i.test(v) ? v.toLowerCase() : undefined
const decode = (name: string): string => name.replace(/_([\da-f]{2,4})_/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
/** LibreOffice names its built-in styles differently from Word. */
const NAMES: Record<string, string> = { Standard: 'Normal', 'Default Paragraph Style': 'Normal', Quotations: 'Quote', Footnote: 'FootnoteText', Endnote: 'EndnoteText', 'Contents Heading': 'TOCHeading', 'Internet link': 'Hyperlink', 'Internet Link': 'Hyperlink', 'Strong Emphasis': 'Strong', 'Footnote anchor': 'FootnoteReference', 'Endnote anchor': 'EndnoteReference' }
const toId = (name: string): string => NAMES[name] ?? (/^Contents \d$/.test(name) ? 'TOC' + name.slice(-1) : styleId(name).replace(/[^\w\u0080-\uffff-]/g, ''))
const FORMATS: Record<string, NumFormat> = { '1': 'decimal', a: 'lowerLetter', A: 'upperLetter', i: 'lowerRoman', I: 'upperRoman', '01': 'decimalZero' }
const LINES: Record<string, BorderEdge['style']> = { solid: 'single', double: 'double', dotted: 'dotted', dashed: 'dashed', 'fine-dashed': 'dashed', none: 'none', hidden: 'none' }
const mark = (type: string, attrs?: Props): Mark => schema.marks[type].create(attrs)
const para = (): PMNode => schema.nodes.paragraph.create()

function border(value: string | undefined): BorderEdge | undefined {
  if (!value) return undefined
  if (value === 'none' || value === 'hidden') return { style: 'none', width: 0, color: '#000000' }
  const parts = value.split(/\s+/), width = parts.map(length).find(v => v !== undefined) ?? .5, style = LINES[parts.find(p => p in LINES) ?? 'solid']
  return { style: style === 'single' && width >= 4.5 ? 'thick' : style, width: Math.max(.25, width), color: color(parts.find(p => p.startsWith('#'))) ?? '#000000' }
}
function borders(a: Record<string, string>): Borders | undefined {
  const out: Borders = {}
  for (const side of ['top', 'left', 'bottom', 'right'] as const) { const e = border(a['border-' + side] ?? a.border); if (e) out[side] = e }
  return Object.keys(out).length ? out : undefined
}
function readRun(x: X | undefined, base?: RunProps): RunProps {
  const a = x?.attrs ?? {}, r: RunProps = {}
  const family = a['font-name'] ?? a['font-family']; if (family) r.fontFamily = decode(family).split(',')[0].replace(/^['"]|['"]$/g, '').trim()
  const size = a['font-size']; if (size) { const pct = /^([\d.]+)%$/.exec(size); r.fontSize = pct ? (base?.fontSize ?? 12) * Number(pct[1]) / 100 : length(size) }
  if (a['font-weight']) r.bold = a['font-weight'] === 'bold' || Number(a['font-weight']) >= 600
  if (a['font-style']) r.italic = a['font-style'] !== 'normal'
  if (a['use-window-font-color'] === 'true') r.color = '#000000'; else if (color(a.color)) r.color = color(a.color)
  if (color(a['background-color'])) r.highlight = color(a['background-color'])
  if (a['text-transform']) r.caps = a['text-transform'] === 'uppercase'
  if (a['font-variant']) r.smallCaps = a['font-variant'] === 'small-caps'
  if (a['text-underline-style']) { const wide = a['text-underline-width'], s = a['text-underline-style']; r.underline = (s === 'none' ? 'none' : a['text-underline-mode'] === 'skip-white-space' ? 'words' : a['text-underline-type'] === 'double' ? 'double' : wide === 'bold' || wide === 'thick' ? 'thick' : ({ dotted: 'dotted', dash: 'dashed', 'long-dash': 'dashed', 'dot-dash': 'dotDash', 'dot-dot-dash': 'dotDash', wave: 'wave' } as Record<string, UnderlineStyle>)[s] ?? 'single') as UnderlineStyle }
  const strike = a['text-line-through-style'] ?? (a['text-line-through-type'] && a['text-line-through-type'] !== 'none' ? 'solid' : a['text-line-through-type'])
  if (strike) { r.strike = strike !== 'none' && a['text-line-through-type'] !== 'double'; r.doubleStrike = strike !== 'none' && a['text-line-through-type'] === 'double' }
  if (a['text-position']) r.vertAlign = /^(super|[1-9])/.test(a['text-position']) ? 'superscript' : /^(sub|-)/.test(a['text-position']) ? 'subscript' : 'baseline'
  if (a['letter-spacing']) r.charSpacing = length(a['letter-spacing']) ?? 0
  if (a.display) r.hidden = a.display === 'none'
  return r
}
function readPara(x: X | undefined): Props {
  const a = x?.attrs ?? {}, p: Props = {}, put = (key: string, v: unknown) => { if (v !== undefined) p[key] = v }
  const all4 = length(a.margin)
  put('indentLeft', length(a['margin-left']) ?? all4); put('indentRight', length(a['margin-right']) ?? all4); put('spaceBefore', length(a['margin-top']) ?? all4); put('spaceAfter', length(a['margin-bottom']) ?? all4); put('indentFirstLine', length(a['text-indent']))
  put('align', ({ start: 'left', left: 'left', end: 'right', right: 'right', center: 'center', justify: 'justify' } as Props)[a['text-align']])
  const line = a['line-height'], pct = /^([\d.]+)%$/.exec(line ?? '')
  if (pct) { p.lineSpacing = Number(pct[1]) / 100; p.lineRule = 'auto' } else if (line === 'normal') { p.lineSpacing = 1; p.lineRule = 'auto' } else if (length(line)) { p.lineSpacing = length(line); p.lineRule = 'exact' } else if (length(a['line-height-at-least'])) { p.lineSpacing = length(a['line-height-at-least']); p.lineRule = 'atLeast' }
  if (a['keep-with-next']) p.keepNext = a['keep-with-next'] === 'always'
  if (a['keep-together']) p.keepLines = a['keep-together'] === 'always'
  if (a['break-before']) p.pageBreakBefore = a['break-before'] === 'page'
  if (a.widows ?? a.orphans) p.widowControl = Number(a.widows ?? a.orphans) >= 2
  if (a['contextual-spacing']) p.contextualSpacing = a['contextual-spacing'] === 'true'
  if (color(a['background-color'])) p.shading = color(a['background-color'])
  if (a['writing-mode']) p.direction = a['writing-mode'].startsWith('rl') ? 'rtl' : 'ltr'
  if (a['number-lines'] === 'false') p.suppressLineNumbers = true
  const b = borders(a)
  if (b && Object.values(b).some(e => e!.style !== 'none')) { for (const side of ['top', 'left', 'bottom', 'right'] as const) { const space = length(a['padding-' + side] ?? a.padding); if (b[side]?.style === 'none') delete b[side]; else if (b[side] && space) b[side]!.space = space } p.borders = b }
  const stops = child(x, 'tab-stops')
  if (stops?.children.length) p.tabs = kids(stops, 'tab-stop').map(t => ({ pos: length(t.attrs.position) ?? 0, align: t.attrs.type === 'char' ? 'decimal' : t.attrs.type ?? 'left', leader: t.attrs['leader-style'] && t.attrs['leader-style'] !== 'none' ? ({ dotted: 'dot', dash: 'hyphen', solid: 'underscore' } as Props)[t.attrs['leader-style']] ?? 'dot' : t.attrs['leader-text'] === '.' ? 'dot' : t.attrs['leader-text'] === '-' ? 'hyphen' : t.attrs['leader-text'] === '_' ? 'underscore' : 'none' }))
  const cap = child(x, 'drop-cap'); if (Number(cap?.attrs.lines) > 1) p.dropCap = { lines: Number(cap!.attrs.lines), type: 'drop' }
  return p
}

type Scope = Map<string, X>
interface Item { node?: PMNode; split?: Props; column?: boolean }
interface ListContext { style: string | null; level: number; numId: string | null; first: boolean }

export async function importOdt(bytes: Uint8Array): Promise<PMNode> {
  const zip = await JSZip.loadAsync(bytes)
  let total = 0
  const xml = async (name: string): Promise<X | undefined> => {
    const f = zip.file(name); if (!f) return undefined
    const s = (await f.async('string')).replace(/<!DOCTYPE[^>[]*>/, ''); total += s.length
    if (total > 96 * 1024 * 1024) throw new Error('Document XML is too large')
    return parse(s)
  }
  if (all(await xml('META-INF/manifest.xml'), 'encryption-data').length) throw new Error('This OpenDocument file is protected with a password. Open it in the app that made it, save a copy without the password, and try again.')
  const content = await xml('content.xml'); if (!content) throw new Error('This file is not an OpenDocument text document.')
  const stylesXml = await xml('styles.xml'), meta = await xml('meta.xml')
  const media = new Map<string, string>(), objects = new Map<string, X>()
  for (const [name, f] of Object.entries(zip.files)) {
    if (f.dir) continue
    const ext = name.split('.').at(-1)!.toLowerCase()
    if (MIME_BY_EXT[ext] && !name.startsWith('Thumbnails/')) { const data = await f.async('uint8array'); total += data.length; if (total > 256 * 1024 * 1024) throw new Error('Document media is too large'); media.set(name, dataUrl(MIME_BY_EXT[ext], data)) }
    else if (/^[^/]+\/content\.xml$/.test(name)) { try { const x = await xml(name); if (x) objects.set(name.split('/')[0], x) } catch { /* A damaged embedded object still has its replacement picture. */ } }
  }
  return new OdtReader(content, stylesXml, meta, media, objects).read()
}

class OdtReader {
  private readonly attrs = defaultDocAttrs()
  private readonly named = new Map<string, X>()
  private readonly contentAuto: Scope = new Map()
  private readonly stylesAuto: Scope = new Map()
  private readonly lists = new Map<string, X>()
  private readonly dates = new Map<string, string>()
  private readonly layouts = new Map<string, X>()
  private readonly masters = new Map<string, X>()
  private readonly numbering = new Map<string, NumberingDef>()
  private readonly lastList = new Map<string, string>()
  private readonly listIds = new Map<string, string>()
  private readonly changes = new Map<string, X>()
  private readonly comments = new Set<string>()
  private insertion: Mark | null = null
  private scope: Scope
  private outline = false
  private readonly sections: PMNode[] = []

  constructor(private readonly content: X, private readonly stylesXml: X | undefined, private readonly meta: X | undefined, private readonly media: Map<string, string>, private readonly objects: Map<string, X>) {
    this.scope = this.contentAuto
    const index = (root: X | undefined, scope: Scope) => { for (const s of root?.children ?? []) { if (s.name === 'style') scope.set(s.attrs.family + ':' + s.attrs.name, s); else if (s.name === 'list-style') this.lists.set(s.attrs.name, s); else if (s.name === 'page-layout') this.layouts.set(s.attrs.name, s); else if (s.name === 'date-style' || s.name === 'time-style') this.dates.set(s.attrs.name, picture(s)) } }
    for (const tree of [stylesXml, content]) { index(all(tree, 'styles')[0], this.named); index(all(tree, 'automatic-styles')[0], tree === content ? this.contentAuto : this.stylesAuto) }
    for (const m of all(all(stylesXml, 'master-styles')[0], 'master-page')) this.masters.set(m.attrs.name, m)
  }

  read(): PMNode {
    this.readStyles(); this.readMeta()
    const body = all(all(this.content, 'body')[0], 'text')[0]; if (!body) throw new Error('This OpenDocument file holds no text document.')
    for (const r of all(child(body, 'tracked-changes'), 'changed-region')) this.changes.set(r.attrs.id, r)
    let blocks: PMNode[] = [], master = this.firstMaster(body), columns: X | undefined, started = false, breakType = 'nextPage', numberStart: number | null = null
    const close = () => { if (!blocks.length && !started) return; this.sections.push(this.section(master, columns, breakType, numberStart, blocks.length ? blocks : [para()])); blocks = []; numberStart = null }
    const walk = (list: X[]) => {
      for (const x of list) {
        if (x.name === 'section') {
          const own = child(child(this.style('section', x.attrs['style-name']), 'section-properties'), 'columns')
          if (Number(own?.attrs['column-count'] ?? 1) > 1) {
            if (blocks.length) { started = true; close(); breakType = 'continuous' }
            const before = columns; columns = own; walk(x.children); started = true; close(); columns = before; breakType = 'continuous'; started = false
          } else walk(x.children)
          continue
        }
        const first = x.name === 'list' ? all(x, 'p')[0] ?? all(x, 'h')[0] : x, style = first && (first.name === 'p' || first.name === 'h' || first.name === 'table') ? this.style(first.name === 'table' ? 'table' : 'paragraph', first.attrs['style-name']) : undefined
        const next = style?.attrs['master-page-name'], number = child(style, 'paragraph-properties')?.attrs['page-number'] ?? child(style, 'table-properties')?.attrs['page-number']
        if (next && this.masters.has(next)) { if (blocks.length) { started = true; close(); breakType = 'nextPage' } master = next }
        if (number && number !== 'auto' && !blocks.length) numberStart = Number(number)
        const parts = this.block(x, { style: null, level: -1, numId: null, first: false })
        // The page break of a paragraph that starts a new page style is the section break itself.
        if (next && !blocks.length && parts[0]?.attrs.pageBreakBefore) parts[0] = parts[0].type.create({ ...parts[0].attrs, pageBreakBefore: null }, parts[0].content)
        blocks.push(...parts)
      }
    }
    walk(body.children)
    if (blocks.length || !this.sections.length) { started = true; close() }
    unicodeBullets([...this.numbering.values()])
    this.attrs.numbering = [...this.attrs.numbering, ...this.numbering.values()]
    const doc = linkGenerated(withBlockIds(unicodeSymbols(schema.nodes.doc.create(this.attrs, this.sections))))
    doc.check()
    return doc
  }

  // ----- definitions -----
  private style(family: string, name: string | undefined): X | undefined { return name ? this.scope.get(family + ':' + name) ?? this.named.get(family + ':' + name) : undefined }
  private idOf(name: string | undefined, family = 'paragraph'): string | null {
    if (!name) return null
    const s = this.named.get(family + ':' + name); return toId(s?.attrs['display-name'] ?? decode(name))
  }
  private readStyles(): void {
    const sheet = this.attrs.styles, root = all(this.stylesXml, 'styles')[0], base = kids(root, 'default-style').find(s => s.attrs.family === 'paragraph'), pp = child(base, 'paragraph-properties'), tp = child(base, 'text-properties')
    sheet.defaults = { run: { fontFamily: 'Times New Roman', fontSize: 12, color: '#000000', ...clean(readRun(tp)) }, para: { align: 'left', spaceBefore: 0, spaceAfter: 0, lineSpacing: 1, lineRule: 'auto', widowControl: true, ...cleanPara(readPara(pp)) } }
    const tab = length(pp?.attrs['tab-stop-distance']); if (tab) this.attrs.settings.defaultTabStop = tab
    const lang = tp?.attrs.language; if (lang && lang !== 'none' && lang !== 'zxx') this.attrs.settings.language = lang + (tp!.attrs.country && tp!.attrs.country !== 'none' ? '-' + tp!.attrs.country : '')
    const builtin = new Map(defaultStyleSheet().styles.map(s => [s.id, s]))
    for (const [key, s] of this.named) {
      const [family] = key.split(':'); if (family !== 'paragraph' && family !== 'text') continue
      const name = s.attrs['display-name'] ?? decode(s.attrs.name), id = toId(name), known = builtin.get(id), parent = this.idOf(s.attrs['parent-style-name'], family)
      if (id === 'DefaultParagraphFont') continue
      const def: StyleDef = { ...(known ? { builtin: known.builtin, quick: known.quick, hidden: known.hidden, priority: known.priority } : { quick: s.attrs.class !== 'extra' && family === 'paragraph', priority: 99 }), id, name: known?.name ?? name, type: family === 'text' ? 'character' : 'paragraph', run: clean(readRun(child(s, 'text-properties'), parent ? resolveParagraphStyle(sheet, parent).run : sheet.defaults.run)) }
      if (parent && parent !== id && parent !== 'DefaultParagraphFont') def.basedOn = parent
      if (family === 'paragraph') {
        def.para = cleanPara(readPara(child(s, 'paragraph-properties'))) as ParaProps
        const next = this.idOf(s.attrs['next-style-name']); if (next) def.next = next
        const level = Number(s.attrs['default-outline-level'] || /^Heading(\d)$/.exec(id)?.[1]); if (level) def.para.outlineLevel = level - 1
      }
      const at = sheet.styles.findIndex(x => x.id === id); if (at >= 0) sheet.styles[at] = def; else sheet.styles.push(def)
    }
    const outline = kids(root, 'outline-style')[0]
    if (outline && kids(outline, 'outline-level-style').some(l => l.attrs['num-format'])) { this.numbering.set('odt-outline', { id: 'odt-outline', kind: 'multilevel', levels: this.levels(outline) }); this.outline = true }
    if (!sheet.styles.some(s => s.id === 'Normal')) sheet.styles.unshift(builtin.get('Normal')!)
  }
  private readMeta(): void {
    const m = all(this.meta, 'meta')[0], get = (n: string) => txt(all(m, n)[0]).trim(), out = this.attrs.metadata
    out.title = get('title'); out.subject = get('subject'); out.description = get('description'); out.author = get('initial-creator') || get('creator'); out.lastModifiedBy = get('creator'); out.keywords = all(m, 'keyword').map(k => txt(k).trim()).filter(Boolean).join(', ')
    const iso = (v: string) => { const d = new Date(/[zZ]|[+-]\d\d:\d\d$/.test(v) ? v : v.slice(0, 23) + 'Z'); return Number.isNaN(d.getTime()) ? null : d.toISOString() }
    out.created = iso(get('creation-date')) ?? out.created; out.modified = iso(get('date')) ?? out.modified
  }
  private levels(list: X): LevelDef[] {
    const out = orderedLevels()
    for (const l of list.children) {
      const n = Number(l.attrs.level) - 1; if (!(n >= 0 && n < 9)) continue
      const p = child(l, 'list-level-properties'), align = child(p, 'list-level-label-alignment'), t = child(l, 'text-properties'), def: LevelDef = { ...out[n], align: ({ end: 'right', right: 'right', center: 'center' } as Props)[p?.attrs['text-align'] ?? ''] ?? 'left', start: Number(l.attrs['start-value'] ?? 1) }
      if (align) { def.indent = length(align.attrs['margin-left']) ?? 0; def.hanging = -(length(align.attrs['text-indent']) ?? 0); def.suffix = ({ space: 'space', nothing: 'nothing' } as Props)[align.attrs['label-followed-by']] ?? 'tab' }
      else if (p) { const width = length(p.attrs['min-label-width']) ?? 0, before = length(p.attrs['space-before']) ?? 0; def.indent = before + width; def.hanging = width }
      const font = t?.attrs['font-name'] ?? t?.attrs['font-family']
      if (l.name === 'list-level-style-bullet' || l.name === 'list-level-style-image') { def.format = 'bullet'; def.text = (l.attrs['num-prefix'] ?? '') + (l.attrs['bullet-char'] || '•') + (l.attrs['num-suffix'] ?? ''); if (font) def.font = decode(font); if (/^OpenSymbol|^StarSymbol/.test(def.font ?? '')) def.font = undefined }
      else {
        def.format = FORMATS[l.attrs['num-format'] ?? ''] ?? 'none'
        const shown = Math.max(1, Number(l.attrs['display-levels'] ?? 1))
        def.text = def.format === 'none' ? '' : (l.attrs['num-prefix'] ?? '') + Array.from({ length: Math.min(shown, n + 1) }, (_, i) => `%${n + 2 - Math.min(shown, n + 1) + i}`).join('.') + (l.attrs['num-suffix'] ?? '')
      }
      out[n] = def
    }
    return out
  }
  private numberingFor(style: string | null, x: X): string | null {
    const def = style ? this.lists.get(style) : undefined, key = style ?? 'plain', last = this.lastList.get(key), continued = this.listIds.get(x.attrs['continue-list'] ?? '')
    let id = continued ?? last
    const levels = def ? this.levels(def) : orderedLevels().map(l => ({ ...l, format: 'bullet' as const, text: '•' }))
    if (!id || !continued && x.attrs['continue-numbering'] !== 'true' && levels[0].format !== 'bullet') {
      id = `odt-${key}${last ? '-' + (this.numbering.size + 1) : ''}`
      this.numbering.set(id, { id, kind: levels[0].format === 'bullet' ? 'bullet' : /%\d.*%\d/.test(levels[1].text) ? 'multilevel' : 'ordered', levels })
    }
    this.lastList.set(key, id); if (x.attrs.id) this.listIds.set(x.attrs.id, id)
    return id
  }

  // ----- pages -----
  private firstMaster(body: X): string {
    const first = body.children.find(c => ['p', 'h', 'list', 'table', 'section'].includes(c.name)), p = first && (first.name === 'list' || first.name === 'section') ? all(first, 'p')[0] : first
    const name = p && this.style(p.name === 'table' ? 'table' : 'paragraph', p.attrs['style-name'])?.attrs['master-page-name']
    return name && this.masters.has(name) ? name : this.masters.has('Standard') ? 'Standard' : [...this.masters.keys()][0] ?? ''
  }
  private section(name: string, columns: X | undefined, breakType: string, numberStart: number | null, blocks: PMNode[]): PMNode {
    const master = this.masters.get(name), layout = this.layouts.get(master?.attrs['page-layout-name'] ?? ''), a = child(layout, 'page-layout-properties')?.attrs ?? {}, d = defaultSectionAttrs()
    // "First Page" styles hand over to the style of the following pages: Word's Different First Page.
    const follow = this.masters.get(master?.attrs['next-style-name'] ?? ''), firstPage = !!follow && follow !== master && this.layouts.get(follow.attrs['page-layout-name'])?.attrs.name === layout?.attrs.name, main = firstPage ? follow! : master
    const side = (s: string) => length(a['margin-' + s] ?? a.margin) ?? 56.7, extra = (kind: 'header' | 'footer') => { const x = child(main, kind) ?? child(master, kind); if (!x || x.attrs.display === 'false') return 0; const p = child(child(layout, kind + '-style'), 'header-footer-properties')?.attrs ?? {}; return length(p['min-height'] ?? p.height) ?? 0 }
    const width = length(a['page-width']) ?? d.pageWidth, height = length(a['page-height']) ?? d.pageHeight, header = extra('header'), footer = extra('footer')
    const set = (kind: 'header' | 'footer'): HeaderFooterSet => {
      const out: HeaderFooterSet = {}, read = (x: X | undefined) => x && x.attrs.display !== 'false' ? this.inStyles(() => this.blocks(x)).map(b => b.toJSON()) : undefined
      const put = (key: keyof HeaderFooterSet, x: X | undefined) => { const v = read(x); if (v?.length) out[key] = v }
      put('default', child(main, kind)); put('first', firstPage ? child(master, kind) : child(main, kind + '-first'))
      const left = child(main, kind + '-left'); if (left && left.attrs.display !== 'false') { put('even', left); this.attrs.settings.evenAndOddHeaders = true }
      return out
    }
    const cols = columns ?? child(child(layout, 'page-layout-properties'), 'columns'), count = Math.max(1, Number(cols?.attrs['column-count'] ?? 1)), background = color(a['background-color'])
    if (background && background !== '#ffffff') this.attrs.settings.pageColor = background
    return schema.nodes.section.create({
      ...d, pageWidth: width, pageHeight: height, orientation: a['print-orientation'] === 'landscape' || width > height ? 'landscape' : 'portrait', breakType,
      margins: { top: side('top') + header, bottom: side('bottom') + footer, left: side('left'), right: side('right'), header: side('top'), footer: side('bottom'), gutter: 0 },
      columns: { count, space: length(cols?.attrs['column-gap']) ?? 36, separator: !!child(cols, 'column-sep') }, titlePage: firstPage || !!child(main, 'header-first') || !!child(main, 'footer-first'), headers: set('header'), footers: set('footer'),
      pageNumberStart: numberStart, pageNumberFormat: ({ i: 'lowerRoman', I: 'upperRoman', a: 'lowerLetter', A: 'upperLetter' } as Props)[a['num-format'] ?? ''] ?? 'decimal'
    }, blocks)
  }
  private inStyles<T>(f: () => T): T { const scope = this.scope; this.scope = this.stylesAuto; try { return f() } finally { this.scope = scope } }

  // ----- blocks -----
  private blocks(x: X, list?: ListContext): PMNode[] { return x.children.flatMap(c => this.block(c, list ?? { style: null, level: -1, numId: null, first: false })) }
  private block(x: X, list: ListContext): PMNode[] {
    switch (x.name) {
      case 'p': case 'h': return this.paragraph(x, list)
      case 'list': {
        const style = x.attrs['style-name'] ?? list.style, level = list.level + 1, numId = level === 0 || !list.numId ? this.numberingFor(style, x) : list.numId, out: PMNode[] = []
        for (const item of x.children) {
          if (item.name !== 'list-item' && item.name !== 'list-header') continue
          let id = numId
          if (item.attrs['start-value'] && id) { const def = this.numbering.get(id)!; id = `${def.id}-r${this.numbering.size}`; this.numbering.set(id, { ...def, id, levels: def.levels.map((l, i) => i === level ? { ...l, start: Number(item.attrs['start-value']) } : l) }); this.lastList.set(style ?? 'plain', id) }
          const context: ListContext = { style, level: Math.min(8, level), numId: id, first: item.name === 'list-item' }
          for (const c of item.children) out.push(...this.block(c, context))
        }
        return out
      }
      case 'table': return [this.table(x)]
      case 'section': case 'numbered-paragraph': case 'index-body': case 'index-title': return this.blocks(x, list)
      case 'table-of-content': case 'illustration-index': case 'table-index': case 'alphabetical-index': case 'bibliography': case 'object-index': case 'user-index': return this.generated(x)
      case 'frame': case 'custom-shape': case 'rect': case 'ellipse': case 'line': case 'g': { const items: Item[] = []; this.object(x, [], items); const nodes = items.flatMap(i => i.node ?? []); return nodes.length ? [schema.nodes.paragraph.create(null, nodes)] : [] }
      case 'change-start': case 'change-end': case 'change': { const items: Item[] = []; this.change(x, [], items, {}); return x.name === 'change' && items.some(i => i.node) ? [schema.nodes.paragraph.create(null, items.flatMap(i => i.node ?? []))] : [] }
    }
    return []
  }
  private paragraph(x: X, list: ListContext): PMNode[] {
    const sheet = this.attrs.styles, name = x.attrs['style-name'], auto = name ? this.scope.get('paragraph:' + name) : undefined
    let id = this.idOf(auto ? auto.attrs['parent-style-name'] : name) ?? 'Normal'
    if (x.name === 'h' && !/^(Heading\d|Title)$/.test(id) && !auto && !name) id = 'Heading' + Math.min(9, Number(x.attrs['outline-level'] ?? 1))
    if (!sheet.styles.some(s => s.id === id)) id = 'Normal'
    const resolved = resolveParagraphStyle(sheet, id), own = readPara(child(auto, 'paragraph-properties')), attrs: Props = { styleId: id }, base: ParaProps = { ...resolved.para }
    const numbered = list.numId && list.first, outline = x.name === 'h' && this.outline && !list.numId && x.attrs['is-list-header'] !== 'true' ? Number(x.attrs['outline-level'] ?? 1) - 1 : -1
    const numId = numbered ? list.numId : outline >= 0 && this.numbering.get('odt-outline')!.levels[outline]?.format !== 'none' ? 'odt-outline' : null, numLevel = numbered ? list.level : Math.max(0, outline)
    if (numId) { const l = this.numbering.get(numId)!.levels[numLevel]; attrs.numId = numId; attrs.numLevel = numLevel; base.indentLeft = l.indent; base.indentFirstLine = -l.hanging }
    // Later paragraphs of a list item line up with its text.
    else if (list.numId && own.indentLeft === undefined) own.indentLeft = this.numbering.get(list.numId)!.levels[list.level].indent
    list.first = false
    const breakAfter = child(auto, 'paragraph-properties')?.attrs['break-after'] === 'page', columnBreak = child(auto, 'paragraph-properties')?.attrs['break-before'] === 'column'
    Object.assign(attrs, directPara(own, base)); for (const k of ['tabs', 'direction', 'dropCap', 'suppressLineNumbers']) if (own[k] !== undefined && !(k === 'direction' && own[k] === 'ltr')) attrs[k] = own[k]
    if (x.name === 'h' && x.attrs['outline-level'] && (base.outlineLevel ?? 9) !== Number(x.attrs['outline-level']) - 1) attrs.outlineLevel = Number(x.attrs['outline-level']) - 1
    const run: RunProps = { ...resolved.run, ...clean(readRun(child(auto, 'text-properties'), resolved.run)) }, items: Item[] = [], space = { gap: true }
    if (columnBreak) items.push({ node: schema.nodes.hard_break.create({ type: 'column' }) })
    this.inline(x.children, { run, base: resolved.run, charStyle: null, marks: [] }, items, space)
    const out: PMNode[] = []; let current: PMNode[] = []
    const finish = (revision?: Props) => { out.push(schema.nodes.paragraph.create(revision ? { ...attrs, markRevision: revision } : attrs, tidy(current))); current = [] }
    for (const i of items) if (i.split) finish(i.split); else if (i.node) current.push(i.node)
    finish(this.insertion ? { ...this.insertion.attrs, type: 'insert' } : undefined)
    const only = out[0]
    if (out.length === 1 && !only.childCount && !numId && only.attrs.borders?.bottom && Object.keys(only.attrs.borders).length === 1 || id === 'HorizontalLine' && !only.childCount) return [schema.nodes.horizontal_rule.create()]
    if (breakAfter) { if (out.length === 1 && !only.childCount && !numId) return [schema.nodes.page_break.create()]; out.push(schema.nodes.page_break.create()) }
    return out
  }
  /** Repeated rows of repeated cells multiply, so a tiny file can ask for millions. Text documents hardly use them. */
  private repeats = 20_000
  private repeat(cells: number): boolean { this.repeats -= cells; return this.repeats >= 0 }
  private table(x: X): PMNode {
    const style = child(this.style('table', x.attrs['style-name']), 'table-properties')?.attrs ?? {}, widths: number[] = [], rows: { x: X; header: boolean }[] = []
    const collect = (e: X, header: boolean) => { for (const c of e.children) {
      if (c.name === 'table-column') { const p = child(this.style('table-column', c.attrs['style-name']), 'table-column-properties')?.attrs, w = length(p?.['column-width']) ?? 0; for (let i = 0; i < Math.min(64, Number(c.attrs['number-columns-repeated'] ?? 1)) && widths.length < 1000; i++) widths.push(w) }
      else if (c.name === 'table-row') for (let i = 0, cost = c.children.reduce((n, k) => n + Math.min(64, Number(k.attrs['number-columns-repeated'] ?? 1)), 0); i < Math.min(1000, Number(c.attrs['number-rows-repeated'] ?? 1)) && (!i || this.repeat(cost)); i++) rows.push({ x: c, header })
      else if (['table-columns', 'table-header-columns', 'table-column-group', 'table-rows', 'table-row-group'].includes(c.name)) collect(c, header)
      else if (c.name === 'table-header-rows') collect(c, true)
    } }
    collect(x, false)
    const count = Math.max(1, widths.length), known = widths.every(Boolean), full = length(style.width)
    const px = widths.map(w => Math.max(8, Math.round((w || (full ?? 468) / count) / .75)))
    const out = rows.map(({ x: row, header }) => {
      const rp = child(this.style('table-row', row.attrs['style-name']), 'table-row-properties')?.attrs ?? {}, exact = length(rp['row-height']), least = length(rp['min-row-height'])
      let col = 0; const cells: PMNode[] = []
      for (const c of row.children) {
        const repeat = Math.min(64, Number(c.attrs['number-columns-repeated'] ?? 1))
        if (c.name === 'covered-table-cell') { col += repeat; continue }
        if (c.name !== 'table-cell') continue
        for (let i = 0; i < repeat && (!i || this.repeat(1)); i++) {
          const span = Math.max(1, Number(c.attrs['number-columns-spanned'] ?? 1)), p = child(this.style('table-cell', c.attrs['style-name']), 'table-cell-properties')?.attrs ?? {}, pad = (s: string) => length(p['padding-' + s] ?? p.padding), content = this.blocks(c)
          const padding = ['top', 'right', 'bottom', 'left'].some(s => pad(s) !== undefined) ? Object.fromEntries(['top', 'right', 'bottom', 'left'].map(s => [s, pad(s) ?? 0])) : null
          cells.push(schema.nodes.table_cell.create({ colspan: span, rowspan: Math.max(1, Number(c.attrs['number-rows-spanned'] ?? 1)), colwidth: known || full ? Array.from({ length: span }, (_, k) => px[col + k] ?? 96) : null, background: color(p['background-color']) ?? null, vAlign: ({ middle: 'center', bottom: 'bottom' } as Props)[p['vertical-align'] ?? ''] ?? 'top', borders: borders(p) ?? null, padding, textDirection: p['writing-mode']?.startsWith('tb') ? 'tbRl' : null }, content.length ? content : [para()]))
          col++
        }
      }
      return schema.nodes.table_row.create({ header, height: exact ?? (least || null), heightRule: exact ? 'exact' : least ? 'atLeast' : 'auto', cantSplit: rp['keep-together'] === 'always' }, cells.length ? cells : undefined)
    }).filter(r => r.childCount || rows.length > 1)
    const align = style.align === 'center' ? 'center' : style.align === 'right' ? 'right' : 'left', look = { firstRow: false, lastRow: false, firstCol: false, lastCol: false, bandedRows: false, bandedCols: false }
    return schema.nodes.table.create({ styleId: 'TableNormal', align, indent: align === 'left' ? length(style['margin-left']) ?? 0 : 0, layout: known ? 'fixed' : 'autofit', look, cellMargins: { top: 0, right: 0, bottom: 0, left: 0 } }, out.length ? out : [schema.nodes.table_row.create(null, [schema.nodes.table_cell.create(null, [para()])])])
  }
  private generated(x: X): PMNode[] {
    const body = child(x, 'index-body'); if (!body) return []
    if (x.name !== 'table-of-content' && x.name !== 'illustration-index') return this.blocks(body)
    const title = txt(child(body, 'index-title')).trim(), entries = body.children.filter(c => c.name === 'p').map(p => {
      const nodes = this.paragraph(p, { style: null, level: -1, numId: null, first: false })[0], parts = ['']; let target = ''
      nodes.forEach(n => { if (n.type.name === 'tab') parts.push(''); else parts[parts.length - 1] += n.text ?? n.attrs.result ?? ''; const href = n.marks.find(m => m.type.name === 'link')?.attrs.href as string | undefined; if (href?.startsWith('#')) target = decodeURIComponent(href.slice(1)).replace(/\|outline$/, '') })
      const page = parts.length > 1 && /^\d+$/.test(parts.at(-1)!.trim()) ? Number(parts.pop()) : null
      return { text: parts.join(' ').trim(), level: Number(/^TOC(\d)$/.exec(nodes.attrs.styleId)?.[1] ?? 1), target, page }
    }).filter(e => e.text)
    const source = child(x, 'table-of-content-source'), label = child(x, 'illustration-index-source')?.attrs['caption-sequence-name']
    return [schema.nodes.toc.create({ ...(label !== undefined ? { kind: 'figures', options: { label } } : {}), levels: Math.min(9, Number(source?.attrs['outline-level'] ?? 3)), title, entries, hyperlinks: true, showPageNumbers: entries.some(e => e.page !== null) || !entries.length })]
  }

  // ----- text -----
  private inline(list: X[], ctx: { run: RunProps; base: RunProps; charStyle: string | null; marks: Mark[]; lineColor?: string }, out: Item[], space: { gap: boolean }): void {
    const marks = (extra: Mark[] = []): readonly Mark[] => [...runMarks(ctx.run, { ...ctx.base, ...(ctx.charStyle ? resolveCharacterStyle(this.attrs.styles, ctx.charStyle) : {}) }, ctx.charStyle).map(m => ctx.lineColor && m.type.name === 'underline' ? mark('underline', { style: m.attrs.style, color: ctx.lineColor }) : m), ...ctx.marks, ...extra, ...[...this.comments].map(id => mark('comment', { id })), ...(this.insertion ? [this.insertion] : [])].reduce((set, m) => m.addToSet(set), [] as readonly Mark[])
    const add = (node: PMNode) => { out.push({ node: node.mark(marks()) }) }
    const field = (code: string, x: X) => { add(fieldNode(code, txt(x))); space.gap = false }
    for (const x of list) {
      switch (x.name) {
        case '#text': { let s = x.text.replace(/[ \t\r\n]+/g, ' '); if (space.gap && s.startsWith(' ')) s = s.slice(1); if (s) { space.gap = s.endsWith(' '); out.push({ node: schema.text(s, marks()) }) } break }
        case 's': out.push({ node: schema.text(' '.repeat(Math.min(1000, Number(x.attrs.c ?? 1))), marks()) }); space.gap = false; break
        case 'tab': add(schema.nodes.tab.create()); space.gap = false; break
        case 'line-break': add(schema.nodes.hard_break.create()); space.gap = true; break
        case 'span': case 'a': {
          const auto = this.scope.get('text:' + x.attrs['style-name']), named = this.idOf(auto ? auto.attrs['parent-style-name'] : x.attrs['style-name'], 'text'), charStyle = named && named !== 'DefaultParagraphFont' && this.attrs.styles.styles.some(s => s.id === named && s.type === 'character') ? named : null
          const lineColor = color(child(auto, 'text-properties')?.attrs['text-underline-color'])
          const run = { ...ctx.run, ...(charStyle ? resolveCharacterStyle(this.attrs.styles, charStyle) : {}) }; Object.assign(run, clean(readRun(child(auto, 'text-properties'), run)))
          const link = x.name === 'a' && x.attrs.href ? [mark('link', { href: x.attrs.href.startsWith('#') ? '#' + decodeURIComponent(x.attrs.href.slice(1)).replace(/\|(outline|region)$/, '') : x.attrs.href, title: x.attrs.title ?? null })] : []
          this.inline(x.children, { run, base: ctx.base, charStyle: charStyle ?? ctx.charStyle, marks: [...ctx.marks, ...link], lineColor: lineColor ?? ctx.lineColor }, out, space); break
        }
        case 'bookmark': case 'bookmark-start': case 'bookmark-end': case 'reference-mark': case 'reference-mark-start': case 'reference-mark-end': if (x.attrs.name && x.attrs.name !== '_GoBack') add(schema.nodes.bookmark.create({ name: x.attrs.name, kind: x.name.endsWith('-start') ? 'start' : x.name.endsWith('-end') ? 'end' : 'point' })); break
        case 'note': { const body = child(x, 'note-body'), insertion = this.insertion; this.insertion = null; const content = body ? this.blocks(body) : []; this.insertion = insertion; const n = schema.nodes.footnote.create({ id: null, kind: x.attrs['note-class'] === 'endnote' ? 'endnote' : 'footnote', content: (content.length ? content : [para()]).map(b => b.toJSON()) }); out.push({ node: n.mark(marks().filter(m => m.type.name !== 'vert_align' && m.type.name !== 'char_style')) }); space.gap = false; break }
        case 'annotation': this.annotation(x, out); break
        case 'annotation-end': this.comments.delete('odt-' + x.attrs.name); break
        case 'change-start': case 'change-end': case 'change': this.change(x, ctx.marks, out, ctx); break
        case 'page-number': field('PAGE', x); break
        case 'page-count': field('NUMPAGES', x); break
        case 'date': case 'modification-date': case 'creation-date': case 'print-date': x.attrs.fixed === 'true' ? this.inline(x.children, ctx, out, space) : field((x.name === 'creation-date' ? 'CREATEDATE' : 'DATE') + this.format(x), x); break
        case 'time': x.attrs.fixed === 'true' ? this.inline(x.children, ctx, out, space) : field('TIME' + this.format(x), x); break
        case 'title': field('TITLE', x); break
        case 'author-name': case 'initial-creator': case 'creator': field('AUTHOR', x); break
        case 'file-name': field('FILENAME', x); break
        case 'word-count': field('NUMWORDS', x); break
        case 'sequence': field(`SEQ ${x.attrs.name ?? 'Figure'} \\* ARABIC`, x); break
        case 'bookmark-ref': case 'reference-ref': field(`${x.attrs['reference-format'] === 'page' ? 'PAGEREF' : 'REF'} ${x.attrs['ref-name'] ?? ''} \\h`, x); break
        case 'alphabetical-index-mark': case 'alphabetical-index-mark-start': { const text = x.attrs['string-value'] ?? ''; if (text) add(fieldNode(`XE "${(x.attrs.key1 ? x.attrs.key1 + ':' : '') + text}"`, '')); break }
        case 'ruby': { const reading = txt(child(x, 'ruby-text')).trim(); this.inline(child(x, 'ruby-base')?.children ?? [], ctx, out, space); if (reading) out.push({ node: schema.text(`（${reading}）`, marks()) }); break }
        case 'frame': case 'custom-shape': case 'rect': case 'ellipse': case 'line': case 'connector': case 'g': this.object(x, marks(), out); space.gap = false; break
        case 'soft-page-break': case 'toc-mark': case 'toc-mark-start': case 'toc-mark-end': case 'alphabetical-index-mark-end': case 'script': break
        default: this.inline(x.children, ctx, out, space)
      }
    }
  }
  private format(x: X): string { const p = this.dates.get(x.attrs['data-style-name'] ?? ''); return p ? ` \\@ "${p}"` : '' }
  private change(x: X, link: Mark[], out: Item[], ctx: Props): void {
    const region = this.changes.get(x.attrs['change-id']), what = region?.children.find(c => ['insertion', 'deletion', 'format-change'].includes(c.name)), info = child(what, 'change-info'), revision = { id: x.attrs['change-id'], author: txt(child(info, 'creator')) || (info?.attrs['chg-author'] ?? ''), date: (txt(child(info, 'date')) || (info?.attrs['chg-date-time'] ?? '')).slice(0, 19) + 'Z' }
    if (!what || what.name === 'format-change') return
    if (what.name === 'insertion') { if (x.name === 'change-start') this.insertion = mark('insertion', revision); else if (x.name === 'change-end') this.insertion = null; return }
    if (x.name !== 'change') return
    const deleted = mark('deletion', revision), content = what.children.filter(c => c.name !== 'change-info')
    content.forEach((c, i) => {
      if (i) out.push({ split: { ...revision, type: 'delete' } })
      const items: Item[] = [], texts = c.name === 'p' || c.name === 'h' ? [c] : [...all(c, 'p'), ...all(c, 'h')]
      texts.forEach((p, k) => { if (k) items.push({ node: schema.nodes.hard_break.create() }); this.inline(p.children, { run: ctx.run ?? {}, base: ctx.base ?? {}, charStyle: null, marks: link }, items, { gap: false }) })
      for (const item of items) if (item.node) out.push({ node: item.node.mark(deleted.addToSet(item.node.marks)) }); else out.push(item)
    })
  }
  private annotation(x: X, out: Item[]): void {
    const id = 'odt-' + (x.attrs.name ?? `c${this.attrs.comments.length + 1}`), author = txt(child(x, 'creator')), date = txt(child(x, 'date'))
    this.attrs.comments = [...this.attrs.comments, { id, author, initials: txt(child(x, 'creator-initials')) || txt(child(x, 'sender-initials')) || author.split(/\s+/).map(w => w[0] ?? '').join('').slice(0, 3), date: date ? date.slice(0, 19) + 'Z' : '', text: [...kids(x, 'p'), ...all(child(x, 'list'), 'p')].map(p => txt(p)).join('\n'), resolved: x.attrs.resolved === 'true' }]
    if (x.attrs.name && this.hasEnd(x.attrs.name)) this.comments.add(id)
    else { const last = out.findLast(i => i.node?.isText); if (last) last.node = last.node!.mark(mark('comment', { id }).addToSet(last.node!.marks)); else this.comments.add(id) }
  }
  private ends: Set<string> | null = null
  private hasEnd(name: string): boolean { this.ends ??= new Set(all(this.content, 'annotation-end').map(e => e.attrs.name)); return this.ends.has(name) }

  // ----- pictures, text boxes, shapes -----
  private object(x: X, marks: readonly Mark[], out: Item[]): void {
    const add = (type: string, attrs: Props) => { out.push({ node: schema.nodes[type].create(attrs, null, marks as Mark[]) }) }
    if (x.name === 'g') { for (const c of x.children) this.object({ ...c, attrs: { 'anchor-type': x.attrs['anchor-type'], ...c.attrs } }, marks, out); return }
    if (!['frame', 'custom-shape', 'rect', 'ellipse', 'line', 'connector'].includes(x.name)) return
    const g = child(this.style('graphic', x.attrs['style-name']), 'graphic-properties')?.attrs ?? {}, desc = (txt(child(x, 'desc')) || txt(child(x, 'title'))).trim()
    const isLine = x.name === 'line' || x.name === 'connector', x1 = length(x.attrs.x1) ?? 0, y1 = length(x.attrs.y1) ?? 0
    const width = isLine ? Math.abs((length(x.attrs.x2) ?? 0) - x1) || 1 : length(x.attrs.width) ?? length(child(x, 'text-box')?.attrs['min-width']) ?? 144, height = isLine ? Math.abs((length(x.attrs.y2) ?? 0) - y1) || 1 : length(x.attrs.height) ?? length(child(x, 'text-box')?.attrs['min-height']) ?? 72
    const turn = /rotate\s*\(\s*(-?[\d.]+)/.exec(x.attrs.transform ?? ''), place: Props = { width, height, rotation: turn ? Math.round(-Number(turn[1]) * 180 / Math.PI * 10) / 10 : 0 }
    if (x.attrs['anchor-type'] !== 'as-char') {
      const through = g.wrap === 'run-through' || !g.wrap && x.name !== 'frame', behind = through && g['run-through'] === 'background', horizontal = g['horizontal-pos'], rel = g['horizontal-rel'] ?? '', vrel = g['vertical-rel'] ?? ''
      place.wrap = behind ? 'behind' : through ? 'inFront' : g.wrap === 'none' ? 'topBottom' : 'square'
      place.position = { h: { relative: rel.startsWith('page-content') ? 'margin' : rel.startsWith('page') ? 'page' : 'column', offset: length(x.attrs.x) ?? x1, ...(['left', 'center', 'right'].includes(horizontal) ? { align: horizontal } : {}) }, v: { relative: vrel.startsWith('page-content') ? 'margin' : vrel.startsWith('page') ? 'page' : 'paragraph', offset: length(x.attrs.y) ?? y1, ...(['top', 'middle', 'bottom'].includes(g['vertical-pos']) && vrel.startsWith('page') ? { align: g['vertical-pos'] === 'middle' ? 'center' : g['vertical-pos'] } : {}) }, behindText: behind }
    }
    const picture = (href: string | undefined) => { const src = this.media.get((href ?? '').replace(/^\.\//, '')); if (src) add('image', { src, alt: desc, ...place }); return !!src }
    const object = child(x, 'object')
    if (object) {
      const math = all(this.objects.get((object.attrs.href ?? '').replace(/^\.\//, '').replace(/\/.*$/, '')) ?? child(object, 'math'), 'math')[0]
      if (math) { const latex = mathmlToLatex(math); if (latex) { add('equation', { latex, display: math.attrs.display === 'block' }); return } }
    }
    const pictures = kids(x, 'image')
    // SVG with a bitmap fallback, or an object with its replacement picture: the first one we hold.
    if (pictures.length && !child(x, 'text-box')) { const bitmap = pictures.find(p => /\.(png|jpe?g|gif)$/i.test(p.attrs.href ?? '')) ?? pictures[0]; if (picture(bitmap.attrs.href)) return; for (const p of pictures) { const data = txt(child(p, 'binary-data')).replace(/\s/g, ''); if (data) { add('image', { src: `data:${data.startsWith('/9j/') ? 'image/jpeg' : 'image/png'};base64,${data}`, alt: desc, ...place }); return } } }
    const box = child(x, 'text-box') ?? (x.name === 'frame' ? undefined : x); if (!box) { if (desc) out.push({ node: schema.text(desc, marks) }); return }
    const lines: string[] = [], inner: Item[] = []
    const visit = (e: X) => { for (const c of e.children) if (c.name === 'p' || c.name === 'h') { const items: Item[] = []; this.inline(c.children, { run: {}, base: {}, charStyle: null, marks: [] }, items, { gap: true }); lines.push(items.map(i => !i.node ? '\n' : i.node.type.name === 'tab' ? '\t' : i.node.type.name === 'hard_break' ? '\n' : i.node.text ?? i.node.attrs.result ?? '').join('')); inner.push(...items.filter(i => i.node && ['image', 'shape', 'equation', 'footnote'].includes(i.node.type.name))) } else if (c.name !== 'desc' && c.name !== 'title') visit(c) }
    visit(box)
    const kind = isLine ? (g['marker-end'] ? 'arrow' : 'line') : x.name === 'ellipse' ? 'ellipse' : x.name === 'rect' ? 'rect' : ({ 'round-rectangle': 'roundRect', ellipse: 'ellipse', 'isosceles-triangle': 'triangle', rectangle: 'rect', line: 'line' } as Props)[child(x, 'enhanced-geometry')?.attrs.type ?? ''] ?? (x.name === 'frame' ? 'textBox' : 'rect')
    const edge = border(g['border-top'] ?? g.border), stroke = x.name === 'frame' ? (edge && edge.style !== 'none' ? edge.color : 'none') : g.stroke === 'none' ? 'none' : color(g['stroke-color']) ?? '#000000'
    if (lines.some(l => l.trim()) || !inner.length) add('shape', { kind, text: lines.join('\n'), fill: isLine || g.fill === 'none' ? 'none' : color(g['fill-color']) ?? color(g['background-color']) ?? (x.name === 'frame' ? 'none' : '#729fcf'), stroke, strokeWidth: x.name === 'frame' ? edge?.width ?? 1 : length(g['stroke-width']) || .75, ...place })
    out.push(...inner.map(i => ({ node: i.node!.mark(marks) })))
  }
}
/** An ODF date style as a Word date picture. */
function picture(style: X): string {
  return style.children.map(c => { const long = c.attrs.style === 'long'; switch (c.name) {
    case 'text': return txt(c).replace(/[a-z]+/gi, "'$&'"); case 'day': return long ? 'dd' : 'd'; case 'day-of-week': return long ? 'dddd' : 'ddd'; case 'year': return long ? 'yyyy' : 'yy'
    case 'month': return c.attrs.textual === 'true' ? long ? 'MMMM' : 'MMM' : long ? 'MM' : 'M'; case 'hours': return (style.children.some(k => k.name === 'am-pm') ? 'h' : 'H').repeat(long ? 2 : 1); case 'minutes': return long ? 'mm' : 'm'; case 'seconds': return long ? 'ss' : 's'; case 'am-pm': return 'am/pm'
  } return '' }).join('')
}
const clean = (r: RunProps): RunProps => Object.fromEntries(Object.entries(r).filter(([, v]) => v !== undefined)) as RunProps
const cleanPara = (p: Props): Props => { const { dropCap: _d, suppressLineNumbers: _s, direction: _r, pageBreakBefore, ...rest } = p; return pageBreakBefore ? { ...rest, pageBreakBefore } : rest }
/** A start and end with nothing between them is a point; a trailing collapsed space is not shown. */
function tidy(nodes: PMNode[]): PMNode[] {
  const out: PMNode[] = []
  for (const n of nodes) {
    const last = out.at(-1)
    if (n.type.name === 'bookmark' && n.attrs.kind === 'end' && last?.type.name === 'bookmark' && last.attrs.kind === 'start' && last.attrs.name === n.attrs.name) { out[out.length - 1] = schema.nodes.bookmark.create({ name: n.attrs.name, kind: 'point' }, null, last.marks as Mark[]); continue }
    out.push(n)
  }
  return out
}
