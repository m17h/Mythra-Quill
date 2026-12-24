/** OpenDocument Text export (ODF 1.3): named styles stay named, direct formatting becomes automatic styles. */
import JSZip from 'jszip'
import katex from 'katex'
import type { Mark, Node as PMNode } from 'prosemirror-model'
import { schema, type HeaderFooterSet, type SectionAttrs } from '../../model/schema'
import { blocksFromJSON, docAttrs, type DocAttrs } from '../../model/document'
import type { LevelDef, NumberingDef } from '../../model/numbering'
import type { BorderEdge, Borders, RunProps } from '../../model/styles'
import { esc, tag } from '../docx/xml'
import { IMAGE_EXT, readDataUrl } from '../binary'
import { cellFormat, effectivePara, effectiveRun, tableGrid, type CellFormat, type Props } from '../formatting'
import { controlText, tocInstruction, tocLine } from '../generated'

const pt = (v: number | null | undefined): string => `${Math.round((v ?? 0) * 100) / 100}pt`
const NS = Object.entries({
  office: 'urn:oasis:names:tc:opendocument:xmlns:office:1.0', style: 'urn:oasis:names:tc:opendocument:xmlns:style:1.0', text: 'urn:oasis:names:tc:opendocument:xmlns:text:1.0', table: 'urn:oasis:names:tc:opendocument:xmlns:table:1.0',
  draw: 'urn:oasis:names:tc:opendocument:xmlns:drawing:1.0', fo: 'urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0', svg: 'urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0', number: 'urn:oasis:names:tc:opendocument:xmlns:datastyle:1.0',
  meta: 'urn:oasis:names:tc:opendocument:xmlns:meta:1.0', xlink: 'http://www.w3.org/1999/xlink', dc: 'http://purl.org/dc/elements/1.1/', ooow: 'http://openoffice.org/2004/writer', loext: 'urn:org:documentfoundation:names:experimental:office:xmlns:loext:1.0'
}).map(([k, v]) => `xmlns:${k}="${v}"`).join(' ')
const root = (name: string, body: string): string => `<?xml version="1.0" encoding="UTF-8"?>\n<office:${name} ${NS} office:version="1.3">${body}</office:${name}>`
const NUM: Record<string, string> = { decimal: '1', decimalZero: '01', lowerLetter: 'a', upperLetter: 'A', lowerRoman: 'i', upperRoman: 'I' }
const UNDERLINE: Record<string, [string, string, string]> = { single: ['solid', 'single', 'auto'], words: ['solid', 'single', 'auto'], double: ['solid', 'double', 'auto'], thick: ['solid', 'single', 'bold'], dotted: ['dotted', 'single', 'auto'], dashed: ['dash', 'single', 'auto'], dotDash: ['dot-dash', 'single', 'auto'], wave: ['wave', 'single', 'auto'] }
const GEOMETRY: Record<string, string> = { rect: 'rectangle', roundRect: 'round-rectangle', ellipse: 'ellipse', triangle: 'isosceles-triangle' }
/** Style names are XML names: LibreOffice encodes the rest as _20_. */
const encode = (id: string): string => id.replace(/[^\p{L}\p{N}-]/gu, c => `_${c.codePointAt(0)!.toString(16)}_`)
const edge = (e: BorderEdge | undefined): string => !e || e.style === 'none' ? 'none' : `${pt(Math.max(e.width, e.style === 'double' ? 1.5 : .25))} ${({ double: 'double', dotted: 'dotted', dashed: 'dashed' } as Props)[e.style] ?? 'solid'} ${e.color}`
const borderAttrs = (b: Borders | null | undefined): Props => b ? Object.fromEntries((['top', 'left', 'bottom', 'right'] as const).map(s => ['fo:border-' + s, edge(b[s])])) : {}

function runXml(r: RunProps, underlineColor?: string | null): string {
  const a: Props = {}
  if (r.fontFamily) { a['style:font-name'] = r.fontFamily; a['fo:font-family'] = `'${r.fontFamily.replace(/'/g, '')}'`; a['style:font-name-asian'] = r.fontFamily; a['style:font-family-asian'] = a['fo:font-family'] }
  if (r.fontSize) { a['fo:font-size'] = pt(r.fontSize); a['style:font-size-asian'] = pt(r.fontSize); a['style:font-size-complex'] = pt(r.fontSize) }
  if (r.bold !== undefined) { a['fo:font-weight'] = r.bold ? 'bold' : 'normal'; a['style:font-weight-asian'] = a['fo:font-weight']; a['style:font-weight-complex'] = a['fo:font-weight'] }
  if (r.italic !== undefined) { a['fo:font-style'] = r.italic ? 'italic' : 'normal'; a['style:font-style-asian'] = a['fo:font-style']; a['style:font-style-complex'] = a['fo:font-style'] }
  if (r.color) a['fo:color'] = r.color
  if (r.highlight) a['fo:background-color'] = r.highlight
  if (r.caps !== undefined) a['fo:text-transform'] = r.caps ? 'uppercase' : 'none'
  if (r.smallCaps !== undefined) a['fo:font-variant'] = r.smallCaps ? 'small-caps' : 'normal'
  if (r.hidden !== undefined) a['text:display'] = r.hidden ? 'none' : 'true'
  if (r.underline) { const u = UNDERLINE[r.underline]; if (!u) a['style:text-underline-style'] = 'none'; else { [a['style:text-underline-style'], a['style:text-underline-type'], a['style:text-underline-width']] = u; a['style:text-underline-color'] = underlineColor ?? 'font-color'; if (r.underline === 'words') a['style:text-underline-mode'] = 'skip-white-space' } }
  if (r.strike || r.doubleStrike) { a['style:text-line-through-style'] = 'solid'; a['style:text-line-through-type'] = r.doubleStrike ? 'double' : 'single' } else if (r.strike === false || r.doubleStrike === false) a['style:text-line-through-style'] = 'none'
  if (r.vertAlign) a['style:text-position'] = r.vertAlign === 'superscript' ? 'super 58%' : r.vertAlign === 'subscript' ? 'sub 58%' : '0% 100%'
  if (r.charSpacing !== undefined) a['fo:letter-spacing'] = r.charSpacing ? pt(r.charSpacing) : 'normal'
  return Object.keys(a).length ? tag('style:text-properties', a) : ''
}
function paraXml(p: Props, extra: Props = {}): string {
  const a: Props = { ...extra }, put = (key: string, name: string) => { if (p[key] != null) a[name] = pt(p[key]) }
  put('indentLeft', 'fo:margin-left'); put('indentRight', 'fo:margin-right'); put('indentFirstLine', 'fo:text-indent'); put('spaceBefore', 'fo:margin-top'); put('spaceAfter', 'fo:margin-bottom')
  if (p.align) a['fo:text-align'] = ({ left: 'start', right: 'end' } as Props)[p.align] ?? p.align
  if (p.lineSpacing != null) { const rule = p.lineRule ?? 'auto'; if (rule === 'auto') a['fo:line-height'] = `${Math.round(p.lineSpacing * 100)}%`; else a[rule === 'exact' ? 'fo:line-height' : 'style:line-height-at-least'] = pt(p.lineSpacing) }
  if (p.keepNext != null) a['fo:keep-with-next'] = p.keepNext ? 'always' : 'auto'
  if (p.keepLines != null) a['fo:keep-together'] = p.keepLines ? 'always' : 'auto'
  if (p.pageBreakBefore != null) a['fo:break-before'] = p.pageBreakBefore ? 'page' : 'auto'
  if (p.widowControl != null) { a['fo:widows'] = p.widowControl ? 2 : 0; a['fo:orphans'] = p.widowControl ? 2 : 0 }
  if (p.contextualSpacing != null) a['style:contextual-spacing'] = !!p.contextualSpacing
  if (p.shading) a['fo:background-color'] = p.shading
  if (p.direction) a['style:writing-mode'] = p.direction === 'rtl' ? 'rl-tb' : 'lr-tb'
  if (p.suppressLineNumbers) { a['text:number-lines'] = false; a['text:line-number'] = 0 }
  if (p.borders) { Object.assign(a, borderAttrs(p.borders)); for (const s of ['top', 'left', 'bottom', 'right']) if (p.borders[s]?.space) a['fo:padding-' + s] = pt(p.borders[s].space) }
  const tabs = p.tabs ? tag('style:tab-stops', {}, p.tabs.filter((t: Props) => t.align !== 'clear' && t.align !== 'bar').map((t: Props) => tag('style:tab-stop', { 'style:position': pt(t.pos), 'style:type': t.align === 'decimal' ? 'char' : t.align, 'style:char': t.align === 'decimal' ? '.' : undefined, 'style:leader-style': t.leader && t.leader !== 'none' ? ({ dot: 'dotted', middleDot: 'dotted', hyphen: 'dash', underscore: 'solid' } as Props)[t.leader] : undefined, 'style:leader-text': t.leader && t.leader !== 'none' ? ({ dot: '.', middleDot: '·', hyphen: '-', underscore: '_' } as Props)[t.leader] : undefined })).join('')) : ''
  const cap = p.dropCap ? tag('style:drop-cap', { 'style:lines': p.dropCap.lines, 'style:length': 1, 'style:distance': '2pt' }) : ''
  return Object.keys(a).length || tabs || cap ? tag('style:paragraph-properties', a, tabs + cap) : ''
}
/** Text with its spaces kept: ODF folds runs of blanks like HTML. */
function textXml(s: string, state: { blank: boolean }): string {
  let out = ''
  for (const part of s.split(/( +|\t|\n)/)) {
    if (!part) continue
    if (part === '\t') { out += '<text:tab/>'; state.blank = false } else if (part === '\n') { out += '<text:line-break/>'; state.blank = true }
    else if (part[0] === ' ') { const n = part.length - (state.blank ? 0 : 1); if (!state.blank) out += ' '; if (n) out += tag('text:s', { 'text:c': n > 1 ? n : undefined }); state.blank = !n }
    else { out += esc(part); state.blank = false }
  }
  return out
}

class OdtWriter {
  private readonly zip = new JSZip()
  private readonly attrs: DocAttrs
  private readonly manifest: [string, string][] = []
  /** Automatic styles, kept apart for content.xml and styles.xml (headers and footers). */
  private readonly scopes = { content: new Map<string, string>(), styles: new Map<string, string>() }
  private scope: 'content' | 'styles' = 'content'
  private readonly fonts = new Set<string>()
  private readonly anchors = new Set<string>()
  private readonly sequences = new Set<string>()
  private readonly usedLists = new Set<string>()
  private readonly lists = new Map<string, string>()
  private readonly changes = new Map<string, string>()
  private readonly commentLeft = new Map<string, number>()
  private readonly commentOpen = new Set<string>()
  private notes = { footnote: 0, endnote: 0 }
  private pictures = 0
  private objects = 0
  private shapes = 0
  private textWidth = 468

  constructor(private readonly doc: PMNode) { this.attrs = docAttrs(doc) }

  async write(): Promise<Uint8Array> {
    // Must be the first entry, uncompressed.
    this.zip.file('mimetype', 'application/vnd.oasis.opendocument.text', { compression: 'STORE' })
    this.doc.descendants(n => {
      if (n.type.name === 'toc') for (const e of n.attrs.entries as Props[]) if (e.target) this.anchors.add(e.target)
      for (const m of n.marks) if (m.type.name === 'comment') this.commentLeft.set(m.attrs.id, (this.commentLeft.get(m.attrs.id) ?? 0) + 1)
    })
    const { masters, layouts, body } = this.sections()
    const styles = this.namedStyles(), sheetFonts = () => tag('office:font-face-decls', {}, [...this.fonts].map(f => tag('style:font-face', { 'style:name': f, 'svg:font-family': `'${f.replace(/'/g, '')}'` })).join(''))
    const listStyles = () => this.attrs.numbering.filter(n => this.usedLists.has(n.id)).map(n => this.listStyle(n)).join('')
    const automatic = (scope: 'content' | 'styles') => [...this.scopes[scope]].map(([key, name]) => key.replace('\u0000', name)).join('')
    const decls = this.sequences.size ? tag('text:sequence-decls', {}, [...this.sequences].map(s => tag('text:sequence-decl', { 'text:display-outline-level': 0, 'text:name': s })).join('')) : ''
    const tracked = this.changes.size ? tag('text:tracked-changes', { 'text:track-changes': this.attrs.settings.trackChanges }, [...this.changes.values()].join('')) : ''
    this.zip.file('content.xml', root('document-content', sheetFonts() + tag('office:automatic-styles', {}, listStyles() + automatic('content')) + tag('office:body', {}, tag('office:text', {}, tracked + decls + body))))
    this.zip.file('styles.xml', root('document-styles', sheetFonts() + styles + tag('office:automatic-styles', {}, listStyles() + layouts + automatic('styles')) + tag('office:master-styles', {}, masters)))
    this.zip.file('meta.xml', this.metaXml())
    const files: [string, string][] = [['/', 'application/vnd.oasis.opendocument.text'], ['content.xml', 'text/xml'], ['styles.xml', 'text/xml'], ['meta.xml', 'text/xml'], ...this.manifest]
    this.zip.file('META-INF/manifest.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.3">${files.map(([path, type]) => tag('manifest:file-entry', { 'manifest:full-path': path, 'manifest:version': path === '/' ? '1.3' : undefined, 'manifest:media-type': type })).join('')}</manifest:manifest>`)
    return this.zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
  }

  // ----- styles -----
  private auto(family: string, prefix: string, attrs: Props, body: string, element = 'style:style'): string {
    const map = this.scopes[this.scope], key = tag(element, { 'style:name': '\u0000', 'style:family': element === 'style:style' ? family : undefined, ...attrs }, body).replace(/style:name="[^"]*"/, 'style:name="\u0000"')
    let name = map.get(key); if (!name) { name = prefix + (map.size + 1); map.set(key, name) } return name
  }
  private run(r: RunProps, underlineColor?: string | null): string { if (r.fontFamily) this.fonts.add(r.fontFamily); return runXml(r, underlineColor) }
  private namedStyles(): string {
    const { styles } = this.attrs, d = styles.defaults
    let s = tag('style:default-style', { 'style:family': 'graphic' }, tag('style:paragraph-properties', { 'style:writing-mode': 'lr-tb' }))
    const [language, country] = (this.attrs.settings.language || 'en-US').split('-')
    s += tag('style:default-style', { 'style:family': 'paragraph' }, paraXml(d.para, { 'style:tab-stop-distance': pt(this.attrs.settings.defaultTabStop) }) + this.run({ fontSize: 12, ...d.run }).replace(/\/>$/, ` fo:language="${esc(language)}" fo:country="${esc(country ?? 'none')}"/>`))
    s += tag('style:default-style', { 'style:family': 'table' }, tag('style:table-properties', { 'table:border-model': 'collapsing' }))
    for (const x of styles.styles) {
      if (x.type === 'table') continue
      const paragraph = x.type === 'paragraph', level = /^Heading(\d)$/.exec(x.id)?.[1]
      s += tag('style:style', { 'style:name': encode(x.id), 'style:display-name': x.name, 'style:family': paragraph ? 'paragraph' : 'text', 'style:parent-style-name': x.basedOn && x.basedOn !== x.id && styles.styles.some(b => b.id === x.basedOn && b.type === x.type) ? encode(x.basedOn) : undefined, 'style:next-style-name': paragraph && x.next ? encode(x.next) : undefined, 'style:default-outline-level': level }, (paragraph ? paraXml(x.para ?? {}) : '') + this.run(x.run ?? {}))
    }
    return tag('office:styles', {}, s)
  }
  private listStyle(n: NumberingDef): string {
    return tag('text:list-style', { 'style:name': this.listName(n.id) }, n.levels.slice(0, 9).map((l: LevelDef, i) => {
      const shown = [...l.text.matchAll(/%(\d)/g)].map(m => Number(m[1])), prefix = l.text.slice(0, Math.max(0, l.text.indexOf('%'))), suffix = shown.length ? l.text.slice(l.text.lastIndexOf('%') + 2) : ''
      const place = tag('style:list-level-properties', { 'text:list-level-position-and-space-mode': 'label-alignment', 'fo:text-align': ({ right: 'end', center: 'center' } as Props)[l.align ?? ''] }, tag('style:list-level-label-alignment', { 'text:label-followed-by': l.suffix === 'space' ? 'space' : l.suffix === 'nothing' ? 'nothing' : 'listtab', 'text:list-tab-stop-position': l.suffix && l.suffix !== 'tab' ? undefined : pt(l.indent), 'fo:text-indent': pt(-l.hanging), 'fo:margin-left': pt(l.indent) }))
      if (l.font) this.fonts.add(l.font)
      const font = l.font ? tag('style:text-properties', { 'style:font-name': l.font, 'fo:font-family': `'${l.font}'` }) : ''
      return l.format === 'bullet' ? tag('text:list-level-style-bullet', { 'text:level': i + 1, 'text:bullet-char': l.text || '•' }, place + font)
        : tag('text:list-level-style-number', { 'text:level': i + 1, 'style:num-prefix': prefix || undefined, 'style:num-suffix': suffix || undefined, 'style:num-format': l.format === 'none' ? '' : NUM[l.format] ?? '1', 'text:display-levels': shown.length > 1 ? shown.length : undefined, 'text:start-value': l.start !== 1 ? l.start : undefined }, place + font)
    }).join(''))
  }
  private listName(id: string): string { this.usedLists.add(id); let n = this.lists.get(id); if (!n) { n = 'L' + (this.lists.size + 1); this.lists.set(id, n) } return n }
  private metaXml(): string {
    const m = this.attrs.metadata, el = (name: string, v: string) => v ? tag(name, {}, esc(v)) : ''
    return root('document-meta', tag('office:meta', {}, tag('meta:generator', {}, 'Mythra Quill') + el('dc:title', m.title) + el('dc:subject', m.subject) + el('dc:description', m.description) + m.keywords.split(',').map(k => el('meta:keyword', k.trim())).join('') + el('meta:initial-creator', m.author) + el('dc:creator', m.lastModifiedBy || m.author) + el('meta:creation-date', m.created) + el('dc:date', m.modified)))
  }

  // ----- pages -----
  private sections(): { masters: string; layouts: string; body: string } {
    let masters = '', layouts = '', body = '', headers: HeaderFooterSet = {}, footers: HeaderFooterSet = {}, number = 0
    this.doc.forEach((node, _pos, index) => {
      const a = node.attrs as SectionAttrs, c = a.columns, previous = index ? this.doc.child(index - 1).attrs as SectionAttrs : null
      headers = { ...headers, ...a.headers }; footers = { ...footers, ...a.footers }
      const samePage = !!previous && a.breakType === 'continuous' && previous.pageWidth === a.pageWidth && previous.pageHeight === a.pageHeight, m = a.margins
      this.textWidth = Math.max(72, a.pageWidth - m.left - m.right)
      const list: PMNode[] = []; node.forEach(b => { list.push(b) })
      const columns = c.count > 1 ? tag('style:columns', { 'fo:column-count': c.count, 'fo:column-gap': pt(c.space) }, c.separator ? tag('style:column-sep', { 'style:width': '0.5pt', 'style:color': '#000000', 'style:height': '100%' }) : '') : ''
      if (samePage) { const content = this.blocks(list); body += columns ? tag('text:section', { 'text:style-name': this.auto('section', 'Sect', {}, tag('style:section-properties', {}, columns)), 'text:name': `Section${index + 1}` }, content) : content; return }
      const name = `MP${++number}`, has = (set: HeaderFooterSet) => !!(set.default || set.first && a.titlePage || set.even && this.attrs.settings.evenAndOddHeaders), top = has(headers), bottom = has(footers)
      const area = (kind: string, gap: number) => tag(`style:${kind}-style`, {}, tag('style:header-footer-properties', { 'fo:min-height': pt(gap), 'style:dynamic-spacing': true }))
      layouts += tag('style:page-layout', { 'style:name': 'PL' + number }, tag('style:page-layout-properties', { 'fo:page-width': pt(a.pageWidth), 'fo:page-height': pt(a.pageHeight), 'style:print-orientation': a.orientation, 'fo:margin-top': pt(top ? Math.min(m.header, m.top) : m.top), 'fo:margin-bottom': pt(bottom ? Math.min(m.footer, m.bottom) : m.bottom), 'fo:margin-left': pt(m.left + m.gutter), 'fo:margin-right': pt(m.right), 'style:num-format': NUM[a.pageNumberFormat] ?? '1', 'fo:background-color': this.attrs.settings.pageColor || undefined }, columns) + (top ? area('header', Math.max(0, m.top - m.header)) : '') + (bottom ? area('footer', Math.max(0, m.bottom - m.footer)) : ''))
      this.scope = 'styles'
      const part = (el: string, json: Props[] | undefined) => json ? tag(`style:${el}`, {}, this.blocks(blocksFromJSON(json)) || '<text:p/>') : ''
      const set = (kind: 'header' | 'footer', s: HeaderFooterSet) => !has(s) ? '' : (part(kind, s.default) || tag(`style:${kind}`, {}, '<text:p/>')) + (this.attrs.settings.evenAndOddHeaders ? part(kind + '-left', s.even) : '')
      masters += tag('style:master-page', { 'style:name': name, 'style:page-layout-name': 'PL' + number }, set('header', headers) + set('footer', footers))
      // A different first page is a page style of its own that hands over to the other one. Word refuses style:header-first.
      const title = !!a.titlePage && (top || bottom), opening = (kind: 'header' | 'footer', s: HeaderFooterSet) => !has(s) ? '' : part(kind, s.first) || tag(`style:${kind}`, {}, '<text:p/>')
      if (title) masters += tag('style:master-page', { 'style:name': name + 'F', 'style:page-layout-name': 'PL' + number, 'style:next-style-name': name }, opening('header', headers) + opening('footer', footers))
      this.scope = 'content'
      const start: Props = { 'style:master-page-name': title ? name + 'F' : name }, first = list[0]
      if (first?.type.name !== 'paragraph' && first?.type.name !== 'table') list.unshift(schema.nodes.paragraph.create({ spaceBefore: 0, spaceAfter: 0, lineSpacing: 1, lineRule: 'exact' }))
      body += this.blocks(list, undefined, { ...start, number: a.pageNumberStart })
    })
    return { masters, layouts, body }
  }

  // ----- blocks -----
  private blocks(list: PMNode[], cell?: CellFormat, start?: Props): string {
    let out = ''
    for (let i = 0; i < list.length; i++) {
      const b = list[i], begin = i === 0 ? start : undefined
      if (b.type.name === 'paragraph' && b.attrs.numId && this.attrs.numbering.some(n => n.id === b.attrs.numId)) {
        const group = [b]; while (list[i + 1]?.type.name === 'paragraph' && list[i + 1].attrs.numId === b.attrs.numId) group.push(list[++i])
        out += this.list(group, cell, begin)
      } else out += this.block(b, cell, begin)
    }
    return out
  }
  private readonly started = new Set<string>()
  private list(group: PMNode[], cell?: CellFormat, start?: Props): string {
    const id = group[0].attrs.numId as string, name = this.listName(id), again = this.started.has(id); this.started.add(id)
    let at = 0
    const build = (level: number): string => {
      let s = ''
      while (at < group.length) {
        const own = Math.min(8, group[at].attrs.numLevel ?? 0)
        if (own < level) break
        let item = ''
        if (own === level) { item = this.paragraph(group[at], cell, at === 0 ? start : undefined); at++ }
        if (at < group.length && Math.min(8, group[at].attrs.numLevel ?? 0) > level) item += tag('text:list', {}, build(level + 1))
        s += tag('text:list-item', {}, item)
      }
      return s
    }
    return tag('text:list', { 'text:style-name': name, 'text:continue-numbering': again ? true : undefined }, build(0))
  }
  private block(b: PMNode, cell?: CellFormat, start?: Props): string {
    switch (b.type.name) {
      case 'paragraph': return this.paragraph(b, cell, start)
      case 'table': return this.table(b, start)
      case 'page_break': return tag('text:p', { 'text:style-name': this.auto('paragraph', 'P', { 'style:parent-style-name': 'Normal' }, paraXml({ spaceBefore: 0, spaceAfter: 0, lineSpacing: 1, lineRule: 'exact' }, { 'fo:break-after': 'page' })) })
      case 'horizontal_rule': return tag('text:p', { 'text:style-name': this.auto('paragraph', 'P', { 'style:parent-style-name': 'Normal' }, paraXml({ borders: { bottom: { style: 'single', width: .5, color: '#000000', space: 1 } } })) })
      case 'toc': return this.toc(b)
    }
    return ''
  }
  private paragraph(p: PMNode, cell?: CellFormat, start?: Props, newColumn = false): string {
    // A column break belongs to a paragraph's style here, so the text after one is a paragraph of its own.
    const pieces: PMNode[][] = [[]]
    p.forEach(c => { if (c.type.name === 'hard_break' && c.attrs.type === 'column') pieces.push([]); else pieces.at(-1)!.push(c) })
    if (pieces.length > 1) return pieces.map((nodes, i) => i || nodes.length ? this.paragraph(p.type.create(i > 1 ? { ...p.attrs, id: null } : p.attrs, nodes), cell, i ? undefined : start, i > 0) : '').join('')
    const a = p.attrs, { styles } = this.attrs, listed = a.numId && this.attrs.numbering.some(n => n.id === a.numId), { para, run } = effectivePara(styles, a, this.attrs.numbering, cell), plain = effectivePara(styles, { styleId: a.styleId }, [])
    const direct: Props = Object.fromEntries(Object.entries(a).filter(([k, v]) => v !== null && !['id', 'styleId', 'numId', 'numLevel', 'markRevision', 'propRevision', 'outlineLevel'].includes(k)))
    if (listed) { direct.indentLeft = para.indentLeft; direct.indentFirstLine = para.indentFirstLine }
    if (cell && a.styleId === 'Normal') for (const [k, v] of Object.entries(cell.para)) if (v != null && direct[k] === undefined) direct[k] = v
    if ((direct.lineSpacing === undefined) !== (direct.lineRule === undefined)) { direct.lineSpacing = para.lineSpacing; direct.lineRule = para.lineRule }
    const own: RunProps = Object.fromEntries(Object.entries(run).filter(([k, v]) => v !== undefined && v !== (plain.run as Props)[k])), { number, ...master } = start ?? {}
    // A page style is applied by a break, so the first paragraph must ask for one.
    const body = paraXml(direct, { ...(number != null ? { 'style:page-number': number } : start ? { 'style:page-number': 'auto' } : {}), ...(newColumn ? { 'fo:break-before': 'column' } : {}) }) + this.run(own), named = encode(styles.styles.some(s => s.id === a.styleId) ? a.styleId : 'Normal')
    const style = body || start ? this.auto('paragraph', 'P', { 'style:parent-style-name': named, ...master }, body) : named
    const anchor = a.id && this.anchors.has(a.id) ? tag('text:bookmark', { 'text:name': a.id }) : '', level = para.outlineLevel != null && para.outlineLevel < 9 ? para.outlineLevel + 1 : 0
    return tag(level ? 'text:h' : 'text:p', { 'text:style-name': style, 'text:outline-level': level || undefined }, anchor + this.inline(p, run))
  }
  private toc(n: PMNode): string {
    const kind = n.attrs.kind ?? 'toc', index = tocInstruction(n.attrs) !== null, entries = n.attrs.entries as Props[], figures = kind === 'figures'
    const lines = entries.map(e => {
      const { text, page } = tocLine(n.attrs, e), wanted = kind === 'toc' ? 'TOC' + e.level : figures ? 'TableofFigures' : kind === 'index' ? 'Index' + e.level : 'Bibliography', style = this.attrs.styles.styles.some(s => s.id === wanted) ? wanted : 'Normal'
      const content = textXml(text, { blank: true }) + (page ? '<text:tab/>' + esc(page) : ''), name = this.auto('paragraph', 'P', { 'style:parent-style-name': encode(style) }, page ? paraXml({ tabs: [{ pos: this.textWidth, align: 'right', leader: n.attrs.leader === 'none' ? 'none' : n.attrs.leader ?? 'dot' }] }) : '')
      return tag('text:p', { 'text:style-name': name }, e.target && n.attrs.hyperlinks ? tag('text:a', { 'xlink:type': 'simple', 'xlink:href': '#' + e.target }, content) : content)
    }).join('')
    const title = n.attrs.title ? tag('text:p', { 'text:style-name': 'TOCHeading' }, textXml(n.attrs.title, { blank: true })) : ''
    if (!index) return title + lines
    const template = (i: number) => tag('text:table-of-content-entry-template', { 'text:outline-level': i, 'text:style-name': 'TOC' + i }, '<text:index-entry-link-start/><text:index-entry-text/><text:index-entry-tab-stop style:type="right" style:leader-char="."/><text:index-entry-page-number/><text:index-entry-link-end/>')
    const wrapped = (title ? tag('text:index-title', { 'text:name': `Contents${this.shapes}_Head` }, title) : '') + lines
    return figures ? tag('text:illustration-index', { 'text:name': `Figures${++this.shapes}`, 'text:protected': false }, tag('text:illustration-index-source', { 'text:caption-sequence-name': n.attrs.options?.label ?? 'Figure', 'text:caption-sequence-format': 'text' }, tag('text:index-title-template', {}, esc(n.attrs.title ?? ''))) + tag('text:index-body', {}, wrapped))
      : tag('text:table-of-content', { 'text:name': `Contents${++this.shapes}`, 'text:protected': false }, tag('text:table-of-content-source', { 'text:outline-level': n.attrs.levels }, tag('text:index-title-template', { 'text:style-name': 'TOCHeading' }, esc(n.attrs.title ?? '')) + Array.from({ length: 9 }, (_, i) => template(i + 1)).join('')) + tag('text:index-body', {}, wrapped))
  }
  private table(t: PMNode, start?: Props): string {
    const grid = tableGrid(t), a = t.attrs, rows = grid.cells.length, widths = grid.widths.map(w => w * .75), total = widths.reduce((x, y) => x + y, 0), { number, ...master } = start ?? {}
    const props = tag('style:table-properties', { 'style:width': pt(total), 'fo:margin-left': a.align === 'left' ? pt(a.indent ?? 0) : undefined, 'table:align': a.align === 'center' ? 'center' : a.align === 'right' ? 'right' : 'left', 'table:border-model': 'collapsing', 'style:page-number': number ?? undefined })
    const name = this.auto('table', 'Table', master, props), open = new Map<number, { until: number; span: number }>()
    const columns = widths.map(w => tag('table:table-column', { 'table:style-name': this.auto('table-column', 'Co', {}, tag('style:table-column-properties', { 'style:column-width': pt(w) })) })).join('')
    let headerRows = 0; while (headerRows < rows - 1 && t.child(headerRows).attrs.header) headerRows++
    const lines = grid.cells.map((cells, r) => {
      const ra = t.child(r).attrs; let out = '', col = 0
      const covered = () => { while ((open.get(col)?.until ?? 0) > r) { out += '<table:covered-table-cell/>'; col++ } }
      for (const c of cells) {
        covered()
        const f = cellFormat(this.attrs.styles, t, c.node, c.row, c.col, rows, grid.cols), ca = c.node.attrs, list: PMNode[] = []; c.node.forEach(b => { list.push(b) })
        const style = this.auto('table-cell', 'Ce', {}, tag('style:table-cell-properties', { ...borderAttrs(f.borders), 'fo:background-color': f.fill ?? undefined, 'style:vertical-align': ca.vAlign === 'center' ? 'middle' : ca.vAlign === 'bottom' ? 'bottom' : 'top', 'fo:padding-top': pt(f.padding.top), 'fo:padding-right': pt(f.padding.right), 'fo:padding-bottom': pt(f.padding.bottom), 'fo:padding-left': pt(f.padding.left), 'style:writing-mode': ca.textDirection ? 'tb-rl' : undefined }))
        out += tag('table:table-cell', { 'table:style-name': style, 'table:number-columns-spanned': ca.colspan > 1 ? ca.colspan : undefined, 'table:number-rows-spanned': ca.rowspan > 1 ? ca.rowspan : undefined, 'office:value-type': 'string' }, this.blocks(list, f)) + '<table:covered-table-cell/>'.repeat(ca.colspan - 1)
        for (let i = 0; i < ca.colspan; i++) open.set(col + i, { until: r + ca.rowspan, span: 1 })
        col += ca.colspan
      }
      covered()
      while (col < grid.cols) { out += tag('table:table-cell', {}, '<text:p/>'); col++ }
      return tag('table:table-row', { 'table:style-name': this.auto('table-row', 'Ro', {}, tag('style:table-row-properties', { [ra.heightRule === 'exact' ? 'style:row-height' : 'style:min-row-height']: ra.height ? pt(ra.height) : undefined, 'fo:keep-together': ra.cantSplit ? 'always' : 'auto' })) }, out)
    })
    return tag('table:table', { 'table:name': `Table${++this.shapes}`, 'table:style-name': name }, columns + (headerRows ? tag('table:table-header-rows', {}, lines.slice(0, headerRows).join('')) : '') + lines.slice(headerRows).join(''))
  }

  // ----- inline -----
  private inline(parent: PMNode, base: RunProps): string {
    const state = { blank: true }, nodes: PMNode[] = []; parent.forEach(n => { nodes.push(n) })
    let out = ''
    for (let i = 0; i < nodes.length; i++) {
      const link = nodes[i].marks.find(m => m.type.name === 'link'), revision = revisionOf(nodes[i])
      let j = i; while (j + 1 < nodes.length && same(nodes[j + 1].marks.find(m => m.type.name === 'link'), link) && same(revisionOf(nodes[j + 1]), revision)) j++
      // Deleted text is stored elsewhere, so it does not count for the spaces around it.
      const own = revision?.type.name === 'deletion' ? { blank: true } : state
      let s = nodes.slice(i, j + 1).map(n => this.node(n, base, own)).join('')
      if (link && s) { const href = String(link.attrs.href); s = tag('text:a', { 'xlink:type': 'simple', 'xlink:href': href, 'office:title': link.attrs.title || undefined }, s) }
      if (revision && s) {
        const id = `ct${this.changes.size + 1}`, insert = revision.type.name === 'insertion', info = tag('office:change-info', {}, tag('dc:creator', {}, esc(revision.attrs.author)) + tag('dc:date', {}, esc((revision.attrs.date || '1970-01-01T00:00:00Z').replace(/Z$/, ''))))
        this.changes.set(id, tag('text:changed-region', { 'xml:id': id, 'text:id': id }, tag(insert ? 'text:insertion' : 'text:deletion', {}, info + (insert ? '' : tag('text:p', { 'text:style-name': 'Normal' }, s)))))
        s = insert ? tag('text:change-start', { 'text:change-id': id }) + s + tag('text:change-end', { 'text:change-id': id }) : tag('text:change', { 'text:change-id': id })
      }
      out += s; i = j
    }
    return out
  }
  private node(n: PMNode, base: RunProps, state: { blank: boolean }): string {
    const char = n.marks.find(m => m.type.name === 'char_style')?.attrs.styleId as string | undefined, direct = effectiveRun(this.attrs.styles, {}, n.marks.filter(m => m.type.name !== 'char_style')), known = char && this.attrs.styles.styles.some(s => s.id === char && s.type === 'character')
    let s = this.content(n, base, state)
    if (s && !['bookmark'].includes(n.type.name)) {
      const body = this.run(direct, n.marks.find(m => m.type.name === 'underline')?.attrs.color)
      if (body) s = tag('text:span', { 'text:style-name': this.auto('text', 'T', known ? { 'style:parent-style-name': encode(char) } : {}, body) }, s)
      else if (known) s = tag('text:span', { 'text:style-name': encode(char) }, s)
    }
    for (const m of n.marks) if (m.type.name === 'comment') s = this.comment(m.attrs.id, s)
    return s
  }
  private comment(id: string, s: string): string {
    const def = this.attrs.comments.find(c => c.id === id); if (!def) return s
    const at = this.attrs.comments.indexOf(def), left = (this.commentLeft.get(id) ?? 1) - 1; this.commentLeft.set(id, left)
    const note = (c: typeof def, name?: string) => tag('office:annotation', { 'office:name': name, 'loext:resolved': c.resolved || undefined }, tag('dc:creator', {}, esc(c.author)) + tag('dc:date', {}, esc((c.date || '1970-01-01T00:00:00Z').replace(/Z$/, ''))) + (c.initials ? tag('meta:creator-initials', {}, esc(c.initials)) : '') + c.text.split('\n').map(l => tag('text:p', {}, textXml(l, { blank: true }))).join(''))
    let out = s
    if (!this.commentOpen.has(id)) { this.commentOpen.add(id); out = note(def, `c${at + 1}`) + out }
    if (left <= 0) out += tag('office:annotation-end', { 'office:name': `c${at + 1}` }) + this.attrs.comments.filter(c => c.parentId === id).map(c => note(c)).join('')
    return out
  }
  private content(n: PMNode, base: RunProps, state: { blank: boolean }): string {
    const a = n.attrs
    if (n.isText) return textXml(n.text!, state)
    if (n.type.name === 'bookmark') return tag(a.kind === 'point' ? 'text:bookmark' : `text:bookmark-${a.kind}`, { 'text:name': a.name })
    if (n.type.name === 'hard_break') { state.blank = true; return '<text:line-break/>' }
    if (n.type.name === 'content_control') return textXml(controlText(a), state)
    if (n.type.name === 'field' && a.fieldType === 'XE') return this.field(a)
    state.blank = false
    switch (n.type.name) {
      case 'tab': return '<text:tab/>'
      case 'field': return this.field(a)
      case 'footnote': { const kind = a.kind === 'endnote' ? 'endnote' : 'footnote', number = ++this.notes[kind]; return tag('text:note', { 'text:id': `${kind}${number}`, 'text:note-class': kind }, tag('text:note-citation', {}, String(number)) + tag('text:note-body', {}, this.blocks(blocksFromJSON(a.content)) || '<text:p/>')) }
      case 'image': return this.image(a)
      case 'shape': return this.shape(a)
      case 'equation': return this.equation(a, base)
      case 'chart': return esc(a.title || '')
    }
    return textXml(n.textContent, state)
  }
  private field(a: Props): string {
    const code = String(a.instruction || a.fieldType), result = textXml(a.result ?? '', { blank: false }), type = String(a.fieldType).toUpperCase(), arg = /^\S+\s+"?([^\s"\\]+)/.exec(code.trim())?.[1] ?? ''
    switch (type) {
      case 'PAGE': return tag('text:page-number', { 'text:select-page': 'current' }, result)
      case 'NUMPAGES': return tag('text:page-count', {}, result)
      case 'NUMWORDS': return tag('text:word-count', {}, result)
      case 'TITLE': return tag('text:title', {}, result)
      case 'AUTHOR': return tag('text:initial-creator', {}, result)
      case 'FILENAME': return tag('text:file-name', { 'text:display': 'name-and-extension' }, result)
      case 'DATE': case 'TIME': { const picture = /\\@\s+"([^"]+)"/.exec(code)?.[1] ?? (type === 'DATE' ? 'M/d/yyyy' : 'h:mm am/pm'); return tag(type === 'DATE' ? 'text:date' : 'text:time', { 'style:data-style-name': this.auto('', 'N', {}, dateStyle(picture), type === 'DATE' ? 'number:date-style' : 'number:time-style') }, result) }
      case 'SEQ': this.sequences.add(arg || 'Figure'); return tag('text:sequence', { 'text:name': arg || 'Figure', 'text:formula': `ooow:${arg || 'Figure'}+1`, 'style:num-format': '1' }, result)
      case 'REF': case 'PAGEREF': return arg ? tag('text:bookmark-ref', { 'text:reference-format': type === 'REF' ? 'text' : 'page', 'text:ref-name': arg }, result) : result
      case 'XE': { const entry = /^XE\s+"([^"]+)"/i.exec(code)?.[1]?.split(':') ?? []; return entry.length ? tag('text:alphabetical-index-mark', { 'text:string-value': entry.at(-1), 'text:key1': entry.length > 1 ? entry[0] : undefined }) : '' }
    }
    return result
  }
  private frameStyle(a: Props, extra: Props = {}): string {
    const at = a.position, wrap = ({ square: 'dynamic', tight: 'dynamic', through: 'dynamic', topBottom: 'none', topAndBottom: 'none' } as Props)[a.wrap] ?? 'run-through', h = at?.h, v = at?.v, inline = !a.wrap || a.wrap === 'inline'
    const rel = (r: string | undefined, fallback: string) => ({ page: 'page', margin: 'page-content' } as Props)[r ?? ''] ?? fallback, align = h?.align ?? (at ? null : a.align)
    return this.auto('graphic', 'fr', {}, tag('style:graphic-properties', { ...extra, ...(inline ? { 'style:vertical-pos': 'top', 'style:vertical-rel': 'baseline' } : { 'style:wrap': wrap, 'style:number-wrapped-paragraphs': 'no-limit', 'style:run-through': at?.behindText || a.wrap === 'behind' ? 'background' : 'foreground', 'style:horizontal-pos': align ?? 'from-left', 'style:horizontal-rel': rel(h?.relative, 'paragraph'), 'style:vertical-pos': v?.align ? (v.align === 'center' ? 'middle' : v.align) : 'from-top', 'style:vertical-rel': rel(v?.relative, 'paragraph') }) }))
  }
  private place(a: Props): Props {
    const inline = !a.wrap || a.wrap === 'inline', x = a.position?.h?.offset ?? 0, y = a.position?.v?.offset ?? 0, w = a.width ?? 144, h = a.height ?? 72
    const at: Props = { 'draw:name': `Object${++this.shapes}`, 'text:anchor-type': inline ? 'as-char' : 'paragraph', 'draw:z-index': this.shapes, 'svg:width': pt(w), 'svg:height': pt(h) }
    if (a.rotation) { const r = -a.rotation * Math.PI / 180, cx = w / 2 * Math.cos(r) + h / 2 * Math.sin(r), cy = -w / 2 * Math.sin(r) + h / 2 * Math.cos(r); at['draw:transform'] = `rotate (${r.toFixed(5)}) translate (${pt((inline ? 0 : x) + w / 2 - cx)} ${pt((inline ? 0 : y) + h / 2 - cy)})` }
    else if (!inline) { at['svg:x'] = pt(x); at['svg:y'] = pt(y) }
    return at
  }
  private image(a: Props): string {
    const data = readDataUrl(a.src ?? ''); if (!data) return esc(a.alt || '[Picture]')
    const path = `Pictures/image${++this.pictures}.${IMAGE_EXT[data.mime] ?? 'bin'}`
    this.zip.file(path, data.bytes); this.manifest.push([path, data.mime])
    const border = a.border ? { 'fo:border': edge({ style: ({ dashed: 'dashed', dotted: 'dotted' } as Props)[a.border.style] ?? 'single', width: a.border.width ?? .75, color: a.border.color ?? '#000000' }) } : {}
    return tag('draw:frame', { 'draw:style-name': this.frameStyle(a, border), ...this.place({ ...a, height: a.height ?? 108 }) }, tag('draw:image', { 'xlink:href': path, 'xlink:type': 'simple', 'xlink:show': 'embed', 'xlink:actuate': 'onLoad', 'draw:mime-type': data.mime }) + (a.alt ? tag('svg:desc', {}, esc(a.alt)) : ''))
  }
  private shape(a: Props): string {
    const t = a.textStyle ?? {}, filled = a.fill && a.fill !== 'none', stroked = a.stroke && a.stroke !== 'none', place = this.place(a)
    const text = String(a.text ?? ''), run = this.run({ fontFamily: t.font, fontSize: t.size, color: t.color, ...(t.bold ? { bold: true } : {}), ...(t.italic ? { italic: true } : {}) }), p = this.auto('paragraph', 'P', { 'style:parent-style-name': 'Normal' }, paraXml({ spaceAfter: 0, lineSpacing: 1, lineRule: 'auto', align: t.align ?? (a.kind === 'textBox' ? 'left' : 'center') }) + run)
    const lines = text || a.kind === 'textBox' ? text.split('\n').map(l => tag('text:p', { 'text:style-name': p }, textXml(l, { blank: true }))).join('') : ''
    if (a.kind === 'textBox') return tag('draw:frame', { 'draw:style-name': this.frameStyle(a, { 'fo:border': stroked ? `${pt(a.strokeWidth)} solid ${a.stroke}` : 'none', 'fo:padding': '4pt', 'draw:stroke': stroked ? 'solid' : 'none', 'svg:stroke-width': pt(a.strokeWidth), 'svg:stroke-color': stroked ? a.stroke : undefined, 'draw:fill': filled ? 'solid' : 'none', 'draw:fill-color': filled ? a.fill : undefined, 'fo:background-color': filled ? a.fill : 'transparent' }), ...place }, tag('draw:text-box', {}, lines))
    const style = this.frameStyle(a, { 'draw:stroke': stroked ? 'solid' : 'none', 'svg:stroke-width': pt(a.strokeWidth), 'svg:stroke-color': stroked ? a.stroke : undefined, 'draw:fill': filled ? 'solid' : 'none', 'draw:fill-color': filled ? a.fill : undefined, 'draw:textarea-vertical-align': t.vAlign === 'top' ? 'top' : t.vAlign === 'bottom' ? 'bottom' : 'middle', ...(a.kind === 'arrow' ? { 'draw:marker-end': 'Arrow', 'draw:marker-end-width': '6pt' } : {}) })
    if (a.kind === 'line' || a.kind === 'arrow') { const x = a.position?.h?.offset ?? 0, y = a.position?.v?.offset ?? 0, { 'svg:width': _w, 'svg:height': _h, 'svg:x': _x, 'svg:y': _y, 'draw:transform': _t, ...rest } = place; return tag('draw:line', { ...rest, 'draw:style-name': style, 'svg:x1': pt(x), 'svg:y1': pt(y), 'svg:x2': pt(x + a.width), 'svg:y2': pt(y + a.height) }, lines || '<text:p/>') }
    return tag('draw:custom-shape', { ...place, 'draw:style-name': style }, (lines || '<text:p/>') + tag('draw:enhanced-geometry', geometry(a.kind, Math.round(a.width * 100), Math.round(a.height * 100))))
  }
  private equation(a: Props, base: RunProps): string {
    let math: string
    try { math = /<math[\s\S]*<\/math>/.exec(katex.renderToString(a.latex, { output: 'mathml', displayMode: !!a.display, throwOnError: true }))![0] } catch { return esc(a.latex) }
    const dir = `Object ${++this.objects}`, size = base.fontSize ?? 12, length = a.latex.replace(/\\[a-zA-Z]+|[{}^_\\]/g, 'x').length
    this.zip.file(`${dir}/content.xml`, '<?xml version="1.0" encoding="UTF-8"?>\n' + math); this.manifest.push([`${dir}/`, 'application/vnd.oasis.opendocument.formula'], [`${dir}/content.xml`, 'text/xml'])
    const place = this.place({ width: Math.min(this.textWidth, Math.max(size, length * size * .45)), height: size * (/\\(frac|sum|int|begin|binom|prod)/.test(a.latex) ? 2.4 : 1.4) })
    return tag('draw:frame', { 'draw:style-name': this.auto('graphic', 'fr', {}, tag('style:graphic-properties', { 'style:vertical-pos': 'middle', 'style:vertical-rel': 'text' })), ...place }, tag('draw:object', { 'xlink:href': `./${dir}`, 'xlink:type': 'simple', 'xlink:show': 'embed', 'xlink:actuate': 'onLoad' }))
  }
}
/** Drawn at the shape's own proportions, so round corners stay round. */
function geometry(kind: string, w: number, h: number): Props {
  const r = Math.round(Math.min(w, h) / 6)
  const path = kind === 'ellipse' ? `U ${w / 2} ${h / 2} ${w / 2} ${h / 2} 0 360 Z N` : kind === 'triangle' ? `M ${w / 2} 0 L ${w} ${h} 0 ${h} Z N`
    : kind === 'roundRect' ? `M ${r} 0 L ${w - r} 0 X ${w} ${r} L ${w} ${h - r} Y ${w - r} ${h} L ${r} ${h} X 0 ${h - r} L 0 ${r} Y ${r} 0 Z N` : `M 0 0 L ${w} 0 ${w} ${h} 0 ${h} Z N`
  return { 'svg:viewBox': `0 0 ${w} ${h}`, 'draw:type': GEOMETRY[kind] ?? 'rectangle', 'draw:enhanced-path': path }
}
const revisionOf = (n: PMNode): Mark | undefined => n.marks.find(m => m.type.name === 'insertion' || m.type.name === 'deletion')
const same = (a: Mark | undefined, b: Mark | undefined): boolean => a === b || !!a && !!b && a.eq(b)
/** A Word date picture ("dddd, MMMM d, yyyy") as ODF date style parts. */
function dateStyle(picture: string): string {
  let out = ''
  for (const m of picture.matchAll(/'([^']*)'|(am\/pm|d{1,4}|M{1,4}|y{1,4}|[hH]{1,2}|m{1,2}|s{1,2})|(.)/gi)) {
    const t = m[2]
    if (!t || t[0] === 'D' || t[0] === 'S') { out += tag('number:text', {}, esc(m[1] ?? m[0])); continue }
    const long = (n: number) => ({ 'number:style': t.length >= n ? 'long' : undefined })
    out += /^am/i.test(t) ? '<number:am-pm/>' : t[0] === 'd' ? t.length > 2 ? tag('number:day-of-week', long(4)) : tag('number:day', long(2)) : t[0] === 'M' ? tag('number:month', { 'number:textual': t.length > 2 ? true : undefined, 'number:style': t.length === 2 || t.length === 4 ? 'long' : undefined }) : t[0] === 'y' ? tag('number:year', long(3)) : t[0] === 'h' || t[0] === 'H' ? tag('number:hours', long(2)) : t[0] === 'm' ? tag('number:minutes', long(2)) : tag('number:seconds', long(2))
  }
  return out
}
export const exportOdt = (doc: PMNode): Promise<Uint8Array> => new OdtWriter(doc).write()
