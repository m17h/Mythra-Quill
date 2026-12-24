/**
 * Rich Text Format export. RTF has no inheritance: every paragraph and run spells out its effective formatting and
 * names its style, the way Word writes it. Pictures must be PNG or JPEG (the renderer converts others beforehand).
 */
import type { Mark, Node as PMNode } from 'prosemirror-model'
import { blocksFromJSON, docAttrs, type DocAttrs } from '../../model/document'
import type { BlockRevision, SectionAttrs } from '../../model/schema'
import { computeListLabels, type LevelDef, type NumberingDef } from '../../model/numbering'
import { resolveCharacterStyle, resolveParagraphStyle, type BorderEdge, type Borders, type ParaProps, type RunProps } from '../../model/styles'
import { latexToOmml } from '../docx/math'
import { NS, parse, type X } from '../docx/xml'
import { readDataUrl } from '../binary'
import { cellFormat, effectivePara, effectiveRun, tableGrid, type CellFormat, type Props } from '../formatting'
import { controlText, tocInstruction, tocLine } from '../generated'

const tw = (points: number | null | undefined): number => Math.round((points ?? 0) * 20)
const ALIGN: Record<string, string> = { left: '\\ql', right: '\\qr', center: '\\qc', justify: '\\qj' }
const LINES: Record<string, string> = { single: 'brdrs', double: 'brdrdb', dotted: 'brdrdot', dashed: 'brdrdash', thick: 'brdrth' }
const UNDERLINES: Record<string, string> = { single: 'ul', double: 'uldb', thick: 'ulth', dotted: 'uld', dashed: 'uldash', dotDash: 'uldashd', wave: 'ulwave', words: 'ulw' }
const NFC: Record<string, number> = { decimal: 0, upperRoman: 1, lowerRoman: 2, upperLetter: 3, lowerLetter: 4, decimalZero: 22, bullet: 23, none: 255 }
const SHAPES: Record<string, number> = { rect: 1, roundRect: 2, ellipse: 3, triangle: 5, line: 20, arrow: 20, textBox: 202 }
/** Word knows its built-in styles by these names. */
const STYLE_NAMES: Record<string, string> = { Header: 'header', Footer: 'footer', Caption: 'caption', FootnoteText: 'footnote text', EndnoteText: 'endnote text', FootnoteReference: 'footnote reference', EndnoteReference: 'endnote reference' }

export function rtfText(text: string): string {
  let out = ''
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i), ch = text[i]
    if (ch === '\\' || ch === '{' || ch === '}') out += '\\' + ch
    else if (c === 9) out += '\\tab '
    else if (c === 10) out += '\\line '
    else if (c < 32) continue
    else if (c < 127) out += ch
    else if (c === 0xa0) out += '\\~'
    else if (c === 0xad) out += '\\-'
    else if (c === 0x2011) out += '\\_'
    else out += `\\u${c > 32767 ? c - 65536 : c}?`
  }
  return out
}
function dttm(date: string): number {
  const d = new Date(date); if (Number.isNaN(d.getTime())) return 0
  return (d.getUTCMinutes() | d.getUTCHours() << 6 | d.getUTCDate() << 11 | (d.getUTCMonth() + 1) << 16 | (d.getUTCFullYear() - 1900) << 20 | d.getUTCDay() << 29) | 0
}
const hexBytes = (bytes: Uint8Array): string => {
  const parts: string[] = []
  for (let i = 0; i < bytes.length; i += 64) { let line = ''; for (let j = i; j < Math.min(bytes.length, i + 64); j++) line += HEX[bytes[j]]; parts.push(line) }
  return parts.join('\n')
}
const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'))

class RtfWriter {
  private readonly attrs: DocAttrs
  private readonly fonts = new Map<string, number>()
  private readonly colors = new Map<string, number>()
  private readonly authors = new Map<string, number>([['Unknown', 0]])
  private readonly styleNo = new Map<string, number>()
  private readonly lists = new Map<string, number>()
  private labels = new Map<PMNode, string>()
  private readonly anchors = new Set<string>()
  private readonly commentLeft = new Map<string, number>()
  private readonly commentOpen = new Set<string>()
  private shapeId = 1025
  private defaultFont: string
  private textWidth = 468

  constructor(private readonly doc: PMNode) {
    this.attrs = docAttrs(doc)
    this.defaultFont = resolveParagraphStyle(this.attrs.styles, 'Normal').run.fontFamily ?? 'Times New Roman'
    this.font(this.defaultFont)
    let next = 1
    for (const s of this.attrs.styles.styles) if (s.type !== 'table') this.styleNo.set(s.id, s.id === 'Normal' ? 0 : next++)
    this.attrs.numbering.forEach((n, i) => this.lists.set(n.id, i + 1))
  }

  write(): Uint8Array {
    const positions = computeListLabels(this.doc)
    this.doc.descendants((n, pos) => {
      if (n.type.name === 'paragraph' && positions.has(pos)) this.labels.set(n, positions.get(pos)!.label)
      if (n.type.name === 'toc') for (const e of n.attrs.entries as Props[]) if (e.target) this.anchors.add(e.target)
      for (const m of n.marks) if (m.type.name === 'comment') this.commentLeft.set(m.attrs.id, (this.commentLeft.get(m.attrs.id) ?? 0) + 1)
    })
    const body: string[] = []
    this.doc.forEach((section, _pos, i) => { body.push(this.section(section, i, i === this.doc.childCount - 1)) })
    const s = this.attrs.settings, first = this.doc.firstChild!.attrs as SectionAttrs, styles = this.styleTable(), lists = this.listTables()
    const page = s.pageColor ? `\\viewbksp1{\\*\\background{\\shp{\\*\\shpinst\\shpleft0\\shptop0\\shpright0\\shpbottom0{\\sp{\\sn shapeType}{\\sv 1}}{\\sp{\\sn fillColor}{\\sv ${bgr(s.pageColor)}}}{\\sp{\\sn fFilled}{\\sv 1}}{\\sp{\\sn fBackground}{\\sv 1}}}}}` : ''
    const setup = `\\paperw${tw(first.pageWidth)}\\paperh${tw(first.pageHeight)}\\margl${tw(first.margins.left)}\\margr${tw(first.margins.right)}\\margt${tw(first.margins.top)}\\margb${tw(first.margins.bottom)}\\deftab${tw(s.defaultTabStop)}\\widowctrl\\aftnnrlc\\fet2${s.evenAndOddHeaders ? '\\facingp' : ''}${s.trackChanges ? '\\revisions' : ''}\\viewkind1${page}`
    const out = `{\\rtf1\\ansi\\ansicpg1252\\uc1\\deff0\\deflang1033\n${this.fontTable()}\n${this.colorTable()}\n${styles}\n${lists}${this.authors.size > 1 ? `{\\*\\revtbl ${[...this.authors.keys()].map(a => `{${rtfText(a)};}`).join('')}}\n` : ''}${this.info()}\n${setup}\n${body.join('\n')}}`
    const bytes = new Uint8Array(out.length)
    for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i)
    return bytes
  }

  // ----- tables of definitions -----
  private font(name: string): number { let n = this.fonts.get(name); if (n === undefined) { n = this.fonts.size; this.fonts.set(name, n) } return n }
  private color(hex: string | null | undefined): number {
    const key = (hex ?? '#000000').toLowerCase()
    if (!/^#[\da-f]{6}$/.test(key)) return 0
    let n = this.colors.get(key); if (n === undefined) { n = this.colors.size + 1; this.colors.set(key, n) } return n
  }
  private author(name: string): number { const key = name || 'Unknown'; let n = this.authors.get(key); if (n === undefined) { n = this.authors.size; this.authors.set(key, n) } return n }
  private fontTable(): string { return '{\\fonttbl' + [...this.fonts].map(([name, i]) => `{\\f${i}\\fnil\\fcharset${/^(Symbol|Wingdings|Webdings)/.test(name) ? 2 : 0} ${rtfText(name)};}`).join('') + '}' }
  private colorTable(): string { return '{\\colortbl;' + [...this.colors.keys()].map(c => `\\red${parseInt(c.slice(1, 3), 16)}\\green${parseInt(c.slice(3, 5), 16)}\\blue${parseInt(c.slice(5, 7), 16)};`).join('') + '}' }
  private styleTable(): string {
    const { styles } = this.attrs
    return '{\\stylesheet' + styles.styles.filter(s => s.type !== 'table').map(s => {
      const n = this.styleNo.get(s.id)!, based = s.basedOn ? this.styleNo.get(s.basedOn) : undefined, name = STYLE_NAMES[s.id] ?? s.name.replace(/^(Heading|TOC) (\d)$/, (m) => m.toLowerCase())
      if (s.type === 'character') return `{\\*\\cs${n} \\additive ${this.runCodes(resolveCharacterStyle(styles, s.id), false)}${based !== undefined ? `\\sbasedon${based}` : ''}${s.quick ? '\\sqformat' : ''} ${rtfText(name)};}`
      const { para, run } = effectivePara(styles, { styleId: s.id }, this.attrs.numbering), next = s.next ? this.styleNo.get(s.next) : undefined
      return `{${n ? `\\s${n}` : ''}${this.paraCodes(para)}\\plain${this.runCodes(run)}${based !== undefined ? `\\sbasedon${based}` : ''}${next !== undefined ? `\\snext${next}` : ''}${s.quick ? '\\sqformat' : ''} ${rtfText(name)};}`
    }).join('\n') + '}'
  }
  private listTables(): string {
    if (!this.attrs.numbering.length) return ''
    const level = (l: LevelDef): string => {
      let text = '', numbers = '', length = 0
      for (const part of l.format === 'bullet' ? [l.text] : l.format === 'none' ? [] : l.text.split(/(%[1-9])/)) {
        if (/^%[1-9]$/.test(part)) { length++; text += `\\'0${Number(part[1]) - 1}`; numbers += `\\'${HEX[length]}` } else { length += part.length; text += rtfText(part) }
      }
      const follow = l.suffix === 'space' ? 1 : l.suffix === 'nothing' ? 2 : 0, align = l.align === 'center' ? 1 : l.align === 'right' ? 2 : 0
      return `{\\listlevel\\levelnfc${NFC[l.format] ?? 0}\\levelnfcn${NFC[l.format] ?? 0}\\leveljc${align}\\leveljcn${align}\\levelfollow${follow}\\levelstartat${l.start}\\levelspace0\\levelindent0{\\leveltext\\'${HEX[Math.min(255, length)]}${text};}{\\levelnumbers${numbers};}${l.font ? `\\f${this.font(l.font)}` : ''}\\fi${tw(-l.hanging)}\\li${tw(l.indent)}\\lin${tw(l.indent)}}`
    }
    const id = (n: number) => 1000 + n, defs = this.attrs.numbering
    const table = '{\\*\\listtable' + defs.map((n: NumberingDef, i) => `{\\list\\listtemplateid${id(i + 1)}${n.kind === 'multilevel' ? '' : '\\listhybrid'}${n.levels.slice(0, 9).map(level).join('')}{\\listname ;}\\listid${id(i + 1)}}`).join('\n') + '}'
    return table + '\n{\\*\\listoverridetable' + defs.map((_, i) => `{\\listoverride\\listid${id(i + 1)}\\listoverridecount0\\ls${i + 1}}`).join('') + '}\n'
  }
  private info(): string {
    const m = this.attrs.metadata, time = (name: string, v: string) => { const d = new Date(v); return Number.isNaN(d.getTime()) ? '' : `{\\${name}\\yr${d.getUTCFullYear()}\\mo${d.getUTCMonth() + 1}\\dy${d.getUTCDate()}\\hr${d.getUTCHours()}\\min${d.getUTCMinutes()}}` }
    return '{\\info' + Object.entries({ title: m.title, subject: m.subject, author: m.author, keywords: m.keywords, doccomm: m.description }).filter(([, v]) => v).map(([k, v]) => `{\\${k} ${rtfText(v)}}`).join('') + time('creatim', m.created) + time('revtim', m.modified) + '}'
  }

  // ----- formatting -----
  private runCodes(r: RunProps, full = true, underlineColor?: string | null): string {
    let s = ''
    if (r.fontFamily) s += `\\f${this.font(r.fontFamily)}`
    if (full || r.fontSize) s += `\\fs${Math.round((r.fontSize ?? 12) * 2)}`
    if (r.bold) s += '\\b'; if (r.italic) s += '\\i'; if (r.caps) s += '\\caps'; if (r.smallCaps) s += '\\scaps'; if (r.hidden) s += '\\v'
    if (r.strike) s += '\\strike'; if (r.doubleStrike) s += '\\striked1'
    if (r.underline && r.underline !== 'none') s += `\\${UNDERLINES[r.underline] ?? 'ul'}${underlineColor ? `\\ulc${this.color(underlineColor)}` : ''}`
    if (r.vertAlign === 'superscript') s += '\\super'; else if (r.vertAlign === 'subscript') s += '\\sub'
    if (r.color) s += `\\cf${this.color(r.color)}`
    if (r.highlight) s += `\\chcbpat${this.color(r.highlight)}\\cb${this.color(r.highlight)}`
    if (r.charSpacing) s += `\\expnd${Math.round(r.charSpacing * 4)}\\expndtw${tw(r.charSpacing)}`
    return s
  }
  private edge(e: BorderEdge | undefined): string { return !e || e.style === 'none' ? '\\brdrnone' : `\\${LINES[e.style] ?? 'brdrs'}\\brdrw${Math.max(1, Math.min(75, tw(e.width)))}\\brdrcf${this.color(e.color)}${e.space ? `\\brsp${tw(e.space)}` : ''}` }
  private paraCodes(p: Props): string {
    const rule = p.lineRule ?? 'auto', line = p.lineSpacing ?? 1
    let s = `${ALIGN[p.align] ?? '\\ql'}\\li${tw(p.indentLeft)}\\ri${tw(p.indentRight)}\\fi${tw(p.indentFirstLine)}\\sb${tw(p.spaceBefore)}\\sa${tw(p.spaceAfter)}`
    s += rule === 'auto' ? `\\sl${Math.round(line * 240)}\\slmult1` : `\\sl${(rule === 'exact' ? -1 : 1) * tw(line)}\\slmult0`
    s += p.widowControl === false ? '\\nowidctlpar' : '\\widctlpar'
    if (p.keepNext) s += '\\keepn'; if (p.keepLines) s += '\\keep'; if (p.pageBreakBefore) s += '\\pagebb'; if (p.contextualSpacing) s += '\\contextualspace'; if (p.suppressLineNumbers) s += '\\noline'
    if (p.outlineLevel != null && p.outlineLevel < 9) s += `\\outlinelevel${p.outlineLevel}`
    if (p.shading) s += `\\cbpat${this.color(p.shading)}`
    if (p.direction === 'rtl') s += '\\rtlpar'
    if (p.borders) for (const [side, word] of [['top', 'brdrt'], ['bottom', 'brdrb'], ['left', 'brdrl'], ['right', 'brdrr'], ['between', 'brdrbtw']] as const) if ((p.borders as Borders)[side]) s += `\\${word}${this.edge((p.borders as Borders)[side])}`
    for (const t of p.tabs ?? []) { if (t.align === 'clear') continue; s += ({ right: '\\tqr', center: '\\tqc', decimal: '\\tqdec' } as Props)[t.align] ?? ''; s += ({ dot: '\\tldot', hyphen: '\\tlhyph', underscore: '\\tlul', middleDot: '\\tlmdot' } as Props)[t.leader] ?? ''; s += `\\${t.align === 'bar' ? 'tb' : 'tx'}${tw(t.pos)}` }
    if (p.dropCap) s += `\\dropcapli${p.dropCap.lines}\\dropcapt${p.dropCap.type === 'margin' ? 2 : 1}`
    if (p.numId && this.lists.has(p.numId)) s += `\\ls${this.lists.get(p.numId)}\\ilvl${p.numLevel ?? 0}`
    return s
  }
  private revision(marks: readonly Mark[]): string { let s = ''; for (const m of marks) if (m.type.name === 'insertion') s += `\\revised\\revauth${this.author(m.attrs.author)}\\revdttm${dttm(m.attrs.date)} `; else if (m.type.name === 'deletion') s += `\\deleted\\revauthdel${this.author(m.attrs.author)}\\revdttmdel${dttm(m.attrs.date)} `; return s.trimEnd() }

  // ----- blocks -----
  private section(node: PMNode, index: number, last: boolean): string {
    const a = node.attrs as SectionAttrs, m = a.margins, c = a.columns
    this.textWidth = Math.max(72, a.pageWidth - m.left - m.right)
    let s = `\\sectd${index ? ({ continuous: '\\sbknone', evenPage: '\\sbkeven', oddPage: '\\sbkodd' } as Props)[a.breakType] ?? '\\sbkpage' : ''}\\pgwsxn${tw(a.pageWidth)}\\pghsxn${tw(a.pageHeight)}${a.orientation === 'landscape' ? '\\lndscpsxn' : ''}\\marglsxn${tw(m.left)}\\margrsxn${tw(m.right)}\\margtsxn${tw(m.top)}\\margbsxn${tw(m.bottom)}\\guttersxn${tw(m.gutter)}\\headery${tw(m.header)}\\footery${tw(m.footer)}`
    s += `\\cols${c.count}\\colsx${tw(c.space)}${c.separator ? '\\linebetcol' : ''}`
    if (c.equalWidth === false && c.cols) c.cols.forEach((col, i) => { s += `\\colno${i + 1}\\colw${tw(col.width)}${i < c.cols!.length - 1 ? `\\colsr${tw(col.space)}` : ''}` })
    if (a.titlePage) s += '\\titlepg'
    s += a.pageNumberStart != null ? `\\pgnstarts${a.pageNumberStart}\\pgnrestart` : '\\pgncont'
    s += ({ lowerRoman: '\\pgnlcrm', upperRoman: '\\pgnucrm', lowerLetter: '\\pgnlcltr', upperLetter: '\\pgnucltr' } as Props)[a.pageNumberFormat] ?? '\\pgndec'
    s += ({ center: '\\vertalc', bottom: '\\vertalb', both: '\\vertalj' } as Props)[a.vAlign] ?? '\\vertalt'
    if (a.lineNumbers) s += `\\linemod${a.lineNumbers.countBy}\\linex${tw(a.lineNumbers.distance)}\\linestarts${a.lineNumbers.start}${({ continuous: '\\linecont', newSection: '\\linerestart' } as Props)[a.lineNumbers.restart] ?? '\\lineppage'}`
    for (const [set, word] of [[a.headers, 'header'], [a.footers, 'footer']] as const) for (const [variant, json] of Object.entries(set ?? {})) if (json) s += `\n{\\${word}${variant === 'first' ? 'f' : variant === 'even' ? 'l' : this.attrs.settings.evenAndOddHeaders ? 'r' : ''} ${this.blocks(blocksFromJSON(json), 0)}}`
    const list: PMNode[] = []; node.forEach(b => { list.push(b) })
    return s + '\n' + this.blocks(list, 0, last ? '\\par' : '\\sect')
  }
  /** `end` closes the last paragraph (\par, \cell, \sect); one is added when the last block is not a paragraph. */
  private blocks(list: PMNode[], depth: number, end = '\\par', cell?: CellFormat): string {
    const out: string[] = []
    list.forEach((b, i) => {
      // Two tables in a row would become one.
      if (b.type.name === 'table' && list[i - 1]?.type.name === 'table') out.push(`\\pard\\plain${this.nest(depth)}\\fs2\\sl20\\slmult0\\par `)
      const last = i === list.length - 1
      if (b.type.name === 'paragraph') out.push(this.paragraph(b, depth, last ? end : '\\par', cell))
      else {
        if (b.type.name === 'table') out.push(this.table(b, depth + 1))
        else if (b.type.name === 'page_break') out.push('\\pard\\plain{\\page}')
        else if (b.type.name === 'horizontal_rule') out.push(`\\pard\\plain${this.nest(depth)}${this.paraCodes(effectivePara(this.attrs.styles, { styleId: 'Normal' }, []).para)}\\brdrb${this.edge({ style: 'single', width: .5, color: '#000000' })} \\par`)
        else if (b.type.name === 'toc') out.push(this.toc(b, depth))
        // Word needs a paragraph to hold the mark after a table; for the end of the document that is a blank line.
        if (last) out.push(`\\pard\\plain${this.nest(depth)}${b.type.name === 'table' && end === '\\par' ? '\\fs2\\sl20\\slmult0' : ''}${end} `)
      }
    })
    if (!list.length) out.push(`\\pard\\plain${this.nest(depth)}${end} `)
    return out.join('\n')
  }
  private nest(depth: number): string { return depth ? `\\intbl${depth > 1 ? `\\itap${depth}` : ''}` : '' }
  private paragraph(p: PMNode, depth: number, end: string, cell?: CellFormat): string {
    const { para, run } = effectivePara(this.attrs.styles, p.attrs, this.attrs.numbering, cell), label = this.labels.get(p), level = this.attrs.numbering.find(n => n.id === para.numId)?.levels[para.numLevel ?? 0]
    if (!p.attrs.numId) para.numId = null
    let s = `\\pard\\plain${this.nest(depth)}\\s${this.styleNo.get(p.attrs.styleId) ?? 0}${this.paraCodes(para)}${this.runCodes(run)}`
    if (label !== undefined && para.numId) s += `{\\listtext\\pard\\plain${level?.font ? `\\f${this.font(level.font)}` : this.runCodes({ fontFamily: run.fontFamily, fontSize: run.fontSize })} ${rtfText(label)}\\tab}`
    else s += ' '
    const id = p.attrs.id as string | null
    if (id && this.anchors.has(id)) s += this.bookmark(id, 'start') + this.bookmark(id, 'end')
    s += this.inline(p, run)
    const r = p.attrs.markRevision as BlockRevision | null
    if (!r) return end ? s + end + ' ' : s
    const author = this.author(r.author), date = dttm(r.date)
    return `${s}{${r.type === 'delete' ? `\\deleted\\revauthdel${author}\\revdttmdel${date}` : `\\revised\\revauth${author}\\revdttm${date}`}${end ? end + ' ' : ''}}`
  }
  private bookmark(name: string, kind: 'start' | 'end'): string { return `{\\*\\bkmk${kind} ${rtfText(anchorName(name))}}` }
  private toc(n: PMNode, depth: number): string {
    const entries = n.attrs.entries as Props[], instruction = tocInstruction(n.attrs), out: string[] = []
    const tabs = [{ pos: this.textWidth, align: 'right', leader: n.attrs.leader ?? 'dot' }]
    const para = (style: string, content: string) => { const { para, run } = effectivePara(this.attrs.styles, { styleId: style, ...(style !== 'TOCHeading' && n.attrs.showPageNumbers ? { tabs } : {}) }, this.attrs.numbering); return `\\pard\\plain${this.nest(depth)}\\s${this.styleNo.get(style) ?? 0}${this.paraCodes(para)}${this.runCodes(run)} ${content}` }
    if (n.attrs.title) out.push(para('TOCHeading', rtfText(n.attrs.title) + '\\par '))
    const lines = entries.length ? entries : [{ text: '', level: 1 }]
    lines.forEach((e, i) => {
      const { text, page } = tocLine(n.attrs, e), body = rtfText(text) + (page ? `\\tab ${rtfText(page)}` : '')
      const linked = e.target && n.attrs.hyperlinks ? `{\\field{\\*\\fldinst{HYPERLINK \\\\l "${rtfText(anchorName(e.target))}"}}{\\fldrslt{${body}}}}` : body
      const style = n.attrs.kind === 'figures' ? 'TableofFigures' : n.attrs.kind === 'index' ? 'Index' + e.level : n.attrs.kind === 'bibliography' ? 'Bibliography' : 'TOC' + e.level
      const paraStyle = this.styleNo.has(style) ? style : 'Normal'
      // Closing the field group restores the first line's paragraph formatting, so state the last line's again.
      out.push(para(paraStyle, (instruction && i === 0 ? `{\\field{\\*\\fldinst{${rtfText(instruction)}}}{\\fldrslt ` : '') + linked + (instruction && i === lines.length - 1 ? `}}${i ? para(paraStyle, '') : ''}` : '') + '\\par '))
    })
    return out.join('\n')
  }
  private table(t: PMNode, depth: number): string {
    const grid = tableGrid(t), rows = grid.cells.length, widths = grid.widths.map(w => Math.round(w * 15)), a = t.attrs, styles = this.attrs.styles
    const formats = new Map<PMNode, CellFormat>()
    for (const row of grid.cells) for (const c of row) formats.set(c.node, cellFormat(styles, t, c.node, c.row, c.col, rows, grid.cols))
    const pad = { left: 5.4, right: 5.4, ...(a.cellMargins ?? {}) }, left = a.align === 'left' ? tw(a.indent) : 0
    const edgeAt = (col: number) => left + widths.slice(0, col).reduce((x, y) => x + y, 0)
    const open = new Map<number, { node: PMNode; col: number; until: number }>()
    return grid.cells.map((cells, r) => {
      const row = t.child(r).attrs, slots: { node: PMNode; col: number; first: boolean }[] = cells.map(c => ({ node: c.node, col: c.col, first: true }))
      for (const [col, o] of open) if (o.until > r) slots.push({ node: o.node, col, first: false }); else open.delete(col)
      for (const c of cells) if (c.node.attrs.rowspan > 1) open.set(c.col, { node: c.node, col: c.col, until: r + c.node.attrs.rowspan })
      slots.sort((x, y) => x.col - y.col)
      let def = `\\trowd\\irow${r}\\irowband${r}${r === rows - 1 ? '\\lastrow' : ''}\\trgaph${tw(pad.left)}\\trleft${left}${({ center: '\\trqc', right: '\\trqr' } as Props)[a.align] ?? ''}`
      if (row.height) def += `\\trrh${(row.heightRule === 'exact' ? -1 : 1) * tw(row.height)}`
      if (row.header) def += '\\trhdr'; if (row.cantSplit) def += '\\trkeep'
      def += `\\trautofit${a.layout === 'fixed' ? 0 : 1}${a.widthType === 'pct' && a.width ? `\\trftsWidth2\\trwWidth${Math.round(a.width * 50)}` : a.widthType === 'dxa' && a.width ? `\\trftsWidth3\\trwWidth${tw(a.width)}` : '\\trftsWidth1'}`
      for (const [side, word] of [['left', 'l'], ['right', 'r'], ['top', 't'], ['bottom', 'b']] as const) if ((pad as Props)[side] != null) def += `\\trpadd${word}${tw((pad as Props)[side])}\\trpaddf${word}3`
      if (row.revision) def += row.revision.type === 'delete' ? `\\trauthdel${this.author(row.revision.author)}\\trdatedel${dttm(row.revision.date)}` : `\\trauth${this.author(row.revision.author)}\\trdate${dttm(row.revision.date)}`
      for (const { node, col, first } of slots) {
        const f = formats.get(node)!, ca = node.attrs, end = edgeAt(col + ca.colspan)
        if (ca.rowspan > 1) def += first ? '\\clvmgf' : '\\clvmrg'
        def += ({ center: '\\clvertalc', bottom: '\\clvertalb' } as Props)[ca.vAlign] ?? '\\clvertalt'
        for (const [side, word] of [['top', 't'], ['left', 'l'], ['bottom', 'b'], ['right', 'r']] as const) if (f.borders[side]) def += `\\clbrdr${word}${this.edge(f.borders[side])}`
        if (f.fill) def += `\\clcbpat${this.color(f.fill)}`
        if (ca.textDirection) def += ca.textDirection === 'btLr' ? '\\cltxbtlr' : '\\cltxtbrl'
        if (ca.padding) for (const [side, word] of [['left', 't'], ['top', 'l'], ['bottom', 'b'], ['right', 'r']] as const) if (ca.padding[side] != null) def += `\\clpad${word}${tw(ca.padding[side])}\\clpadf${word}3`
        def += `\\clftsWidth3\\clwWidth${end - edgeAt(col)}\\cellx${end}`
      }
      const mark = depth === 1 ? '\\cell' : '\\nestcell'
      const content = slots.map(({ node, first }) => { if (!first) return `\\pard\\plain${this.nest(depth)}${mark} `; const list: PMNode[] = []; node.forEach(b => { list.push(b) }); return this.blocks(list, depth, mark, formats.get(node)) }).join('\n')
      return depth === 1 ? `${def}\n${content}\n\\pard\\plain\\intbl${def}\\row` : `${content}\n\\pard\\plain${this.nest(depth)}{\\*\\nesttableprops${def}\\nestrow}{\\nonesttables\\par}`
    }).join('\n')
  }

  // ----- inline -----
  private inline(parent: PMNode, base: RunProps): string {
    let out = ''
    parent.forEach(n => {
      const run = effectiveRun(this.attrs.styles, base, n.marks), charStyle = n.marks.find(m => m.type.name === 'char_style')?.attrs.styleId
      const codes = `\\plain${charStyle && this.styleNo.has(charStyle) ? `\\cs${this.styleNo.get(charStyle)}` : ''}${this.runCodes(run, true, n.marks.find(m => m.type.name === 'underline')?.attrs.color)}${this.revision(n.marks)}`
      let s = this.node(n, codes)
      const link = n.marks.find(m => m.type.name === 'link')
      if (link && s) s = `{\\field{\\*\\fldinst{${rtfText(hyperlinkCode(link.attrs.href, link.attrs.title))}}}{\\fldrslt${s}}}`
      for (const m of n.marks) if (m.type.name === 'comment') s = this.comment(m.attrs.id, s)
      out += s
    })
    return out
  }
  private comment(id: string, body: string): string {
    const def = this.attrs.comments.find(c => c.id === id); if (!def) return body
    const left = (this.commentLeft.get(id) ?? 1) - 1; this.commentLeft.set(id, left)
    const ref = this.attrs.comments.indexOf(def) + 1
    let s = body
    if (!this.commentOpen.has(id)) { this.commentOpen.add(id); s = `{\\*\\atrfstart ${ref}}` + s }
    if (left <= 0) s += [def, ...this.attrs.comments.filter(c => c.parentId === id)].map((c, i) => `${i ? '' : `{\\*\\atrfend ${ref}}`}{\\plain{\\*\\atnid ${rtfText(c.initials || (c.author || '?')[0])}}{\\*\\atnauthor ${rtfText(c.author)}}\\chatn{\\*\\annotation${i ? '' : `{\\*\\atnref ${ref}}`}{\\*\\atndate ${dttm(c.date)}}${c.text.split('\n').map(line => `\\pard\\plain\\fs20 ${rtfText(line)}`).join('\\par ')}}}`).join('')
    return s
  }
  private node(n: PMNode, codes: string): string {
    const a = n.attrs
    switch (n.type.name) {
      case 'text': return `{${codes} ${rtfText(n.text!)}}`
      case 'tab': return `{${codes}\\tab }`
      case 'hard_break': return `{${codes}${a.type === 'column' ? '\\column' : '\\line'} }`
      case 'field': return `{\\field{\\*\\fldinst{${codes} ${rtfText(a.instruction || a.fieldType)}}}{\\fldrslt{${codes} ${rtfText(a.result ?? '')}}}}`
      case 'content_control': return `{${codes} ${rtfText(controlText(a))}}`
      case 'bookmark': return a.kind === 'point' ? this.bookmark(a.name, 'start') + this.bookmark(a.name, 'end') : this.bookmark(a.name, a.kind)
      case 'footnote': return `{${codes}\\super\\chftn{\\footnote${a.kind === 'endnote' ? '\\ftnalt' : ''} ${this.blocks(blocksFromJSON(a.content), 0, '').replace(/^(\\pard\\plain(?:\\[a-z]+-?\d*)*) /, `$1 {\\super\\chftn}`)}}}`
      case 'equation': return `{${codes}${this.equation(a.latex, a.display)}}`
      case 'image': return this.image(a, codes)
      case 'shape': return this.shape(a, codes)
      case 'chart': return `{${codes} ${rtfText(a.title || '')}}`
    }
    return n.textContent ? `{${codes} ${rtfText(n.textContent)}}` : ''
  }
  private equation(latex: string, display: boolean): string {
    const font = this.font('Cambria Math')
    const walk = (x: X): string => {
      if (x.name === '#text') return ''
      if (x.name === 'r') {
        const plain = JSON.stringify(x.children.filter(c => c.name === 'rPr')).includes('"nor"') ? '\\mnor' : ''
        return `{\\f${font}${plain ? '' : '\\i'}{\\mr\\mscr0\\msty${plain ? 0 : 2}${plain} ${rtfText(x.children.filter(c => c.name === 't').flatMap(c => c.children).map(c => c.text).join(''))}}}`
      }
      if (['ctrlPr', 'rPr', 'oMathParaPr'].includes(x.name)) return ''
      const word = `\\m${x.name}`
      return `{${x.name === 'oMath' || x.name === 'oMathPara' ? `\\*\\m${x.name}` : word}${x.attrs.val !== undefined ? ' ' + rtfText(x.attrs.val) : ''}${x.children.map(walk).join('')}}`
    }
    try {
      const omml = parse(`<x ${NS}>${latexToOmml(latex, display)}</x>`).children[0].children
      return `{\\mmath${omml.map(walk).join('')}}`
    } catch { return rtfText(latex) }
  }
  private picture(a: Props, props = true): { pict: string; mime: string } | null {
    const data = readDataUrl(a.src ?? ''), blip = data && ({ 'image/png': 'pngblip', 'image/jpeg': 'jpegblip', 'image/emf': 'emfblip', 'image/x-emf': 'emfblip', 'image/wmf': 'wmetafile8', 'image/x-wmf': 'wmetafile8' } as Props)[data.mime]
    if (!data || !blip) return null
    const crop = { left: 0, right: 0, top: 0, bottom: 0, ...(a.crop ?? {}) }, w = tw(a.width ?? 144), h = tw(a.height ?? 108)
    const fullW = Math.round(w / Math.max(.01, 1 - (crop.left + crop.right) / 100)), fullH = Math.round(h / Math.max(.01, 1 - (crop.top + crop.bottom) / 100)), c = (v: number, of: number) => Math.round(v / 100 * of)
    const size = `\\picscalex100\\picscaley100\\piccropl${c(crop.left, fullW)}\\piccropr${c(crop.right, fullW)}\\piccropt${c(crop.top, fullH)}\\piccropb${c(crop.bottom, fullH)}\\picw${Math.round(fullW * 1.764)}\\pich${Math.round(fullH * 1.764)}\\picwgoal${fullW}\\pichgoal${fullH}`
    return { mime: data.mime, pict: `{\\pict${props ? `{\\*\\picprop\\shplid${this.shapeId++}{\\sp{\\sn shapeType}{\\sv 75}}${a.alt ? `{\\sp{\\sn wzDescription}{\\sv ${rtfText(a.alt)}}}` : ''}${a.rotation ? `{\\sp{\\sn rotation}{\\sv ${Math.round(a.rotation * 65536)}}}` : ''}${a.border ? line(a.border.color, a.border.width, a.border.style) : '{\\sp{\\sn fLine}{\\sv 0}}'}}` : ''}${size}\\${blip}\n${hexBytes(data.bytes)}}` }
  }
  private image(a: Props, codes: string): string {
    const floats = a.wrap && a.wrap !== 'inline', pic = this.picture(a, !floats)
    if (!pic) return `{${codes} ${rtfText(a.alt || '[Picture]')}}`
    if (!floats) return `{${codes}{\\*\\shppict${pic.pict}}}`
    return `{${codes}{\\shp{\\*\\shpinst${this.anchor(a, a.width ?? 144, a.height ?? 108)}{\\sp{\\sn shapeType}{\\sv 75}}{\\sp{\\sn pib}{\\sv ${pic.pict}}}${a.alt ? `{\\sp{\\sn wzDescription}{\\sv ${rtfText(a.alt)}}}` : ''}${a.rotation ? `{\\sp{\\sn rotation}{\\sv ${Math.round(a.rotation * 65536)}}}` : ''}{\\sp{\\sn fLine}{\\sv 0}}}}}`
  }
  private anchor(a: Props, width: number, height: number): string {
    const at = a.position, h = at?.h ?? { relative: 'column', offset: 0, align: a.align }, v = at?.v ?? { relative: 'paragraph', offset: 0 }, behind = at?.behindText || a.wrap === 'behind'
    const wrap = ({ topBottom: 1, topAndBottom: 1, square: 2, tight: 4, through: 5 } as Props)[a.wrap] ?? 3
    const relH: Props = { margin: 'margin', page: 'page' }, relV: Props = { margin: 'margin', page: 'page' }, posH: Props = { left: 1, center: 2, right: 3 }, posV: Props = { top: 1, center: 2, bottom: 3 }
    let s = `\\shpleft${tw(h.offset)}\\shptop${tw(v.offset)}\\shpright${tw((h.offset ?? 0) + width)}\\shpbottom${tw((v.offset ?? 0) + height)}\\shpfhdr0\\shpbx${relH[h.relative] ?? 'column'}\\shpbxignore\\shpby${relV[v.relative] ?? 'para'}\\shpbyignore\\shpwr${wrap}\\shpwrk0\\shpfblwtxt${behind ? 1 : 0}\\shpz${this.shapeId}\\shplid${this.shapeId++}`
    s += `{\\sp{\\sn posrelh}{\\sv ${h.relative === 'margin' ? 0 : h.relative === 'page' ? 1 : h.relative === 'character' ? 3 : 2}}}{\\sp{\\sn posrelv}{\\sv ${v.relative === 'margin' ? 0 : v.relative === 'page' ? 1 : v.relative === 'line' ? 3 : 2}}}`
    if (h.align) s += `{\\sp{\\sn posh}{\\sv ${posH[h.align] ?? 1}}}`
    if (v.align) s += `{\\sp{\\sn posv}{\\sv ${posV[v.align] ?? 1}}}`
    return s + `{\\sp{\\sn fBehindDocument}{\\sv ${behind ? 1 : 0}}}`
  }
  private shape(a: Props, codes: string): string {
    const inline = !a.wrap || a.wrap === 'inline', isLine = a.kind === 'line' || a.kind === 'arrow', filled = a.fill && a.fill !== 'none' && !isLine
    let s = this.anchor(inline ? { wrap: 'inFront', position: { h: { relative: 'character', offset: 0 }, v: { relative: 'line', offset: 0 } } } : a, a.width, a.height)
    s += `{\\sp{\\sn shapeType}{\\sv ${SHAPES[a.kind] ?? 1}}}{\\sp{\\sn fFilled}{\\sv ${filled ? 1 : 0}}}${filled ? `{\\sp{\\sn fillColor}{\\sv ${bgr(a.fill)}}}` : ''}${a.stroke && a.stroke !== 'none' ? line(a.stroke, a.strokeWidth) : '{\\sp{\\sn fLine}{\\sv 0}}'}${a.rotation ? `{\\sp{\\sn rotation}{\\sv ${Math.round(a.rotation * 65536)}}}` : ''}${a.kind === 'arrow' ? '{\\sp{\\sn lineEndArrowhead}{\\sv 1}}' : ''}${inline ? '{\\sp{\\sn fPseudoInline}{\\sv 1}}' : ''}`
    const style = a.textStyle ?? {}, text = String(a.text ?? '')
    if (text || a.kind === 'textBox') s += `{\\shptxt ${text.split('\n').map(l => `\\pard\\plain${ALIGN[style.align ?? (a.kind === 'textBox' ? 'left' : 'center')] ?? ''}${this.runCodes({ fontFamily: style.font ?? this.defaultFont, fontSize: style.size ?? 11, color: style.color, bold: style.bold, italic: style.italic })} ${rtfText(l)}\\par `).join('')}}`
    // An in-line shape is a drawing layer object plus an empty picture that holds its place.
    return `{${codes}{\\shp{\\*\\shpinst${s}}}${inline ? `{\\pict\\picw${Math.round(a.width * 35.28)}\\pich${Math.round(a.height * 35.28)}\\picwgoal${tw(a.width)}\\pichgoal${tw(a.height)}\\pngblip\n${BLANK}}` : ''}}`
  }
}
/** 1x1 transparent PNG. */
const BLANK = '89504e470d0a1a0a0000000d4948445200000001000000010804000000b51c0c020000000b4944415478da6364600000000600020081d02f0000000049454e44ae426082'
const bgr = (hex: string): number => { const n = parseInt(hex.replace('#', ''), 16) || 0; return (n & 255) << 16 | n & 0xff00 | n >>> 16 }
const line = (color = '#000000', width = 1, style = 'solid'): string => `{\\sp{\\sn fLine}{\\sv 1}}{\\sp{\\sn lineColor}{\\sv ${bgr(color)}}}{\\sp{\\sn lineWidth}{\\sv ${Math.round(width * 12700)}}}${style === 'dashed' ? '{\\sp{\\sn lineDashing}{\\sv 6}}' : style === 'dotted' ? '{\\sp{\\sn lineDashing}{\\sv 2}}' : ''}`
/** Bookmark names: 40 characters, letters, digits and underscores. */
const anchorName = (id: string): string => id.replace(/[^\p{L}\p{N}_]/gu, '_').replace(/^(?=\d)/, '_').slice(0, 40)
export function hyperlinkCode(href: string, title?: string | null): string {
  const [url, fragment] = href.startsWith('#') ? ['', href.slice(1)] : [href, '']
  return `HYPERLINK${url ? ` "${url.replace(/"/g, '%22')}"` : ''}${fragment ? ` \\l "${anchorName(fragment)}"` : ''}${title ? ` \\o "${title.replace(/"/g, "'")}"` : ''}`
}
export const exportRtf = (doc: PMNode): Uint8Array => new RtfWriter(doc).write()
export type { ParaProps }
