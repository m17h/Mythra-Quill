/** EPUB 3 export: reflowable chapters split at Heading 1, with navigation, footnotes, MathML and pictures. */
import JSZip from 'jszip'
import katex from 'katex'
import type { Node as PMNode } from 'prosemirror-model'
import { blocksFromJSON, docAttrs, type DocAttrs } from '../model/document'
import { formatNumber, type LevelDef } from '../model/numbering'
import { resolveParagraphStyle, type BorderEdge, type Borders, type RunProps } from '../model/styles'
import { esc } from './docx/xml'
import { readDataUrl } from './binary'
import { cellFormat, effectivePara, effectiveRun, tableGrid, type CellFormat, type Props } from './formatting'
import { controlText, tocLine } from './generated'

export interface EpubOptions { title?: string; author?: string; language?: string; cover?: boolean }
/** Picture types every EPUB reader must show. */
const IMAGES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/svg+xml': 'svg', 'image/webp': 'webp' }
const LIST_TYPE: Record<string, string> = { decimal: '1', decimalZero: '1', lowerLetter: 'a', upperLetter: 'A', lowerRoman: 'i', upperRoman: 'I' }
const NARROW = /courier|consol|mono|menlo/i
const num = (v: number): string => String(Math.round(v * 1000) / 1000)
const css = (props: Record<string, string | false | null | undefined>): string => Object.entries(props).filter(([, v]) => v).map(([k, v]) => `${k}:${v}`).join(';')
const tag = (name: string, attrs: Record<string, string | number | false | null | undefined>, body: string | null): string => `<${name}${Object.entries(attrs).filter(([, v]) => v !== undefined && v !== null && v !== false && v !== '').map(([k, v]) => ` ${k}="${esc(v)}"`).join('')}${body === null ? '/>' : `>${body}</${name}>`}`
const page = (title: string, lang: string, body: string, extra = ''): string => `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${esc(lang)}" xml:lang="${esc(lang)}">\n<head>\n<meta charset="utf-8"/>\n<title>${esc(title)}</title>\n<link rel="stylesheet" type="text/css" href="style.css"/>${extra}\n</head>\n${body}\n</html>\n`
const uuid = (): string => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => (c === 'x' ? Math.random() * 16 | 0 : Math.random() * 4 | 8).toString(16))

interface Chapter { file: string; title: string; blocks: PMNode[]; body: string; notes: string[]; math: boolean; headings: { level: number; text: string; href: string }[] }

export async function exportEpub(doc: PMNode, options: EpubOptions = {}): Promise<Uint8Array> { return new EpubWriter(doc, options).write() }

class EpubWriter {
  private readonly zip = new JSZip()
  private readonly attrs: DocAttrs
  private readonly images = new Map<string, { file: string; mime: string }>()
  private readonly chapters: Chapter[] = []
  private chapter!: Chapter
  private readonly targets = new Map<string, string>()
  private readonly linked = new Set<string>()
  private readonly classes = new Map<string, string>()
  private readonly counters = new Map<string, number[]>()
  private readonly baseSize: number
  private readonly baseFont: string
  private readonly lang: string
  private readonly title: string
  private noteNo = 0
  private bodyWidth = 468

  constructor(private readonly doc: PMNode, private readonly options: EpubOptions) {
    this.attrs = docAttrs(doc)
    const normal = resolveParagraphStyle(this.attrs.styles, 'Normal').run
    this.baseSize = normal.fontSize ?? 12; this.baseFont = normal.fontFamily ?? ''
    this.lang = options.language || this.attrs.settings.language || 'en-US'
    this.title = (options.title || this.attrs.metadata.title || 'Untitled').trim()
  }

  async write(): Promise<Uint8Array> {
    // Must be the first entry, uncompressed; pictures are added while the chapters are written.
    this.zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
    this.split()
    const cover = this.options.cover ? this.takeCover() : null
    this.chapters.forEach(c => c.blocks.forEach(b => this.index(b, c)))
    for (const c of this.chapters) {
      this.chapter = c
      const main = this.blocks(c.blocks)
      const notes = c.notes.length ? `\n<section epub:type="footnotes" role="doc-endnotes">\n<hr/>\n${c.notes.join('\n')}\n</section>` : ''
      c.body = page(c.title || this.title, this.lang, `<body>\n<section epub:type="chapter">\n${main || '<p></p>'}\n</section>${notes}\n</body>`)
    }
    const nav = this.navigation(), id = 'urn:uuid:' + uuid(), m = this.attrs.metadata, author = this.options.author ?? m.author, modified = new Date().toISOString().replace(/\.\d+Z$/, 'Z')
    const items = [
      '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>', '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>', '<item id="css" href="style.css" media-type="text/css"/>',
      ...(cover ? ['<item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>'] : []),
      ...this.chapters.map((c, i) => `<item id="c${i + 1}" href="${c.file}" media-type="application/xhtml+xml"${c.math ? ' properties="mathml"' : ''}/>`),
      ...[...this.images.values()].map((image, i) => `<item id="img${i + 1}" href="${image.file}" media-type="${image.mime}"${cover === image.file ? ' properties="cover-image"' : ''}/>`)
    ]
    const has = (type: string) => { let found = false; this.doc.descendants(n => { if (n.type.name === type) found = true; return !found }); return found }
    const meta = [`<dc:identifier id="uid">${id}</dc:identifier>`, `<dc:title>${esc(this.title)}</dc:title>`, `<dc:language>${esc(this.lang)}</dc:language>`, ...(author ? [`<dc:creator id="creator">${esc(author)}</dc:creator>`, '<meta refines="#creator" property="role" scheme="marc:relators">aut</meta>'] : []), ...(m.description ? [`<dc:description>${esc(m.description)}</dc:description>`] : []), ...m.keywords.split(',').map(k => k.trim()).filter(Boolean).map(k => `<dc:subject>${esc(k)}</dc:subject>`), ...(/^\d{4}-\d\d-\d\d/.test(m.created) ? [`<dc:date>${m.created.slice(0, 10)}</dc:date>`] : []), `<meta property="dcterms:modified">${modified}</meta>`, '<meta property="schema:accessMode">textual</meta>', ...(has('image') ? ['<meta property="schema:accessMode">visual</meta>'] : []), '<meta property="schema:accessModeSufficient">textual</meta>', '<meta property="schema:accessibilityFeature">structuralNavigation</meta>', '<meta property="schema:accessibilityFeature">tableOfContents</meta>', '<meta property="schema:accessibilityHazard">none</meta>', ...(cover ? [`<meta name="cover" content="img${[...this.images.values()].findIndex(i => i.file === cover) + 1}"/>`] : [])]
    this.zip.file('META-INF/container.xml', '<?xml version="1.0" encoding="UTF-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="EPUB/package.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
    this.zip.file('EPUB/package.opf', `<?xml version="1.0" encoding="UTF-8"?>\n<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid" xml:lang="${esc(this.lang)}">\n<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">\n${meta.join('\n')}\n</metadata>\n<manifest>\n${items.join('\n')}\n</manifest>\n<spine toc="ncx">\n${cover ? '<itemref idref="cover"/>\n' : ''}${this.chapters.map((_, i) => `<itemref idref="c${i + 1}"/>`).join('\n')}\n</spine>\n</package>\n`)
    this.zip.file('EPUB/nav.xhtml', nav)
    this.zip.file('EPUB/toc.ncx', this.ncx(id))
    if (cover) this.zip.file('EPUB/cover.xhtml', page('Cover', this.lang, `<body epub:type="cover">\n<div class="cover"><img src="${cover}" alt="Cover"/></div>\n</body>`))
    for (const c of this.chapters) this.zip.file('EPUB/' + c.file, c.body)
    this.zip.file('EPUB/style.css', this.stylesheet())
    return this.zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
  }

  // ----- structure -----
  private split(): void {
    const start = (title: string) => { this.chapters.push({ file: `chapter${String(this.chapters.length + 1).padStart(3, '0')}.xhtml`, title, blocks: [], body: '', notes: [], math: false, headings: [] }) }
    this.doc.forEach(section => section.forEach(b => {
      const first = this.level(b) === 1
      if (first || !this.chapters.length) start(first ? visibleText(b).trim() : '')
      if (this.chapters.length === 1 || first || b.type.name !== 'page_break' || this.chapters.at(-1)!.blocks.length) this.chapters.at(-1)!.blocks.push(b)
    }))
    // A chapter always starts a new page; drop blank lines and breaks left over at its end.
    for (const c of this.chapters) while (c.blocks.length > 1 && (c.blocks.at(-1)!.type.name === 'page_break' || c.blocks.at(-1)!.type.name === 'paragraph' && !c.blocks.at(-1)!.childCount)) c.blocks.pop()
    if (this.chapters.length > 1 && !this.chapters[0].title && this.chapters[0].blocks.every(b => b.type.name === 'page_break' || b.isTextblock && !b.childCount)) this.chapters.shift()
    if (!this.chapters.length) start('')
  }
  private level(b: PMNode): number {
    if (b.type.name !== 'paragraph' || !visibleText(b).trim()) return 0
    const outline = b.attrs.outlineLevel ?? resolveParagraphStyle(this.attrs.styles, b.attrs.styleId).para.outlineLevel
    return outline != null && outline < 9 && !/^TOC/.test(b.attrs.styleId) ? outline + 1 : 0
  }
  private takeCover(): string | null {
    let found: PMNode | null = null
    this.doc.descendants(n => { if (!found && n.type.name === 'image' && IMAGES[readDataUrl(n.attrs.src)?.mime ?? '']) found = n; return !found })
    if (!found) return null
    const image = found as PMNode, blocks = this.chapters[0].blocks, only = blocks.findIndex(b => b.childCount > 0)
    // The picture that opens the document would otherwise be shown twice.
    if (only >= 0 && blocks[only].isTextblock && blocks[only].childCount === 1 && blocks[only].firstChild === image) blocks.splice(0, only + 1)
    return this.image(image.attrs.src)
  }
  private anchor(name: string): string { return 'a-' + name.replace(/[^\w.-]/gu, c => c.codePointAt(0)!.toString(16)) }
  private index(b: PMNode, c: Chapter): void {
    const visit = (n: PMNode) => { if (n.type.name === 'paragraph' && n.attrs.id) this.targets.set(n.attrs.id, c.file); if (n.type.name === 'bookmark' && n.attrs.kind !== 'end') this.targets.set(n.attrs.name, c.file); for (const m of n.marks) if (m.type.name === 'link' && String(m.attrs.href).startsWith('#')) this.linked.add(m.attrs.href.slice(1)); if (n.type.name === 'toc') for (const e of n.attrs.entries as Props[]) if (e.target) this.linked.add(e.target) }
    visit(b); b.descendants(visit)
  }
  private navigation(): string {
    const tree = this.outline(), list = (items: Entry[]): string => `<ol>\n${items.map(i => `<li><a href="${esc(i.href)}">${esc(i.text)}</a>${i.children.length ? '\n' + list(i.children) : ''}</li>`).join('\n')}\n</ol>`
    return page('Contents', this.lang, `<body>\n<nav epub:type="toc" role="doc-toc" id="toc">\n<h1>Contents</h1>\n${list(tree)}\n</nav>\n</body>`)
  }
  private outline(): Entry[] {
    const top: Entry[] = []
    for (const c of this.chapters) {
      const own: Entry[] = []
      for (const h of c.headings) { let list = own; for (let depth = 1; depth < h.level && list.length; depth++) list = list.at(-1)!.children; list.push({ text: h.text, href: h.href, children: [] }) }
      if (!c.headings.length) own.push({ text: c.title || this.title, href: c.file, children: [] })
      top.push(...own)
    }
    return top
  }
  private ncx(id: string): string {
    let n = 0, depth = 1
    const points = (items: Entry[], level: number): string => { depth = Math.max(depth, level); return items.map(i => { const at = ++n; return `<navPoint id="n${at}" playOrder="${at}"><navLabel><text>${esc(i.text)}</text></navLabel><content src="${esc(i.href)}"/>${points(i.children, level + 1)}</navPoint>` }).join('\n') }
    const map = points(this.outline(), 1)
    return `<?xml version="1.0" encoding="UTF-8"?>\n<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">\n<head><meta name="dtb:uid" content="${id}"/><meta name="dtb:depth" content="${depth}"/><meta name="dtb:totalPageCount" content="0"/><meta name="dtb:maxPageNumber" content="0"/></head>\n<docTitle><text>${esc(this.title)}</text></docTitle>\n<navMap>\n${map}\n</navMap>\n</ncx>\n`
  }

  // ----- looks -----
  private stylesheet(): string {
    return `body { line-height: 1.4; margin: 0 5%; }\nimg, svg { max-width: 100%; height: auto; }\ntable { border-collapse: collapse; max-width: 100%; margin: 0.8em 0; }\ntd, th { vertical-align: top; text-align: inherit; font-weight: inherit; }\nli > p { margin: 0; }\nol.plain { list-style: none; }\naside { font-size: 0.9em; }\naside p { margin: 0.3em 0; }\n.pagebreak { break-before: page; page-break-before: always; height: 0; }\n.cover { text-align: center; }\n.cover img { max-height: 100vh; }\n.box { display: inline-block; border: 1px solid; padding: 0.3em 0.6em; }\n${[...this.classes].map(([rule, name]) => `.${name} { ${rule.replace(/;/g, '; ')}; }`).join('\n')}\n`
  }
  private style(rule: string, name: string): string { if (!rule) return ''; let c = this.classes.get(rule); if (!c) { c = name + (this.classes.size + 1); this.classes.set(rule, c) } return c }
  private runCss(r: RunProps, base: RunProps): string {
    const changed = (k: keyof RunProps) => r[k] !== undefined && r[k] !== base[k], size = r.fontSize ?? this.baseSize, was = base.fontSize ?? this.baseSize
    const lines = [r.underline && r.underline !== 'none' ? 'underline' : '', r.strike || r.doubleStrike ? 'line-through' : ''].filter(Boolean).join(' ')
    return css({
      'font-family': changed('fontFamily') && r.fontFamily !== this.baseFont && `'${r.fontFamily!.replace(/['"\\;<>]/g, '')}',${NARROW.test(r.fontFamily!) ? 'monospace' : /times|georgia|garamond|cambria|serif|book|palatino/i.test(r.fontFamily!) && !/sans/i.test(r.fontFamily!) ? 'serif' : 'sans-serif'}`,
      'font-size': Math.abs(size - was) > .05 && num(size / was) + 'em', 'font-weight': changed('bold') && (r.bold || base.bold) && (r.bold ? 'bold' : 'normal'), 'font-style': changed('italic') && (r.italic || base.italic) && (r.italic ? 'italic' : 'normal'),
      color: changed('color') && !(isBlack(r.color) && isBlack(base.color)) && r.color, 'background-color': changed('highlight') && r.highlight, 'text-decoration': lines && lines !== [base.underline && base.underline !== 'none' ? 'underline' : '', base.strike ? 'line-through' : ''].filter(Boolean).join(' ') && lines,
      'text-transform': changed('caps') && r.caps && 'uppercase', 'font-variant': changed('smallCaps') && r.smallCaps && 'small-caps', 'letter-spacing': changed('charSpacing') && r.charSpacing ? num(r.charSpacing / size) + 'em' : null
    })
  }
  private edge(e: BorderEdge | undefined): string | null { return e && e.style !== 'none' ? `${num(Math.max(.75, e.width))}pt ${({ double: 'double', dotted: 'dotted', dashed: 'dashed' } as Props)[e.style] ?? 'solid'} ${e.color}` : null }
  private paraCss(p: Props, run: RunProps, listed: boolean): string {
    const size = run.fontSize ?? this.baseSize, em = (v: number | undefined) => v ? num(v / size) + 'em' : '0', b = p.borders as Borders | undefined
    return css({
      margin: listed ? null : `${em(p.spaceBefore)} ${em(p.indentRight)} ${em(p.spaceAfter)} ${em(p.indentLeft)}`, 'text-indent': !listed && p.indentFirstLine ? em(p.indentFirstLine) : null, 'text-align': p.align && p.align !== 'left' ? p.align : null,
      'line-height': p.lineSpacing && (p.lineRule ?? 'auto') === 'auto' && Math.abs(p.lineSpacing - 1.15) > .11 ? num(p.lineSpacing * 1.2) : null, 'background-color': p.shading, 'border-top': this.edge(b?.top), 'border-right': this.edge(b?.right), 'border-bottom': this.edge(b?.bottom), 'border-left': this.edge(b?.left), padding: b ? '0.2em 0.4em' : null, direction: p.direction === 'rtl' ? 'rtl' : null
    })
  }

  // ----- blocks -----
  private blocks(list: PMNode[], cell?: CellFormat): string {
    const out: string[] = []
    for (let i = 0; i < list.length; i++) {
      const b = list[i]
      if (b.type.name === 'paragraph' && this.levelOf(b) && !this.level(b)) { const group = [b]; while (list[i + 1]?.type.name === 'paragraph' && list[i + 1].attrs.numId === b.attrs.numId && !this.level(list[i + 1])) group.push(list[++i]); out.push(this.list(group, cell)) }
      else if (b.type.name === 'paragraph') out.push(this.paragraph(b, cell))
      else if (b.type.name === 'table') out.push(this.table(b))
      else if (b.type.name === 'page_break') out.push('<div class="pagebreak"></div>')
      else if (b.type.name === 'horizontal_rule') out.push('<hr/>')
      else if (b.type.name === 'toc') out.push(this.toc(b))
    }
    return out.join('\n')
  }
  private levelOf(p: PMNode): LevelDef | null { return this.attrs.numbering.find(n => n.id === p.attrs.numId)?.levels[p.attrs.numLevel ?? 0] ?? null }
  private count(p: PMNode): number[] {
    const def = this.attrs.numbering.find(n => n.id === p.attrs.numId)!, level = Math.min(8, p.attrs.numLevel ?? 0)
    let c = this.counters.get(def.id); if (!c) { c = def.levels.map(l => l.start - 1); this.counters.set(def.id, c) }
    c[level]++; for (let i = level + 1; i < c.length; i++) c[i] = (def.levels[i]?.start ?? 1) - 1
    return c
  }
  private label(p: PMNode, count: number[]): string { const def = this.attrs.numbering.find(n => n.id === p.attrs.numId)!, level = p.attrs.numLevel ?? 0, l = def.levels[level]; return l.format === 'bullet' ? l.text : l.format === 'none' ? '' : l.text.replace(/%(\d)/g, (_, d: string) => { const i = Number(d) - 1; return formatNumber(Math.max(count[i] ?? 1, def.levels[i]?.start ?? 1), i === level ? l.format : def.levels[i]?.format ?? 'decimal') }) }
  private list(group: PMNode[], cell?: CellFormat): string {
    let at = 0
    const build = (level: number): string => {
      const items: string[] = []; let open = '', close = ''
      while (at < group.length) {
        const p = group[at], own = Math.min(8, p.attrs.numLevel ?? 0)
        if (own < level) break
        let item = '', value: number | null = null, def: LevelDef | null = null
        if (own === level) {
          def = this.levelOf(p)!; const count = this.count(p), simple = def.format !== 'none' && new RegExp(`^%${level + 1}[.)]?$`).test(def.text); value = count[level]
          if (!open) { const start = value; open = def.format === 'bullet' ? '<ul>' : simple ? `<ol type="${LIST_TYPE[def.format] ?? '1'}"${start !== 1 ? ` start="${start}"` : ''}>` : '<ol class="plain">'; close = def.format === 'bullet' ? '</ul>' : '</ol>' }
          item = this.paragraph(p, cell, true, def.format === 'bullet' || simple ? '' : this.label(p, count) + ' '); at++
        } else if (!open) { open = '<ul class="' + this.style('list-style:none', 'l') + '">'; close = '</ul>' }
        if (at < group.length && Math.min(8, group[at].attrs.numLevel ?? 0) > level) item += '\n' + build(level + 1)
        items.push(`<li>${item}</li>`)
      }
      return `${open}\n${items.join('\n')}\n${close}`
    }
    return build(0)
  }
  private paragraph(p: PMNode, cell?: CellFormat, listed = false, label = ''): string {
    const { para, run } = effectivePara(this.attrs.styles, p.attrs, this.attrs.numbering, cell), level = this.level(p), base: RunProps = { fontSize: this.baseSize, fontFamily: this.baseFont, color: '#000000' }
    let number = label; if (level && this.levelOf(p)) number = this.label(p, this.count(p)) + ' '
    const name = level ? `h${Math.min(6, level)}` : 'p', headings = level ? { fontWeight: run.bold ? null : 'normal' } : null
    const rule = [this.paraCss(para, run, listed), this.runCss(run, base), headings?.fontWeight ? 'font-weight:normal' : ''].filter(Boolean).join(';')
    let id = p.attrs.id && (this.linked.has(p.attrs.id) || level) ? this.anchor(p.attrs.id) : null
    const text = visibleText(p).replace(/\s+/g, ' ').trim()
    if (level && !cell) { id ??= `h-${this.chapter.headings.length + 1}`; this.chapter.headings.push({ level, text: (number + text).trim(), href: `${this.chapter.file}#${id}` }) }
    const content = (number ? esc(number) : '') + this.inline(p, run)
    return tag(name, { id, class: this.style(rule, 's') || null }, content || '\u00a0')
  }
  private toc(n: PMNode): string {
    const entries = n.attrs.entries as Props[]
    const lines = entries.map(e => { const { text } = tocLine({ ...n.attrs, showPageNumbers: false }, e), file = this.targets.get(e.target); return `<p class="${this.style(`margin:0.2em 0 0.2em ${num(((e.level ?? 1) - 1) * 1.2)}em`, 't')}">${file ? `<a href="${file}#${this.anchor(e.target)}">${esc(text)}</a>` : esc(text)}</p>` })
    return (n.attrs.title ? `<p><strong>${esc(n.attrs.title)}</strong></p>\n` : '') + lines.join('\n')
  }
  private table(t: PMNode): string {
    const grid = tableGrid(t), rows = grid.cells.length, total = grid.widths.reduce((a, b) => a + b, 0) || 1, wide = Math.min(100, total * .75 / this.bodyWidth * 100)
    const lines = grid.cells.map((cells, r) => {
      const header = t.child(r).attrs.header
      return tag('tr', {}, cells.map(c => {
        const f = cellFormat(this.attrs.styles, t, c.node, c.row, c.col, rows, grid.cols), a = c.node.attrs, list: PMNode[] = []; c.node.forEach(b => { list.push(b) })
        const pad = f.padding, rule = css({ 'border-top': this.edge(f.borders.top), 'border-right': this.edge(f.borders.right), 'border-bottom': this.edge(f.borders.bottom), 'border-left': this.edge(f.borders.left), 'background-color': f.fill, 'vertical-align': a.vAlign === 'center' ? 'middle' : a.vAlign === 'bottom' ? 'bottom' : null, padding: `${num(pad.top)}pt ${num(pad.right)}pt ${num(pad.bottom)}pt ${num(pad.left)}pt`, width: r === 0 ? num(grid.widths.slice(c.col, c.col + a.colspan).reduce((x, y) => x + y, 0) / total * 100) + '%' : null })
        return tag(header ? 'th' : 'td', { colspan: a.colspan > 1 && a.colspan, rowspan: a.rowspan > 1 && a.rowspan, class: this.style(rule, 'c') }, this.blocks(list, f))
      }).join(''))
    })
    let heads = 0; while (heads < rows - 1 && t.child(heads).attrs.header) heads++
    // A header cell that spans into the body would break the groups apart.
    if (grid.cells.slice(0, heads).some((row, r) => row.some(c => r + c.node.attrs.rowspan > heads))) heads = 0
    return tag('table', { class: this.style(css({ width: num(wide) + '%', margin: t.attrs.align === 'center' ? '0.8em auto' : t.attrs.align === 'right' ? '0.8em 0 0.8em auto' : null }), 'w') }, (heads ? `<thead>${lines.slice(0, heads).join('\n')}</thead>\n` : '') + `<tbody>${lines.slice(heads).join('\n')}</tbody>`)
  }

  // ----- inline -----
  private image(src: string): string | null {
    const known = this.images.get(src); if (known) return known.file
    const data = readDataUrl(src), ext = data && IMAGES[data.mime]; if (!data || !ext) return null
    const file = `images/image${this.images.size + 1}.${ext}`; this.zip.file('EPUB/' + file, data.bytes); this.images.set(src, { file, mime: data.mime }); return file
  }
  private inline(parent: PMNode, base: RunProps): string {
    let out = '', held = '', href: string | null = null
    const flush = () => { if (held) out += href ? tag('a', { href }, held) : held; held = '' }
    parent.forEach(n => {
      if (n.marks.some(m => m.type.name === 'deletion')) return
      const run = effectiveRun(this.attrs.styles, base, n.marks); if (run.hidden) return
      const link = n.marks.find(m => m.type.name === 'link'), to = link && n.type.name !== 'footnote' ? this.href(String(link.attrs.href)) : null
      if (to !== href) { flush(); href = to }
      let s = this.node(n)
      if (s && !['bookmark', 'image'].includes(n.type.name)) {
        const align = run.vertAlign && run.vertAlign !== 'baseline' && run.vertAlign !== base.vertAlign ? run.vertAlign : null, bold = run.bold && !base.bold, italic = run.italic && !base.italic
        const style = this.style(this.runCss({ ...run, bold: bold ? base.bold : run.bold, italic: italic ? base.italic : run.italic }, base), 'r')
        if (style) s = tag('span', { class: style }, s); if (bold) s = `<strong>${s}</strong>`; if (italic) s = `<em>${s}</em>`; if (align) s = align === 'superscript' ? `<sup>${s}</sup>` : `<sub>${s}</sub>`
      }
      held += s
    })
    flush()
    return out
  }
  private href(href: string): string | null {
    if (href.startsWith('#')) { const name = href.slice(1), file = this.targets.get(name); return file ? `${file}#${this.anchor(name)}` : null }
    return /^(https?|mailto|tel|ftp):/i.test(href) ? encodeURI(decodeSafe(href)).replace(/%25([\da-f]{2})/gi, '%$1') : null
  }
  private node(n: PMNode): string {
    const a = n.attrs
    switch (n.type.name) {
      case 'text': return esc(n.text!).replace(/ {2,}/g, s => '\u00a0'.repeat(s.length - 1) + ' ')
      case 'tab': return '\u2003'
      case 'hard_break': return a.type === 'column' ? '' : '<br/>'
      case 'field': return ['PAGE', 'NUMPAGES', 'SECTIONPAGES', 'XE'].includes(a.fieldType) ? '' : esc(a.result ?? '')
      case 'content_control': return esc(controlText(a))
      case 'bookmark': return a.kind === 'end' || !this.linked.has(a.name) ? '' : `<span id="${this.anchor(a.name)}"></span>`
      case 'footnote': {
        const no = ++this.noteNo, blocks = blocksFromJSON(a.content), chapter = this.chapter
        const back = `<a href="#fnref${no}" role="doc-backlink">${no}</a>. `, body = this.blocks(blocks).replace(/^(<p[^>]*>)/, `$1${back}`)
        chapter.notes.push(`<aside id="fn${no}" epub:type="footnote" role="doc-footnote">${body.startsWith('<p') ? body : `<p>${back}</p>${body}`}</aside>`)
        return `<sup><a id="fnref${no}" href="#fn${no}" epub:type="noteref" role="doc-noteref">${no}</a></sup>`
      }
      case 'equation': try { const math = /<math[\s\S]*<\/math>/.exec(katex.renderToString(a.latex, { output: 'mathml', displayMode: !!a.display, throwOnError: true }))![0].replace(/<annotation[\s\S]*?<\/annotation>/, '').replace(/^<math/, `<math alttext="${esc(a.latex)}"`); this.chapter.math = true; return math } catch { return esc(a.latex) }
      case 'image': {
        const file = this.image(a.src); if (!file) return a.alt ? esc(a.alt) : ''
        const floats = a.wrap && !['inline', 'topBottom', 'topAndBottom', 'behind', 'inFront'].includes(a.wrap), right = a.align === 'right' || (a.position?.h?.align ?? '') === 'right' || (a.position?.h?.offset ?? 0) + (a.width ?? 0) / 2 > this.bodyWidth / 2
        return tag('img', { src: file, alt: a.alt || ' ', class: this.style(css({ width: a.width ? num(Math.min(100, a.width / this.bodyWidth * 100)) + '%' : null, float: floats ? right ? 'right' : 'left' : null, margin: floats ? right ? '0.3em 0 0.3em 1em' : '0.3em 1em 0.3em 0' : null }), 'i') }, null).replace(' alt=" "', ' alt=""')
      }
      case 'shape': return a.text ? `<span class="box ${this.style(css({ 'background-color': a.fill !== 'none' && a.kind !== 'line' && a.kind !== 'arrow' && a.fill, 'border-color': a.stroke !== 'none' && a.stroke, color: a.textStyle?.color }), 'b')}">${String(a.text).split('\n').map(esc).join('<br/>')}</span>` : ''
      case 'chart': return esc(a.title || '')
    }
    return esc(n.textContent)
  }
}
interface Entry { text: string; href: string; children: Entry[] }
const isBlack = (c: string | undefined): boolean => !c || c.toLowerCase() === '#000000'
const decodeSafe = (s: string): string => { try { return decodeURI(s) } catch { return s } }
/** Text as a reader sees it: no deleted text, no field codes. */
function visibleText(p: PMNode): string {
  let s = ''
  p.descendants(n => { if (n.marks.some(m => m.type.name === 'deletion' || m.type.name === 'hidden')) return false; s += n.text ?? (n.type.name === 'tab' || n.type.name === 'hard_break' ? ' ' : n.type.name === 'field' ? n.attrs.result ?? '' : n.type.name === 'content_control' ? controlText(n.attrs) : n.type.name === 'equation' ? n.attrs.latex : ''); return true })
  return s
}
