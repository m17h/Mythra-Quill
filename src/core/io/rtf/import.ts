/**
 * Rich Text Format import (RTF 1.9.1 as written by Word, WordPad, LibreOffice, TextEdit and mail clients).
 * One pass over the bytes with a group stack. Unknown groups marked \* are skipped, unknown words are ignored
 * and everything else keeps its text.
 */
import type { Mark, Node as PMNode } from 'prosemirror-model'
import { schema, type ColumnsDef, type CommentDef } from '../../model/schema'
import { defaultDocAttrs, defaultSectionAttrs } from '../../model/document'
import { withBlockIds } from '../../model/state'
import { resolveCharacterStyle, resolveParagraphStyle, type BorderEdge, type Borders, type ParaProps, type RunProps, type StyleDef, type StyleSheet, type UnderlineStyle } from '../../model/styles'
import { orderedLevels, type LevelDef, type NumberingDef, type NumFormat } from '../../model/numbering'
import { styleId } from '../docx/properties'
import { ommlToLatex } from '../docx/math'
import type { X } from '../docx/xml'
import { dataUrl } from '../binary'
import { directPara, linkGenerated, runMarks, type Props } from '../formatting'
import { fieldNode, fieldTypeOf, parseHyperlink } from '../fieldCodes'
import { unicodeBullets, unicodeSymbols } from '../symbols'
import { codePageForCharset, decodeBytes } from './codepages'

type Dest = 'body' | 'skip' | 'capture' | 'fonttbl' | 'colortbl' | 'stylesheet' | 'pict' | 'leveltext' | 'math'
interface Char {
  f: number; size: number; bold?: boolean; italic?: boolean; underline?: UnderlineStyle | 'none'; strike?: boolean; doubleStrike?: boolean; caps?: boolean; smallCaps?: boolean; hidden?: boolean
  vert?: 'superscript' | 'subscript' | 'baseline'; color?: number; highlight?: number; back?: number; spacing?: number; style?: number; lineColor?: number
  ins?: boolean; insAuthor?: number; insDate?: number; del?: boolean; delAuthor?: number; delDate?: number
}
interface Para extends Props { style: number; ls?: number; ilvl?: number; itap: number; pn?: PnList | null }
interface PnList { level: LevelDef; bullet: boolean }
interface State {
  dest: Dest; char: Char; para: Para; uc: number
  /** Set on the group that opened something; run once when that group closes. Never inherited. */
  end?: () => void
  capture?: { text: string; char?: Char }
  field?: Field; math?: X; fresh: boolean; assoc: boolean; upr?: Dest; drawing?: boolean
}
interface Item { text?: string; node?: PMNode; char: Char; extra: Mark[] }
interface Field { inst: string; /** Look of its code, for a field that shows nothing. */ char?: Char; frame: Frame; items: number; serial: number; block: number }
interface CellDef { right: number; props: Props }
interface RowDef { left: number; cells: CellDef[]; next: Props; props: Props; first?: boolean }
interface Level { content: PMNode[]; cells: PMNode[][]; rows: { def: RowDef; cells: PMNode[][] }[] }
/** Somewhere paragraphs go: the body, a header, a note, a text box. */
interface Frame { blocks: PMNode[]; items: Item[]; levels: Level[]; serial: number; touched: boolean; toc?: { from: number; code: string }; blank?: boolean; fieldAt?: number }

const PT = 20
const NFC: Record<number, NumFormat> = { 0: 'decimal', 1: 'upperRoman', 2: 'lowerRoman', 3: 'upperLetter', 4: 'lowerLetter', 5: 'decimal', 22: 'decimalZero', 23: 'bullet', 255: 'none' }
const CHARS: Record<string, string> = { lquote: '\u2018', rquote: '\u2019', ldblquote: '\u201c', rdblquote: '\u201d', bullet: '\u2022', endash: '\u2013', emdash: '\u2014', enspace: '\u2002', emspace: '\u2003', qmspace: '\u2005', zwj: '\u200d', zwnj: '\u200c', zwbo: '\u200b', zwnbo: '\u2060', ltrmark: '\u200e', rtlmark: '\u200f' }
const UNDERLINES: Record<string, UnderlineStyle> = { ul: 'single', uldb: 'double', uld: 'dotted', uldash: 'dashed', uldashd: 'dotDash', uldashdd: 'dotDash', ulth: 'thick', ulthd: 'dotted', ulthdash: 'dashed', ulthdashd: 'dotDash', ulthdashdd: 'dotDash', ulwave: 'wave', ulhwave: 'wave', ululdbwave: 'wave', ulw: 'words', ulldash: 'dashed', ulthldash: 'dashed' }
const SKIP = new Set(['pntext', 'listtext', 'nonshppict', 'mmathPict', 'shprslt', 'themedata', 'colorschememapping', 'latentstyles', 'datastore', 'generator', 'rsidtbl', 'xmlnstbl', 'filetbl', 'revtim', 'printim', 'buptim', 'ftnsep', 'ftnsepc', 'ftncn', 'aftnsep', 'aftnsepc', 'aftncn', 'background', 'objdata', 'objclass', 'objname', 'panose', 'falt', 'mmathPr', 'template', 'atnicn', 'atnparent', 'atntime', 'comment', 'operator', 'company', 'manager', 'category', 'hlinkbase', 'userprops', 'docvar', 'fchars', 'lchars', 'blipuid', 'xe', 'tc', 'rxe', 'txe', 'passwordhash', 'protusertbl', 'pnseclvl', 'keycode', 'listname', 'listpicture', 'levelnumbers', 'liststylename', 'defchp', 'defpap', 'wgrffmtfilter', 'oldcprops', 'oldpprops', 'oldtprops', 'oldsprops'])
const BORDER_STYLES: Record<string, BorderEdge['style']> = { brdrs: 'single', brdrth: 'thick', brdrdb: 'double', brdrtriple: 'double', brdrdot: 'dotted', brdrdash: 'dashed', brdrdashsm: 'dashed', brdrdashd: 'dashed', brdrdashdd: 'dashed', brdrhair: 'single', brdrnone: 'none', brdrnil: 'none', brdrtnthsg: 'double', brdrthtnsg: 'double', brdrwavy: 'single', brdrsh: 'single', brdrinset: 'single', brdroutset: 'single', brdremboss: 'single', brdrengrave: 'single' }
const newFrame = (): Frame => ({ blocks: [], items: [], levels: [], serial: 0, touched: false })
const emptyPara = (): PMNode => schema.nodes.paragraph.create()
const mark = (type: string, attrs?: Props): Mark => schema.marks[type].create(attrs)
/** DTTM: a date packed into 32 bits. */
function dttm(n: number | undefined): string {
  if (!n) return ''
  const pad = (v: number) => String(v).padStart(2, '0'), month = (n >>> 16) & 15, day = (n >>> 11) & 31
  return month && day ? `${1900 + ((n >>> 20) & 511)}-${pad(month)}-${pad(day)}T${pad((n >>> 6) & 31)}:${pad(n & 63)}:00Z` : ''
}

class RtfReader {
  private i = 0
  private stack: State[] = []
  private s: State = { dest: 'body', char: { f: -1, size: 12 }, para: { style: 0, itap: 0 }, uc: 1, fresh: false, assoc: false }
  private bytes: number[] = []
  /** Characters still to ignore after \uN (the fallback for old readers). */
  private skip = 0
  private codePage = 1252
  private defaultFont = 0
  private fonts = new Map<number, { name: string; charset: number; codePage?: number }>()
  private font = 0
  private colors: (string | null)[] = []
  private rgb: number[] | null = null
  private styles = new Map<string, { kind: 's' | 'cs' | 'ts'; num: number; name: string; basedOn?: number; next?: number; char: Char; para: Para }>()
  private style: { kind: 's' | 'cs' | 'ts'; num: number; name: string; basedOn?: number; next?: number } | null = null
  private sheet: StyleSheet
  private ids = new Map<string, string>()
  private lists = new Map<number, LevelDef[]>()
  private list: { id: number; levels: LevelDef[] } | null = null
  private level: LevelDef | null = null
  private override: { list: number; ls: number; starts: Map<number, number>; at: number } | null = null
  private overrides = new Map<number, { list: number; starts: Map<number, number> }>()
  private authors: string[] = []
  private attrs = defaultDocAttrs()
  private numbering = new Map<string, NumberingDef>()
  private frame: Frame = newFrame()
  private row: RowDef = { left: 0, cells: [], next: {}, props: {} }
  private border: { set: (e: BorderEdge | undefined) => void; edge: BorderEdge } | null = null
  private page: Props = { pageWidth: 612, pageHeight: 792, margins: { top: 72, right: 90, bottom: 72, left: 90, header: 36, footer: 36, gutter: 0 } }
  private section: Props = {}
  private sections: PMNode[] = []
  private pendingTab: Props = {}
  private pict: { hex: number[]; high: number; mime: string; props: Props } | null = null
  private shape: { props: Map<string, string>; box: Props; pict: PMNode | null; text: PMNode[] | null } | null = null
  private info: Props | null = null
  private openComments = new Set<string>()
  private comment: { id: string; initials: string; author: string; ref: string | null; date: string } = { id: '', initials: '', author: '', ref: null, date: '' }
  private commentNo = 0
  private stylesReady = false
  /** The text ended without a paragraph mark. */
  openEnd = false
  private levelBytes: { text: string; places: number[] } | null = null

  constructor(private readonly data: Uint8Array) { this.sheet = this.attrs.styles }

  read(): PMNode {
    const d = this.data, n = d.length
    while (this.i < n) {
      const c = d[this.i++]
      if (c === 0x5c) this.control()
      else if (c === 0x7b) this.open()
      else if (c === 0x7d) this.close()
      else if (c === 0x0d || c === 0x0a || c === 0) continue
      else if (this.s.dest === 'pict') this.hex(c)
      else if (c === 0x09) { this.flush(); this.word('tab', null) }
      else this.byte(c)
    }
    this.flush()
    while (this.stack.length) this.close()
    this.openEnd = this.frame.items.length > 0
    if (this.frame.items.length || !this.sections.length && !this.frame.blocks.length && !this.frame.levels.length) this.endParagraph()
    this.closeTables(this.frame, 0)
    if (this.frame.blocks.length || !this.sections.length) this.endSection()
    this.prepareStyles()
    unicodeBullets([...this.numbering.values()])
    this.attrs.numbering = [...this.attrs.numbering, ...this.numbering.values()]
    const doc = linkGenerated(withBlockIds(unicodeSymbols(schema.nodes.doc.create(this.attrs, this.sections))))
    doc.check()
    return doc
  }

  // ----- tokens -----
  private open(): void { this.flush(); this.skip = 0; this.stack.push(this.s); this.s = { ...this.s, end: undefined, fresh: true, assoc: false }
    // Every group in the style sheet is a style; the default paragraph style has no number.
    if (this.s.dest === 'stylesheet' && !this.style) { this.s.char = { f: -1, size: 12 }; this.s.para = { style: 0, itap: 0 }; this.openStyle('s', 0, this.s) }
  }
  private close(): void {
    this.flush(); this.skip = 0
    if (!this.stack.length) return
    const ended = this.s
    ended.end?.()
    this.s = this.stack.pop()!
    this.s.fresh = false
  }
  private control(): void {
    const d = this.data, c = d[this.i]
    if (c === undefined) return
    if (!(c >= 97 && c <= 122 || c >= 65 && c <= 90)) {
      this.i++
      const symbol = String.fromCharCode(c)
      if (symbol === "'") {
        const value = parseInt(String.fromCharCode(d[this.i] ?? 48, d[this.i + 1] ?? 48), 16); this.i += 2
        if (Number.isFinite(value)) this.byte(value, true)
        return
      }
      if (symbol === '*') { this.flush(); this.star(); return }
      this.flush()
      if (this.skip > 0) { this.skip--; return }
      if (symbol === '~') this.text('\u00a0'); else if (symbol === '-') this.text('\u00ad'); else if (symbol === '_') this.text('\u2011')
      else if (symbol === '\n' || symbol === '\r') { if (symbol === '\r' && d[this.i] === 10) this.i++; this.word('par', null) }
      else if ('\\{}'.includes(symbol)) this.byte(c)
      return
    }
    const start = this.i
    while (this.i < d.length && (d[this.i] >= 97 && d[this.i] <= 122 || d[this.i] >= 65 && d[this.i] <= 90) && this.i - start < 64) this.i++
    const name = String.fromCharCode(...d.subarray(start, this.i))
    let arg: number | null = null
    const sign = d[this.i] === 45 ? 1 : 0
    if (d[this.i + sign] >= 48 && d[this.i + sign] <= 57) {
      let v = 0; this.i += sign
      while (d[this.i] >= 48 && d[this.i] <= 57) v = v * 10 + d[this.i++] - 48
      arg = sign ? -v : v
    }
    if (d[this.i] === 32) this.i++
    if (name === 'bin') { const length = Math.max(0, arg ?? 0); this.flush(); if (this.pict && this.s.dest === 'pict') for (const b of d.subarray(this.i, this.i + length)) this.pict.hex.push(b); this.i += length; return }
    if (name === 'u' && arg !== null) {
      this.flush(); this.skip = 0
      const code = arg < 0 ? arg + 65536 : arg
      if (this.s.dest === 'leveltext' && this.levelBytes) this.levelBytes.text += String.fromCharCode(code)
      else this.text(code > 0xffff ? String.fromCodePoint(Math.min(code, 0x10ffff)) : String.fromCharCode(code))
      this.skip = this.s.uc; return
    }
    this.flush()
    if (this.skip > 0 && !this.s.fresh) { this.skip--; if (name.length > 1) return }
    this.word(name, arg)
    this.s.fresh = false
  }
  /** \* : the group may be ignored by readers that do not know its first word. */
  private star(): void {
    const d = this.data
    let j = this.i
    while (d[j] === 32 || d[j] === 13 || d[j] === 10) j++
    if (d[j] !== 0x5c) return
    let k = j + 1
    while (d[k] >= 97 && d[k] <= 122 || d[k] >= 65 && d[k] <= 90) k++
    const name = String.fromCharCode(...d.subarray(j + 1, Math.min(k, j + 40)))
    if (!STARRED.has(name) && !(this.s.dest === 'math' && /^m[a-zA-Z]/.test(name))) this.s.dest = 'skip'
  }
  private byte(c: number, hex = false): void {
    if (this.skip > 0) { this.skip--; return }
    const dest = this.s.dest
    if (dest === 'skip') return
    if (dest === 'pict') { if (!hex) this.hex(c); return }
    if (dest === 'leveltext' && hex && this.levelBytes) {
      const t = this.levelBytes
      if (t.places[0] === -1) { t.places.length = 0; return } // the first byte is the length
      if (c < 9) { t.text += `%${c + 1}`; return }
    }
    if (dest === 'colortbl') { if (c === 59) { this.colors.push(this.rgb ? '#' + this.rgb.map(v => Math.min(255, v ?? 0).toString(16).padStart(2, '0')).join('') : null); this.rgb = null } return }
    this.bytes.push(c)
  }
  private hex(c: number): void {
    const p = this.pict
    const v = c >= 48 && c <= 57 ? c - 48 : c >= 97 && c <= 102 ? c - 87 : c >= 65 && c <= 70 ? c - 55 : -1
    if (!p || v < 0) return
    if (p.high < 0) p.high = v; else { p.hex.push(p.high * 16 + v); p.high = -1 }
  }
  private flush(): void {
    if (!this.bytes.length) return
    const font = this.fonts.get(this.s.dest === 'fonttbl' ? this.font : this.s.char.f < 0 ? this.defaultFont : this.s.char.f)
    const page = this.s.dest === 'capture' || this.s.dest === 'stylesheet' ? this.codePage : font?.codePage ?? codePageForCharset(font?.charset ?? 1, this.codePage)
    // Plain ASCII needs no decoder (except in symbol fonts).
    const bytes = this.bytes; this.bytes = []
    this.text(page !== 42 && bytes.every(b => b < 128) ? String.fromCharCode(...bytes.slice(0, 8192)) + (bytes.length > 8192 ? decodeBytes(bytes.slice(8192), page) : '') : decodeBytes(bytes, page))
  }

  // ----- text -----
  private text(value: string): void {
    const s = this.s
    switch (s.dest) {
      case 'body': this.addText(value); break
      case 'capture': if (s.capture) { s.capture.text += value; s.capture.char ??= s.char } break
      case 'leveltext': if (this.levelBytes) this.levelBytes.text += value; break
      case 'stylesheet': if (this.style) this.style.name += value; break
      case 'math': this.mathText(value); break
      case 'fonttbl': for (const part of value.split(/(;)/)) { const f = this.fonts.get(this.font); if (part === ';') { if (f) f.name = f.name.trim(); this.font = -1 } else if (f && part) f.name += part } break
    }
  }
  private addText(text: string): void {
    const frame = this.frame, last = frame.items.at(-1), char = this.s.char, extra = this.annotations()
    frame.touched = true; frame.blank = false
    // A field's text doesn't run into the words before the field.
    if (last?.text !== undefined && frame.items.length !== frame.fieldAt && last.char === char && last.extra.length === extra.length && last.extra.every((m, i) => m.eq(extra[i]))) last.text += text
    else frame.items.push({ text, char, extra })
  }
  private addNode(node: PMNode): void { this.frame.touched = true; this.frame.items.push({ node, char: this.s.char, extra: this.annotations() }) }
  private annotations(): Mark[] { return this.openComments.size ? [...this.openComments].map(id => mark('comment', { id })) : NONE }

  // ----- control words -----
  private word(name: string, arg: number | null): void {
    const s = this.s, on = arg !== 0, n = arg ?? 0
    if (s.dest === 'skip') {
      if (name === 'ud' && s.upr) s.dest = s.upr
      else if (name === 'dptxbxtext' && s.drawing) this.openText(blocks => this.emitBox(blocks, {}))
      return
    }
    if (s.dest === 'math' && this.mathWord(name, s)) return
    if (SKIP.has(name)) { s.dest = 'skip'; return }
    if (s.dest === 'capture' && (CHARS[name] || name === 'tab')) { s.capture!.text += CHARS[name] ?? '\t'; return }
    switch (name) {
      case 'do': s.dest = 'skip'; s.drawing = true; return // Word 6 drawing: only its text box matters
      // Document
      case 'ansicpg': if (n) this.codePage = n === 10000 ? 10000 : n; return
      case 'mac': this.codePage = 10000; return
      case 'pc': this.codePage = 437; return
      case 'pca': this.codePage = 850; return
      case 'deff': this.defaultFont = n; return
      case 'uc': s.uc = Math.max(0, n); return
      case 'upr': s.upr = s.dest; s.dest = 'skip'; return
      case 'deftab': if (n > 0) this.attrs.settings.defaultTabStop = n / PT; return
      case 'facingp': this.attrs.settings.evenAndOddHeaders = true; return
      case 'revisions': this.attrs.settings.trackChanges = true; return
      case 'paperw': this.page.pageWidth = n / PT; return
      case 'paperh': this.page.pageHeight = n / PT; return
      case 'landscape': this.page.orientation = 'landscape'; return
      case 'margl': this.pageMargin('left', n, true); return
      case 'margr': this.pageMargin('right', n, true); return
      case 'margt': this.pageMargin('top', n, true); return
      case 'margb': this.pageMargin('bottom', n, true); return
      case 'gutter': this.pageMargin('gutter', n, true); return
      // Tables of definitions
      case 'fonttbl': s.dest = 'fonttbl'; return
      case 'colortbl': s.dest = 'colortbl'; this.colors = []; this.rgb = null; return
      case 'red': this.rgb ??= [0, 0, 0]; this.rgb[0] = n; return
      case 'green': this.rgb ??= [0, 0, 0]; this.rgb[1] = n; return
      case 'blue': this.rgb ??= [0, 0, 0]; this.rgb[2] = n; return
      case 'stylesheet': s.dest = 'stylesheet'; return
      case 'fcharset': { const f = this.fonts.get(this.font); if (f) f.charset = n; return }
      case 'cpg': { const f = this.fonts.get(this.font); if (f && n) f.codePage = n; return }
      case 'sbasedon': if (this.style) this.style.basedOn = n; return
      case 'snext': if (this.style) this.style.next = n; return
      case 'list': if (this.stack.length > 1 && s.dest !== 'body') { const list = { id: 0, levels: [] as LevelDef[] }; this.list = list; s.end = () => { this.lists.set(list.id, list.levels); this.list = null } } return
      case 'listtable': case 'listoverridetable': case 'revtbl': s.dest = 'capture'; s.capture = { text: '' }; if (name === 'revtbl') this.authorsTable(s.capture); return
      case 'listid': if (this.override) this.override.list = n; else if (this.list) this.list.id = n; return
      case 'listoverride': { const o = { list: 0, ls: 0, starts: new Map<number, number>(), at: -1 }; this.override = o; s.end = () => { this.overrides.set(o.ls, { list: o.list, starts: o.starts }); this.override = null }; return }
      case 'lfolevel': if (this.override) this.override.at++; return
      case 'listlevel': if (this.list) this.openLevel(s); return
      case 'levelnfc': case 'levelnfcn': if (this.level) this.level.format = NFC[n] ?? 'decimal'; return
      case 'leveljc': case 'leveljcn': if (this.level) this.level.align = n === 1 ? 'center' : n === 2 ? 'right' : 'left'; return
      case 'levelfollow': if (this.level) this.level.suffix = n === 1 ? 'space' : n === 2 ? 'nothing' : 'tab'; return
      case 'levelstartat': if (this.override && this.override.at >= 0) this.override.starts.set(this.override.at, n); else if (this.level) this.level.start = n; return
      case 'leveltext': { const t = { text: '', places: [-1] }; this.levelBytes = t; s.dest = 'leveltext'; s.end = () => { if (this.level) this.level.text = t.text.replace(/;$/, ''); this.levelBytes = null }; return }
      case 'ls': if (this.override && s.dest !== 'body') this.override.ls = n; else s.para = { ...s.para, ls: n }; return
      case 'ilvl': s.para = { ...s.para, ilvl: n }; return
      case 'info': this.info = {}; s.dest = 'capture'; s.capture = { text: '' }; s.end = () => { this.info = null }; return
      case 'title': case 'author': case 'subject': case 'keywords': case 'doccomm': if (this.info) { const c = { text: '' }; s.capture = c; s.end = () => { (this.attrs.metadata as unknown as Props)[name === 'doccomm' ? 'description' : name] = c.text.trim() } } return
      case 'creatim': if (this.info) { const t: Props = {}; this.info.time = t; s.end = () => { if (t.yr) this.attrs.metadata.created = new Date(Date.UTC(t.yr, (t.mo ?? 1) - 1, t.dy ?? 1, t.hr ?? 0, t.min ?? 0)).toISOString(); if (this.info) this.info.time = undefined } } return
      case 'yr': case 'mo': case 'dy': case 'hr': case 'min': if (this.info?.time) this.info.time[name] = n; return
      // Font: an index in the font table, or the font of a run
      case 'f': if (s.dest === 'fonttbl') { this.font = n; if (!this.fonts.has(n)) this.fonts.set(n, { name: '', charset: 1 }) } else if (!s.assoc) s.char = { ...s.char, f: n }; return
      // Destinations in text
      case 'header': case 'headerr': case 'headerl': case 'headerf': case 'footer': case 'footerr': case 'footerl': case 'footerf': this.headerFooter(name); return
      case 'footnote': this.openNote(s); return
      case 'annotation': this.openComment(); return
      case 'atrfstart': case 'atrfend': { const c = { text: '' }; s.dest = 'capture'; s.capture = c; s.end = () => { const id = c.text.trim(); if (name === 'atrfstart') this.openComments.add(id); else this.openComments.delete(id) }; return }
      case 'atnid': case 'atnauthor': case 'atnref': case 'atndate': { const c = { text: '' }; s.dest = 'capture'; s.capture = c; s.end = () => { const v = c.text.trim(); if (name === 'atnid') this.comment.initials = v; else if (name === 'atnauthor') this.comment.author = v; else if (name === 'atnref') this.comment.ref = v; else this.comment.date = dttm(Number(v)) }; return }
      case 'bkmkstart': case 'bkmkend': { const c = { text: '' }; s.dest = 'capture'; s.capture = c; s.end = () => { const b = c.text.trim(); if (b && b !== '_GoBack') this.addNode(schema.nodes.bookmark.create({ name: b, kind: name === 'bkmkstart' ? 'start' : 'end' })) }; return }
      case 'field': if (s.dest === 'capture') return; this.openField(s); return
      case 'fldinst': if (s.field) { if (s.dest === 'capture') s.dest = 'skip'; else { const c: { text: string; char?: Char } = { text: '' }, f = s.field; s.dest = 'capture'; s.capture = c; s.end = () => { f.inst += c.text; f.char ??= c.char } } } return
      case 'fldrslt': return
      case 'pict': this.openPict(s); return
      case 'shpgrp': case 'shppict': case 'result': case 'object': case 'fldtype': case 'nonesttables': if (name === 'nonesttables') s.dest = 'skip'; return
      case 'nesttableprops': return
      case 'shp': this.openShape(s); return
      case 'shpinst': if (!this.shape) this.openShape(s); return
      case 'shpleft': case 'shptop': case 'shpright': case 'shpbottom': if (this.shape) this.shape.box[name.slice(3)] = n / PT; return
      case 'shpbxpage': case 'shpbxmargin': case 'shpbxcolumn': if (this.shape) this.shape.box.h = name.slice(5); return
      case 'shpbypage': case 'shpbymargin': case 'shpbypara': if (this.shape) this.shape.box.v = name === 'shpbypara' ? 'paragraph' : name.slice(5); return
      case 'shpwr': if (this.shape) this.shape.box.wrap = n; return
      case 'shpfblwtxt': if (this.shape) this.shape.box.behind = n === 1; return
      case 'sp': { const c: Props = { name: { text: '' }, value: { text: '' } }; s.dest = 'capture'; s.capture = { text: '' }; (s as Props).prop = c; s.end = () => { this.shape?.props.set(c.name.text.trim(), c.value.text.trim()); if (this.pict) this.pict.props['#' + c.name.text.trim()] = c.value.text.trim() }; return }
      case 'sn': if ((s as Props).prop) s.capture = (s as Props).prop.name; return
      case 'sv': if ((s as Props).prop) s.capture = (s as Props).prop.value; return
      case 'shptxt': { const shape = this.shape; this.openText(blocks => { if (shape) shape.text = blocks }); return }
      case 'mmath': return
      case 'moMath': case 'moMathPara': this.openMath(name, s); return
      case 'picprop': s.dest = 'capture'; s.capture = { text: '' }; return
      // Old-style numbering (WordPad, Word 6)
      case 'pn': s.dest = 'capture'; s.capture = { text: '' }; { const pn: PnList = { level: { ...orderedLevels()[0], text: '%1.' }, bullet: false }; (s as Props).pn = pn; const parent = this.stack.at(-1); s.end = () => { if (parent) parent.para = { ...parent.para, pn } } } return
      case 'pntxtb': case 'pntxta': { const pn = (s as Props).pn as PnList | undefined; if (!pn) return; const c = { text: '' }; s.capture = c; s.end = () => { if (name === 'pntxtb') { if (pn.bullet) pn.level.text = c.text.trim() || '•'; else pn.level.text = c.text + pn.level.text } else if (!pn.bullet) pn.level.text = pn.level.text.replace(/%1\.?/, '%1' + c.text.trim()) }; return }
      case 'pnlvlblt': { const pn = (s as Props).pn as PnList | undefined; if (pn) { pn.bullet = true; pn.level.format = 'bullet'; pn.level.text = '•' } return }
      case 'pndec': case 'pncard': case 'pnlcltr': case 'pnucltr': case 'pnlcrm': case 'pnucrm': { const pn = (s as Props).pn as PnList | undefined; if (pn) pn.level.format = ({ pnlcltr: 'lowerLetter', pnucltr: 'upperLetter', pnlcrm: 'lowerRoman', pnucrm: 'upperRoman' } as Record<string, NumFormat>)[name] ?? 'decimal'; return }
      case 'pnstart': { const pn = (s as Props).pn as PnList | undefined; if (pn) pn.level.start = n; return }
    }
    if (s.dest === 'pict') { this.pictWord(name, n); return }
    if (this.charWord(name, arg, on, n, s) || this.paraWord(name, arg, on, n, s)) return
    if (s.dest === 'body') this.bodyWord(name, n)
    else if (s.dest === 'stylesheet') { if (name === 's' || name === 'cs' || name === 'ts' || name === 'ds') this.openStyle(name, n, s) }
  }

  private charWord(name: string, arg: number | null, on: boolean, n: number, s: State): boolean {
    const set = (patch: Partial<Char>) => { s.char = { ...s.char, ...patch }; return true }
    // \rtlch\fcs1 introduces the formatting for right-to-left text; \ltrch\fcs0 the usual one.
    if (name === 'rtlch' || name === 'ltrch') return true
    if (name === 'fcs') { s.assoc = n === 1; return true }
    if (name === 'plain') { s.assoc = false; s.char = { f: -1, size: 12 }; return true }
    if (UNDERLINES[name]) return set({ underline: on ? UNDERLINES[name] : 'none' })
    switch (name) {
      case 'b': return set({ bold: on }); case 'i': return set({ italic: on })
      case 'fs': return set({ size: n > 0 ? n / 2 : 12 })
      case 'ulnone': return set({ underline: 'none' })
      case 'strike': return set({ strike: on }); case 'striked': return set({ doubleStrike: on })
      case 'caps': return set({ caps: on }); case 'scaps': return set({ smallCaps: on }); case 'v': return set({ hidden: on })
      case 'super': return set({ vert: on ? 'superscript' : 'baseline' }); case 'sub': return set({ vert: on ? 'subscript' : 'baseline' }); case 'nosupersub': return set({ vert: 'baseline' })
      case 'up': return set({ vert: (arg ?? 6) > 0 ? 'superscript' : 'baseline' }); case 'dn': return set({ vert: (arg ?? 6) > 0 ? 'subscript' : 'baseline' })
      case 'ulc': return set({ lineColor: n })
      case 'cf': return set({ color: n }); case 'highlight': return set({ highlight: n }); case 'cb': case 'chcbpat': return set({ back: n })
      case 'expndtw': return set({ spacing: n / PT }); case 'expnd': return set({ spacing: n / 4 })
      case 'cs': if (s.dest === 'stylesheet') return false; return set({ style: n })
      case 'revised': return set({ ins: on }); case 'revauth': return set({ insAuthor: n }); case 'revdttm': return set({ insDate: n })
      case 'deleted': return set({ del: on }); case 'revauthdel': return set({ delAuthor: n }); case 'revdttmdel': return set({ delDate: n })
    }
    return false
  }

  private paraWord(name: string, arg: number | null, on: boolean, n: number, s: State): boolean {
    const set = (patch: Props) => { s.para = { ...s.para, ...patch }; return true }
    if (BORDER_STYLES[name]) { if (this.border) { this.border.edge.style = BORDER_STYLES[name]; this.border.set(this.border.edge) } return true }
    switch (name) {
      case 'pard': this.border = null; this.pendingTab = {}; s.para = { style: 0, itap: 0 }; return true
      case 's': if (s.dest === 'stylesheet') return false; return set({ style: n })
      case 'ql': return set({ align: 'left' }); case 'qr': return set({ align: 'right' }); case 'qc': return set({ align: 'center' }); case 'qj': case 'qd': return set({ align: 'justify' })
      case 'li': if (this.level) this.level.indent = n / PT; return set({ indentLeft: n / PT })
      case 'ri': return set({ indentRight: n / PT })
      case 'fi': if (this.level) this.level.hanging = -n / PT; return set({ indentFirstLine: n / PT })
      case 'sb': return set({ spaceBefore: Math.max(0, n / PT) }); case 'sa': return set({ spaceAfter: Math.max(0, n / PT) })
      case 'sl': return set({ sl: n }); case 'slmult': return set({ slmult: n })
      case 'keep': return set({ keepLines: on }); case 'keepn': return set({ keepNext: on }); case 'pagebb': return set({ pageBreakBefore: on })
      case 'widctlpar': return set({ widowControl: true }); case 'nowidctlpar': return set({ widowControl: false })
      case 'contextualspace': return set({ contextualSpacing: true }); case 'noline': return set({ suppressLineNumbers: true })
      case 'outlinelevel': return set({ outlineLevel: n })
      case 'rtlpar': return set({ direction: 'rtl' }); case 'ltrpar': return true
      case 'intbl': return set({ itap: Math.max(1, s.para.itap) }); case 'itap': return set({ itap: n })
      case 'cbpat': return set({ shade: n })
      case 'dropcapli': return set({ dropLines: n }); case 'dropcapt': return set({ dropType: n === 2 ? 'margin' : 'drop' })
      case 'tqr': this.pendingTab.align = 'right'; return true; case 'tqc': this.pendingTab.align = 'center'; return true; case 'tqdec': this.pendingTab.align = 'decimal'; return true
      case 'tldot': this.pendingTab.leader = 'dot'; return true; case 'tlmdot': this.pendingTab.leader = 'middleDot'; return true; case 'tlhyph': this.pendingTab.leader = 'hyphen'; return true; case 'tlul': case 'tlth': case 'tleq': this.pendingTab.leader = 'underscore'; return true
      case 'tx': case 'tb': { const tab = { pos: n / PT, align: name === 'tb' ? 'bar' : this.pendingTab.align ?? 'left', leader: this.pendingTab.leader ?? 'none' }; this.pendingTab = {}; return set({ tabs: [...(s.para.tabs ?? []), tab] }) }
      case 'brdrt': case 'brdrb': case 'brdrl': case 'brdrr': case 'brdrbtw': { const side = ({ brdrt: 'top', brdrb: 'bottom', brdrl: 'left', brdrr: 'right', brdrbtw: 'between' } as Record<string, keyof Borders>)[name]; this.openBorder(e => { s.para = { ...s.para, borders: { ...(s.para.borders ?? {}), [side]: e } } }); return true }
      case 'box': this.openBorder(e => { s.para = { ...s.para, borders: { top: e, bottom: e, left: e, right: e } } }); return true
      case 'brdrw': if (this.border) { this.border.edge.width = Math.max(.25, n / PT); this.border.set(this.border.edge) } return true
      case 'brdrcf': if (this.border) { this.border.edge.color = this.colors[n] ?? '#000000'; this.border.set(this.border.edge) } return true
      case 'brsp': if (this.border) { this.border.edge.space = n / PT; this.border.set(this.border.edge) } return true
    }
    return this.tableWord(name, arg, n)
  }
  private openBorder(set: (e: BorderEdge | undefined) => void): void { const edge: BorderEdge = { style: 'none', width: .5, color: '#000000' }; this.border = { edge, set: e => set(e ? { ...e } : undefined) } }

  private tableWord(name: string, _arg: number | null, n: number): boolean {
    const row = this.row, SIDES: Record<string, string> = { t: 'top', b: 'bottom', l: 'left', r: 'right', h: 'insideH', v: 'insideV' }
    let m: RegExpExecArray | null
    if ((m = /^trbrdr([tblrhv])$/.exec(name))) { const side = SIDES[m[1]]; this.openBorder(e => { row.props.borders = { ...(row.props.borders ?? {}), [side]: e } }); return true }
    if ((m = /^clbrdr([tblr])$/.exec(name))) { const side = SIDES[m[1]], cell = row.next; this.openBorder(e => { cell.borders = { ...(cell.borders ?? {}), [side]: e } }); return true }
    if ((m = /^trpadd([tblr])$/.exec(name))) { row.props.padding = { ...(row.props.padding ?? {}), [SIDES[m[1]]]: n / PT }; return true }
    // Word swaps the top and left cell margins (\clpadt is the left one); \clpadft tells which are in use.
    if ((m = /^clpad([tblr])$/.exec(name))) { row.next.padding = { ...(row.next.padding ?? {}), [({ t: 'left', l: 'top', b: 'bottom', r: 'right' } as Props)[m[1]]]: n / PT }; return true }
    switch (name) {
      case 'trowd': this.row = { left: 0, cells: [], next: {}, props: {} }; this.border = null; return true
      case 'trleft': row.left = n; return true
      case 'irow': row.first = n === 0; return true
      case 'trgaph': row.props.gap = n / PT; return true
      case 'trrh': row.props.height = n; return true
      case 'trhdr': row.props.header = true; return true; case 'trkeep': row.props.cantSplit = true; return true
      case 'trqc': row.props.align = 'center'; return true; case 'trqr': row.props.align = 'right'; return true
      case 'trwWidth': row.props.width = n; return true; case 'trftsWidth': row.props.widthUnit = n; return true
      case 'trautofit': row.props.autofit = n; return true
      case 'clvmgf': row.next.vmerge = 'start'; return true; case 'clvmrg': row.next.vmerge = 'continue'; return true
      case 'clmgf': row.next.hmerge = 'start'; return true; case 'clmrg': row.next.hmerge = 'continue'; return true
      case 'clvertalc': row.next.vAlign = 'center'; return true; case 'clvertalb': row.next.vAlign = 'bottom'; return true; case 'clvertalt': return true
      case 'clcbpat': case 'clcbpatraw': row.next.background = this.colors[n] ?? null; return true
      case 'cltxbtlr': row.next.textDirection = 'btLr'; return true; case 'cltxtbrl': row.next.textDirection = 'tbRl'; return true
      case 'cellx': row.cells.push({ right: n, props: row.next }); row.next = {}; return true
    }
    return false
  }

  private bodyWord(name: string, n: number): void {
    if (CHARS[name]) { this.addText(CHARS[name]); return }
    switch (name) {
      case 'par': this.endParagraph(); return
      case 'tab': this.addNode(schema.nodes.tab.create()); return
      case 'line': case 'softline': case 'lbr': this.addNode(schema.nodes.hard_break.create()); return
      case 'column': this.addNode(schema.nodes.hard_break.create({ type: 'column' })); return
      case 'page': { const nested = this.s.para.itap > 0; if (this.frame.items.length) this.endParagraph(); if (!nested) { this.closeTables(this.frame, 0); this.frame.blocks.push(schema.nodes.page_break.create()) } return }
      case 'cell': case 'nestcell': this.endCell(name === 'cell' ? 1 : Math.max(2, this.s.para.itap)); return
      case 'row': case 'nestrow': this.endRow(name === 'row' ? 1 : Math.max(2, this.s.para.itap)); return
      case 'sect': if (this.frame.items.length || !this.frame.blocks.length && !this.frame.levels.length) this.endParagraph(); this.closeTables(this.frame, 0); this.endSection(); return
      case 'sectd': this.section = { headers: this.section.headers, footers: this.section.footers }; return
      case 'chpgn': this.addNode(fieldNode('PAGE', '')); return
      case 'chdate': this.addNode(fieldNode('DATE', '')); return
      case 'chtime': this.addNode(fieldNode('TIME', '')); return
      case 'sectnum': return
    }
    this.sectionWord(name, n)
  }

  // ----- sections -----
  private pageMargin(side: string, n: number, page = false): void { const owner = page ? this.page : this.section; owner.margins = { ...(owner.margins ?? {}), [side]: n / PT } }
  private sectionWord(name: string, n: number): void {
    const a = this.section, side = /^marg([lrtb])sxn$/.exec(name)
    if (side) { this.pageMargin(({ l: 'left', r: 'right', t: 'top', b: 'bottom' } as Props)[side[1]], n); return }
    switch (name) {
      case 'pgwsxn': a.pageWidth = n / PT; return; case 'pghsxn': a.pageHeight = n / PT; return
      case 'guttersxn': this.pageMargin('gutter', n); return; case 'headery': this.pageMargin('header', n); return; case 'footery': this.pageMargin('footer', n); return
      case 'lndscpsxn': a.orientation = 'landscape'; return
      case 'sbknone': a.breakType = 'continuous'; return; case 'sbkpage': a.breakType = 'nextPage'; return; case 'sbkeven': a.breakType = 'evenPage'; return; case 'sbkodd': a.breakType = 'oddPage'; return; case 'sbkcol': a.breakType = 'continuous'; return
      case 'cols': a.cols = n; return; case 'colsx': a.colSpace = n / PT; return; case 'linebetcol': a.colLine = true; return
      case 'colno': a.colAt = n - 1; return; case 'colw': (a.colList ??= [])[a.colAt ?? 0] = { width: n / PT, space: 0 }; return; case 'colsr': if (a.colList?.[a.colAt ?? 0]) a.colList[a.colAt ?? 0].space = n / PT; return
      case 'titlepg': a.titlePage = true; return
      case 'pgnstarts': a.pageNumberStart = n; return; case 'pgnrestart': a.restart = true; return
      case 'pgndec': a.pageNumberFormat = 'decimal'; return; case 'pgnucrm': a.pageNumberFormat = 'upperRoman'; return; case 'pgnlcrm': a.pageNumberFormat = 'lowerRoman'; return; case 'pgnucltr': a.pageNumberFormat = 'upperLetter'; return; case 'pgnlcltr': a.pageNumberFormat = 'lowerLetter'; return
      case 'vertalc': a.vAlign = 'center'; return; case 'vertalb': a.vAlign = 'bottom'; return; case 'vertalj': a.vAlign = 'both'; return
      case 'linemod': a.countBy = n; return; case 'linex': a.lineDistance = n / PT; return; case 'linestarts': a.lineStart = n; return; case 'linecont': a.lineRestart = 'continuous'; return; case 'lineppage': a.lineRestart = 'newPage'; return; case 'linerestart': a.lineRestart = 'newSection'; return
    }
  }
  private headerFooter(name: string): void {
    const kind = name.startsWith('header') ? 'headers' : 'footers', suffix = name.slice(6), variant = suffix === 'f' ? 'first' : suffix === 'l' ? 'even' : 'default'
    const section = this.section
    this.openText(blocks => { section[kind] = { ...(section[kind] ?? {}), [variant]: blocks.map(b => b.toJSON()) } })
  }
  private endSection(): void {
    const a = this.section, d = defaultSectionAttrs(), width = a.pageWidth ?? this.page.pageWidth, height = a.pageHeight ?? this.page.pageHeight
    const columns: ColumnsDef = { count: Math.max(1, a.cols ?? 1), space: a.colSpace ?? 36, separator: !!a.colLine, ...(a.colList?.length > 1 ? { equalWidth: false, cols: a.colList } : {}) }
    // Even-page variants only mean something with facing pages; Word writes them regardless.
    const variants = (set: Props | undefined) => { const out = { ...(set ?? {}) }; if (!this.attrs.settings.evenAndOddHeaders) delete out.even; if (!a.titlePage) delete out.first; return out }
    this.sections.push(schema.nodes.section.create({
      ...d, pageWidth: width, pageHeight: height, orientation: a.orientation ?? this.page.orientation ?? (width > height ? 'landscape' : 'portrait'),
      margins: { ...d.margins, ...this.page.margins, ...(a.margins ?? {}) }, columns, breakType: a.breakType ?? 'nextPage', titlePage: !!a.titlePage,
      headers: variants(a.headers), footers: variants(a.footers), pageNumberStart: a.restart ? a.pageNumberStart ?? 1 : null, pageNumberFormat: a.pageNumberFormat ?? 'decimal', vAlign: a.vAlign ?? 'top',
      lineNumbers: a.countBy ? { countBy: a.countBy, start: a.lineStart ?? 1, distance: a.lineDistance ?? 0, restart: a.lineRestart ?? 'newPage' } : null
    }, this.frame.blocks.length ? this.frame.blocks : [emptyPara()]))
    this.frame.blocks = []
    this.section = { ...a, headers: undefined, footers: undefined }
  }

  // ----- styles -----
  private openStyle(name: string, n: number, s: State): void {
    if (this.style) { this.style.kind = name === 'cs' ? 'cs' : name === 's' ? 's' : 'ts'; this.style.num = n; return }
    const style = { kind: (name === 'cs' ? 'cs' : name === 's' ? 's' : 'ts') as 's' | 'cs' | 'ts', num: n, name: '' as string, basedOn: undefined as number | undefined, next: undefined as number | undefined }
    this.style = style
    s.end = () => { this.finishStyle(style, s) }
  }
  private finishStyle(style: NonNullable<RtfReader['style']>, s: State): void {
    this.styles.set(style.kind + style.num, { ...style, name: style.name.replace(/;\s*$/, '').trim(), char: s.char, para: s.para })
    this.style = null
  }
  /** Turn the RTF style sheet (every style spelled out in full) into inherited styles. */
  private prepareStyles(): void {
    if (this.stylesReady) return
    this.stylesReady = true
    const sheet = this.sheet, base = this.fontName(this.defaultFont)
    sheet.defaults = { run: { fontFamily: base || 'Times New Roman', fontSize: 12, color: '#000000' }, para: { align: 'left', spaceBefore: 0, spaceAfter: 0, lineSpacing: 1, lineRule: 'auto', widowControl: true } }
    for (const [key, s] of this.styles) if (s.name) this.ids.set(key, styleId(s.name.split(',')[0]).replace(/[^\w\u0080-\uffff-]/g, '') || key)
    const chain = (s: { kind: string; basedOn?: number; num: number }) => s.basedOn !== undefined && s.basedOn !== 222 && s.basedOn !== s.num ? this.styles.get((s.kind === 'cs' ? 'cs' : 's') + s.basedOn) : undefined
    for (const [key, s] of this.styles) {
      const id = this.ids.get(key)
      if (!id || s.kind === 'ts') continue
      const parent = chain(s), builtin = sheet.styles.find(x => x.id === id)
      const def: StyleDef = { ...(builtin ? { builtin: builtin.builtin, quick: builtin.quick, hidden: builtin.hidden, priority: builtin.priority } : { quick: s.kind === 's', priority: 99 }), id, name: builtin?.name ?? s.name.split(',')[0], type: s.kind === 'cs' ? 'character' : 'paragraph' }
      if (parent) def.basedOn = this.ids.get((s.kind === 'cs' ? 'cs' : 's') + parent.num)
      if (s.next !== undefined) def.next = this.ids.get('s' + s.next)
      if (s.kind === 's') {
        const from = parent ? this.paraProps(parent.para) : { ...sheet.defaults.para }
        def.para = directPara(this.paraProps(s.para), from as ParaProps) as ParaProps
        const list = this.listFor(s.para); if (list) { def.para.numId = list.id; def.para.numLevel = list.level }
      }
      const inherited = parent ? this.runProps(parent.char, true) : s.kind === 'cs' ? {} : { ...sheet.defaults.run }
      def.run = this.changed(this.runProps(s.char, s.kind === 's'), inherited)
      const at = sheet.styles.findIndex(x => x.id === id)
      if (at >= 0) sheet.styles[at] = def; else sheet.styles.push(def)
    }
    if (!this.styles.has('s0') || this.ids.get('s0') !== 'Normal') this.ids.set('s0', this.ids.get('s0') ?? 'Normal')
  }
  private changed(run: RunProps, base: RunProps): RunProps {
    const out: Props = {}
    for (const [k, v] of Object.entries(run)) if (v !== undefined && v !== (base as Props)[k] && !(v === false && !(base as Props)[k]) && !(v === 'none' && !(base as Props)[k]) && !(v === 0 && !(base as Props)[k])) out[k] = v
    for (const k of ['bold', 'italic', 'caps', 'smallCaps', 'strike', 'hidden']) if ((base as Props)[k] && !(run as Props)[k]) out[k] = false
    return out as RunProps
  }
  /** "Calibri Cyr", "Arial (Hebrew)": the same font in another script's encoding. */
  private fontName(index: number): string { return (this.fonts.get(index)?.name ?? '').replace(/ (?:CE|Cyr|Greek|Tur|Baltic|\((?:Hebrew|Arabic|Vietnamese|Thai)\))$/, '') }
  private runProps(c: Char, full: boolean): RunProps {
    const run: RunProps = {}
    if (full || c.f >= 0) { const name = this.fontName(c.f < 0 ? this.defaultFont : c.f); if (name) run.fontFamily = name }
    if (full || c.size !== 12) run.fontSize = c.size
    if (full || c.color) run.color = this.colors[c.color ?? 0] ?? '#000000'
    const shade = c.highlight ? this.colors[c.highlight] : c.back ? this.colors[c.back] : null
    if (shade) run.highlight = shade
    for (const k of ['bold', 'italic', 'caps', 'smallCaps', 'hidden', 'strike', 'doubleStrike'] as const) if (full || c[k] !== undefined) run[k] = !!c[k]
    if (full || c.underline) run.underline = c.underline ?? 'none'
    if (full || c.vert) run.vertAlign = c.vert ?? 'baseline'
    if (full || c.spacing) run.charSpacing = c.spacing ?? 0
    return run
  }
  private paraProps(p: Para): Props {
    const sl = p.sl ?? 0, exact = sl < 0, auto = !sl || p.slmult === 1
    return {
      align: p.align ?? 'left', indentLeft: p.indentLeft ?? 0, indentRight: p.indentRight ?? 0, indentFirstLine: p.indentFirstLine ?? 0, spaceBefore: p.spaceBefore ?? 0, spaceAfter: p.spaceAfter ?? 0,
      lineSpacing: !sl ? 1 : exact ? -sl / PT : auto ? sl / 240 : sl / PT, lineRule: exact ? 'exact' : auto ? 'auto' : 'atLeast',
      keepNext: !!p.keepNext, keepLines: !!p.keepLines, pageBreakBefore: !!p.pageBreakBefore, contextualSpacing: !!p.contextualSpacing, widowControl: p.widowControl ?? true,
      ...(p.outlineLevel !== undefined ? { outlineLevel: p.outlineLevel } : {}), ...(p.shade && this.colors[p.shade] ? { shading: this.colors[p.shade] } : {}), ...(p.borders && Object.values(p.borders as Borders).some(b => b && b.style !== 'none') ? { borders: p.borders } : {})
    }
  }

  // ----- lists -----
  private openLevel(s: State): void {
    const level: LevelDef = { ...orderedLevels()[Math.min(8, this.list!.levels.length)], font: undefined }
    this.level = level; this.list!.levels.push(level)
    s.para = { style: 0, itap: 0 }; s.char = { f: -1, size: 12 }
    s.end = () => { if (level.format === 'bullet' && s.char.f >= 0) level.font = this.fontName(s.char.f) || undefined; this.level = null }
  }
  private listFor(p: Para): { id: string; level: number } | null {
    if (p.ls) {
      const over = this.overrides.get(p.ls), levels = over && this.lists.get(over.list)
      if (levels?.length) {
        const id = 'rtf-' + p.ls
        if (!this.numbering.has(id)) {
          const full = orderedLevels().map((d, i) => ({ ...(levels[i] ?? d), ...(over!.starts.has(i) ? { start: over!.starts.get(i)! } : {}) }))
          this.numbering.set(id, { id, kind: full[0].format === 'bullet' ? 'bullet' : levels.length > 1 && /%1.*%2/.test(full[1].text) ? 'multilevel' : 'ordered', levels: full })
        }
        return { id, level: Math.min(8, p.ilvl ?? 0) }
      }
    }
    if (p.pn) {
      const l = p.pn.level, id = `rtf-pn-${l.format}-${l.text}-${l.start}`.replace(/\s/g, '')
      if (!this.numbering.has(id)) this.numbering.set(id, { id, kind: p.pn.bullet ? 'bullet' : 'ordered', levels: Array.from({ length: 9 }, (_, i) => ({ ...l, text: i ? l.text.replace('%1', `%${i + 1}`) : l.text, indent: p.indentLeft ?? 36, hanging: -(p.indentFirstLine ?? -18) })) })
      return { id, level: 0 }
    }
    return null
  }

  // ----- paragraphs -----
  private revision(author: number | undefined, date: number | undefined): Props { const at = dttm(date); return { id: `rtf-${author ?? 0}-${date ?? 0}`, author: this.authors[author ?? 0] ?? '', date: at } }
  private endParagraph(): void {
    this.prepareStyles()
    const frame = this.frame, p = this.s.para
    const node = this.paragraph(frame.items, p)
    frame.items = []; frame.fieldAt = undefined; frame.serial++; frame.touched = true
    const rule = !node.childCount && node.attrs.borders?.bottom && Object.keys(node.attrs.borders).length === 1 && !p.itap && node.attrs.styleId === 'Normal' && !node.attrs.markRevision
    this.place(frame, p.itap, rule ? schema.nodes.horizontal_rule.create() : node)
    if (frame.toc) { const { from, code } = frame.toc; frame.toc = undefined; this.toc(frame, from, code) }
  }
  private place(frame: Frame, itap: number, node: PMNode): void {
    this.closeTables(frame, itap)
    while (frame.levels.length < itap) frame.levels.push({ content: [], cells: [], rows: [] })
    if (itap) frame.levels[itap - 1].content.push(node); else frame.blocks.push(node)
  }
  private paragraph(items: Item[], p: Para): PMNode {
    const id = this.ids.get('s' + p.style) ?? 'Normal', resolved = resolveParagraphStyle(this.sheet, id)
    const list = this.listFor(p), attrs: Props = { styleId: id }
    const base: ParaProps = { ...resolved.para }
    if (list) { const level = this.numbering.get(list.id)!.levels[list.level]; attrs.numId = list.id; attrs.numLevel = list.level; base.indentLeft = level.indent; base.indentFirstLine = -level.hanging }
    Object.assign(attrs, directPara(this.paraProps(p), base))
    if (p.tabs) attrs.tabs = p.tabs
    if (p.direction) attrs.direction = p.direction
    if (p.suppressLineNumbers) attrs.suppressLineNumbers = true
    if (p.dropLines) attrs.dropCap = { lines: p.dropLines, type: p.dropType ?? 'drop' }
    const end = this.s.char
    if (end.ins || end.del) attrs.markRevision = { ...(end.del ? this.revision(end.delAuthor, end.delDate) : this.revision(end.insAuthor, end.insDate)), type: end.del ? 'delete' : 'insert' }
    return schema.nodes.paragraph.create(attrs, this.inline(items, resolved.run))
  }
  private inline(items: Item[], base: RunProps): PMNode[] {
    const out: PMNode[] = [], cache = new Map<Char, Mark[]>()
    items.forEach((item, i) => {
      let marks = cache.get(item.char)
      if (!marks) {
        const c = item.char, charStyle = c.style ? this.ids.get('cs' + c.style) : undefined
        const known = charStyle && this.sheet.styles.some(s => s.id === charStyle && s.type === 'character') && charStyle !== 'DefaultParagraphFont' ? charStyle : null
        marks = runMarks(this.runProps(c, true), { ...base, ...(known ? resolveCharacterStyle(this.sheet, known) : {}) }, known)
        if (c.lineColor && this.colors[c.lineColor]) marks = marks.map(m => m.type.name === 'underline' ? mark('underline', { style: m.attrs.style, color: this.colors[c.lineColor!] }) : m)
        if (c.del) marks.push(mark('deletion', this.revision(c.delAuthor, c.delDate))); else if (c.ins) marks.push(mark('insertion', this.revision(c.insAuthor, c.insDate)))
        cache.set(c, marks)
      }
      const all = item.extra.reduce((set, m) => m.addToSet(set), marks.reduce((set, m) => m.addToSet(set), [] as readonly Mark[]))
      if (item.node) {
        // A bookmark that ends right where it starts is a position, not a range.
        const next = items[i + 1]?.node
        if (item.node.type.name === 'bookmark') {
          const prev = items[i - 1]?.node
          if (item.node.attrs.kind === 'end' && prev?.type.name === 'bookmark' && prev.attrs.name === item.node.attrs.name && prev.attrs.kind === 'start') return
          if (item.node.attrs.kind === 'start' && next?.type.name === 'bookmark' && next.attrs.name === item.node.attrs.name) { out.push(schema.nodes.bookmark.create({ name: item.node.attrs.name, kind: 'point' })); return }
        }
        out.push(item.node.mark(all))
      } else if (item.text) out.push(schema.text(item.text, all))
    })
    return out
  }

  // ----- tables -----
  private endCell(depth: number): void {
    const frame = this.frame
    this.prepareStyles()
    // The cell mark is also a paragraph mark.
    const p = { ...this.s.para, itap: depth }, node = this.paragraph(frame.items, p)
    const afterTable = !frame.items.length && frame.levels.length > depth
    frame.items = []; frame.fieldAt = undefined; frame.serial++
    this.closeTables(frame, depth)
    while (frame.levels.length < depth) frame.levels.push({ content: [], cells: [], rows: [] })
    const level = frame.levels[depth - 1]
    if (!afterTable || !level.content.length) level.content.push(node)
    level.cells.push(level.content); level.content = []
  }
  private endRow(depth: number): void {
    const frame = this.frame
    if (frame.items.length) this.endCell(depth)
    this.closeTables(frame, depth)
    const level = frame.levels[depth - 1]
    if (!level) return
    if (level.content.length) { level.cells.push(level.content); level.content = [] }
    // Word numbers the rows, which is all that separates two tables with nothing between them.
    if (this.row.first && level.rows.length && level.cells.length) { (frame.levels[depth - 2]?.content ?? frame.blocks).push(this.table(level.rows)); level.rows = [] }
    if (level.cells.length) level.rows.push({ def: this.row, cells: level.cells })
    level.cells = []
  }
  /** Finish tables nested deeper than `keep`; each lands in the cell (or page) that holds it. */
  private closeTables(frame: Frame, keep: number): void {
    while (frame.levels.length > keep) {
      const level = frame.levels.pop()!, holder = frame.levels.at(-1)?.content ?? frame.blocks
      if (level.cells.length || level.content.length) { if (level.rows.length || level.cells.length) { if (level.content.length) level.cells.push(level.content); level.rows.push({ def: this.row, cells: level.cells }) } else holder.push(...level.content) }
      if (level.rows.length) holder.push(this.table(level.rows))
    }
  }
  private table(rows: { def: RowDef; cells: PMNode[][] }[]): PMNode {
    const NEAR = 12, edges: number[] = []
    const lines = rows.map(({ def, cells }) => {
      let at = def.left, defs = def.cells.map(c => ({ ...c, right: at = Math.max(at + 1, c.right) }))
      // Damaged or missing definitions: share the width equally.
      while (defs.length < cells.length) defs.push({ right: (defs.at(-1)?.right ?? def.left) + Math.max(720, Math.round(9360 / cells.length)), props: {} })
      if (defs.length > cells.length) defs = [...defs]
      return { def, defs, cells, left: def.left }
    })
    const edge = (x: number): number => { let i = edges.findIndex(e => Math.abs(e - x) <= NEAR); if (i < 0) { i = edges.length; edges.push(x) } return edges[i] }
    for (const l of lines) { l.left = edge(l.left); for (const d of l.defs) d.right = edge(d.right) }
    edges.sort((a, b) => a - b)
    const col = (x: number) => edges.indexOf(x), widths = edges.slice(1).map((e, i) => Math.max(4, Math.round((e - edges[i]) / 15)))
    const open = new Map<number, { attrs: Props; content: PMNode[] }>()
    const first = rows[0].def.props, tableBorders = first.borders as Borders | undefined
    const out = lines.map(l => {
      const list: { attrs: Props; content: PMNode[] }[] = []
      const cell = (from: number, to: number, props: Props, content: PMNode[]) => {
        if (to <= from) { if (list.length) list.at(-1)!.content.push(...content); return }
        const c = { attrs: { colspan: to - from, rowspan: 1, colwidth: widths.slice(from, to), background: props.background ?? null, vAlign: props.vAlign ?? 'top', textDirection: props.textDirection ?? null, padding: props.padding ?? null, borders: props.borders ? Object.fromEntries(Object.entries(props.borders as Borders).filter(([, b]) => b)) : null } as Props, content: content.length ? content : [emptyPara()] }
        list.push(c); return c
      }
      let from = col(l.left)
      if (from > 0) cell(0, from, {}, [])
      for (let i = 0; i < l.defs.length; i++) {
        const d = l.defs[i], to = col(d.right), content = l.cells[i] ?? []
        if (d.props.hmerge === 'continue' && list.length) {
          const prev = list.at(-1)!; prev.attrs.colspan += to - from; prev.attrs.colwidth = [...prev.attrs.colwidth, ...widths.slice(from, to)]
          if (content.some(b => b.content.size)) prev.content.push(...content)
        } else if (d.props.vmerge === 'continue' && open.get(from)?.attrs.colspan === to - from) {
          const root = open.get(from)!; root.attrs.rowspan++
          if (content.some(b => b.content.size)) root.content.push(...content)
        } else {
          const c = cell(from, to, d.props, content)
          for (let k = from; k < to; k++) open.delete(k)
          if (c && d.props.vmerge === 'start') open.set(from, c)
        }
        from = to
      }
      if (from < widths.length) cell(from, widths.length, {}, [])
      const h = l.def.props.height as number | undefined
      return { attrs: { height: h ? Math.abs(h) / PT : null, heightRule: h && h < 0 ? 'exact' : h ? 'atLeast' : 'auto', header: !!l.def.props.header, cantSplit: !!l.def.props.cantSplit }, list }
    })
    const gap = first.gap ?? 0, pad = first.padding ?? { left: gap, right: gap }
    return schema.nodes.table.create({
      styleId: 'TableNormal', align: first.align ?? 'left', indent: first.align ? 0 : edges[0] / PT, layout: first.autofit ? 'autofit' : 'fixed',
      ...(first.widthUnit === 2 ? { widthType: 'pct', width: first.width / 50 } : first.widthUnit === 3 ? { widthType: 'dxa', width: first.width / PT } : {}),
      borders: tableBorders ? Object.fromEntries(Object.entries(tableBorders).filter(([, b]) => b)) : null, cellMargins: { top: 0, bottom: 0, left: 5.4, right: 5.4, ...pad },
      look: { firstRow: false, lastRow: false, firstCol: false, lastCol: false, bandedRows: false, bandedCols: false }
    }, out.map(r => schema.nodes.table_row.create(r.attrs, r.list.map(c => schema.nodes.table_cell.create(c.attrs, c.content)))))
  }

  // ----- nested text -----
  /** Collect a header, note, comment or text box in its own frame. */
  private openText(done: (blocks: PMNode[]) => void): void {
    const s = this.s, outer = this.frame, frame = newFrame(), comments = this.openComments
    this.frame = frame; this.openComments = new Set(); s.dest = 'body'; s.para = { style: 0, itap: 0 }; s.char = { f: -1, size: 12 }
    s.end = () => {
      if (frame.items.length || !frame.blocks.length && !frame.levels.length) this.endParagraph()
      this.closeTables(frame, 0)
      this.frame = outer; this.openComments = comments
      done(frame.blocks)
    }
  }
  private openNote(s: State): void {
    const outer = s.char
    let kind = 'footnote'
    // \ftnalt directly after \footnote makes it an endnote.
    const ahead = String.fromCharCode(...this.data.subarray(this.i, this.i + 8))
    if (/^\s*\\ftnalt/.test(ahead)) kind = 'endnote'
    this.openText(blocks => { const saved = this.s.char; this.s.char = { ...outer, vert: undefined, style: undefined }; this.addNode(schema.nodes.footnote.create({ id: null, kind, content: blocks.map(b => b.toJSON()) })); this.s.char = saved })
  }
  private openComment(): void {
    const c = { ...this.comment }; this.comment = { id: '', initials: '', author: '', ref: null, date: '' }
    const outer = this.frame
    this.openText(blocks => {
      const details = this.comment, id = details.ref ?? `rtf-c${++this.commentNo}`
      const text = blocks.map(b => b.textContent).join('\n').trim()
      const def: CommentDef = { id, author: c.author, initials: c.initials, date: details.date, text, resolved: false }
      this.comment = { id: '', initials: '', author: '', ref: null, date: '' }
      // Without a marked range the comment belongs to the word before it.
      if (!details.ref || !outer.items.some(i => i.extra.some(m => m.attrs.id === id)) && !this.placed(outer, id)) { const last = outer.items.at(-1); if (last) last.extra = [...last.extra, mark('comment', { id })]; else return }
      this.attrs.comments = [...this.attrs.comments, def]
    })
  }
  private placed(frame: Frame, id: string): boolean {
    let found = false
    for (const b of [...frame.blocks, ...frame.levels.flatMap(l => [...l.content, ...l.cells.flat(), ...l.rows.flatMap(r => r.cells.flat())])]) b.descendants(n => { if (n.marks.some(m => m.type.name === 'comment' && m.attrs.id === id)) found = true; return !found })
    return found
  }
  private openField(s: State): void {
    const frame = this.frame, field: Field = { inst: '', frame, items: frame.items.length, serial: frame.serial, block: frame.blocks.length }
    s.field = field; frame.fieldAt = frame.items.length
    s.end = () => this.closeField(field)
  }
  private closeField(f: Field): void {
    const frame = f.frame, code = f.inst.trim(), type = fieldTypeOf(code)
    if (this.frame !== frame || !code) return
    if (frame.serial !== f.serial) { if (type === 'TOC') this.toc(frame, f.block, code); return } // spans paragraphs: its text stays as text
    const items = frame.items.slice(f.items)
    if (type === 'HYPERLINK') { const link = parseHyperlink(code); if (link.href) for (const i of items) i.extra = [...i.extra, mark('link', link as unknown as Props)]; return }
    const simple = items.every(i => i.text !== undefined || ['tab', 'hard_break', 'bookmark'].includes(i.node!.type.name))
    if (!simple || ['INCLUDEPICTURE', 'EMBED', 'LINK', 'FORMTEXT'].includes(type)) return
    const result = items.map(i => i.text ?? (i.node!.type.name === 'tab' ? '\t' : i.node!.type.name === 'hard_break' ? '\n' : '')).join('')
    frame.items.splice(f.items, items.length, { node: fieldNode(code, result), char: items.find(i => i.text)?.char ?? f.char ?? this.s.char, extra: items[0]?.extra ?? NONE })
  }
  private toc(frame: Frame, from: number, code: string): void {
    if (frame.items.length) { frame.toc = { from, code }; return } // its last line has not ended yet
    const blocks = frame.blocks.slice(from)
    if (!blocks.length || !blocks.every(b => b.type.name === 'paragraph')) return
    const entries = blocks.filter(b => b.textContent.trim()).map(b => {
      const parts: string[] = ['']; let target = ''
      b.forEach(n => { if (n.type.name === 'tab') parts.push(''); else parts[parts.length - 1] += n.text ?? n.attrs.result ?? ''; const link = n.marks.find(m => m.type.name === 'link')?.attrs.href; if (link?.startsWith('#')) target = link.slice(1) })
      const page = parts.length > 1 && /^\d+$/.test(parts.at(-1)!.trim()) ? Number(parts.pop()) : null
      return { text: parts.join(' ').trim(), level: Number(/^TOC(\d)$/.exec(b.attrs.styleId)?.[1] ?? 1), target, page }
    })
    let start = from, title = ''
    if (from > 0 && frame.blocks[from - 1].attrs.styleId === 'TOCHeading') { start--; title = frame.blocks[start].textContent }
    // Text typed after the field in its last paragraph stays where it is.
    frame.blocks.splice(start, frame.blocks.length - start, schema.nodes.toc.create({ ...(/\\c\s+"/.test(code) ? { kind: 'figures', options: { label: /\\c\s+"([^"]*)"/.exec(code)![1] } } : {}), levels: Number(/"1-(\d)"/.exec(code)?.[1] ?? 3), title, entries, hyperlinks: /\\h\b/.test(code), showPageNumbers: !/\\n\b/.test(code) }))
  }

  // ----- pictures and shapes -----
  private openPict(s: State): void {
    const pict = { hex: [] as number[], high: -1, mime: '', props: {} as Props }, outer = this.pict
    const inProp = s.dest === 'capture', shape = this.shape
    this.pict = pict; s.dest = 'pict'
    s.end = () => {
      this.pict = outer
      const image = this.image(pict)
      if (!image) return
      if (inProp && shape) shape.pict = image; else if (!inProp) { if (this.frame.blank) this.frame.blank = false; else this.addNode(image) }
    }
  }
  private pictWord(name: string, n: number): void {
    const p = this.pict; if (!p) return
    if (name === 'pngblip') p.mime = 'image/png'; else if (name === 'jpegblip') p.mime = 'image/jpeg'; else if (name === 'emfblip') p.mime = 'image/emf'; else if (name === 'wmetafile') p.mime = 'image/wmf'; else if (name === 'dibitmap') p.mime = 'image/bmp'
    else if (/^pic/.test(name)) p.props[name] = n
  }
  private image(p: { hex: number[]; mime: string; props: Props }): PMNode | null {
    if (!p.hex.length || !p.mime) return null
    let bytes = new Uint8Array(p.hex)
    if (p.mime === 'image/bmp') { // a DIB has no file header
      const header = 14, info = bytes[0] | bytes[1] << 8, bits = bytes[14] | bytes[15] << 8, used = bytes[32] | bytes[33] << 8, offset = header + info + 4 * (used || (bits <= 8 ? 1 << bits : 0)), size = header + bytes.length, file = new Uint8Array(size)
      file.set([0x42, 0x4d, size & 255, size >>> 8 & 255, size >>> 16 & 255, size >>> 24, 0, 0, 0, 0, offset & 255, offset >>> 8 & 255, offset >>> 16 & 255, offset >>> 24]); file.set(bytes, header); bytes = file
    }
    const a = p.props, scaleX = (a.picscalex || 100) / 100, scaleY = (a.picscaley || 100) / 100
    const natural = pngSize(bytes), goalW = a.picwgoal || (natural ? natural.width * 15 : (a.picw ?? 0) * 0.567), goalH = a.pichgoal || (natural ? natural.height * 15 : (a.pich ?? 0) * 0.567)
    const crop = { left: a.piccropl ?? 0, right: a.piccropr ?? 0, top: a.piccropt ?? 0, bottom: a.piccropb ?? 0 }, cropped = Object.values(crop).some(v => v)
    const pct = (v: number, of: number) => of ? Math.round(v / of * 100000) / 1000 : 0
    return schema.nodes.image.create({ src: dataUrl(p.mime, bytes), alt: a['#wzDescription'] ?? '', width: goalW > 0 ? Math.max(1, (goalW - crop.left - crop.right) * scaleX / PT) : null, height: goalH > 0 ? Math.max(1, (goalH - crop.top - crop.bottom) * scaleY / PT) : null, crop: cropped ? { left: pct(crop.left, goalW), right: pct(crop.right, goalW), top: pct(crop.top, goalH), bottom: pct(crop.bottom, goalH) } : null })
  }
  private openShape(s: State): void {
    const shape = { props: new Map<string, string>(), box: {} as Props, pict: null as PMNode | null, text: null as PMNode[] | null }, outer = this.shape
    this.shape = shape; s.dest = 'capture'; s.capture = { text: '' }
    s.end = () => { this.shape = outer; this.emitShape(shape) }
  }
  private emitShape(shape: NonNullable<RtfReader['shape']>): void {
    const { props, box } = shape, width = Math.max(1, (box.right ?? 144) - (box.left ?? 0)), height = Math.max(1, (box.bottom ?? 72) - (box.top ?? 0))
    const inline = props.get('fPseudoInline') === '1'
    const place: Props = inline ? { wrap: 'inline' } : { wrap: box.behind ? 'behind' : box.wrap === 1 ? 'topBottom' : box.wrap === 2 ? 'square' : box.wrap === 4 ? 'tight' : box.wrap === 5 ? 'through' : 'inFront', position: { h: { relative: box.h ?? 'column', offset: box.left ?? 0 }, v: { relative: box.v ?? 'paragraph', offset: box.top ?? 0 }, behindText: !!box.behind } }
    const rotation = Math.round(Number(props.get('rotation') ?? 0) / 65536) || 0
    if (shape.pict) { this.addNode(shape.pict.type.create({ ...shape.pict.attrs, width, height, rotation, alt: props.get('wzDescription') ?? shape.pict.attrs.alt, ...place })); return }
    if (props.has('gtextUNICODE')) return // WordArt watermark
    const bgr = (key: string, fallback: string) => { const v = props.get(key); if (v === undefined) return fallback; const n = Number(v); return '#' + [n & 255, n >>> 8 & 255, n >>> 16 & 255].map(x => x.toString(16).padStart(2, '0')).join('') }
    const type = Number(props.get('shapeType') ?? 0)
    const kind = ({ 1: 'rect', 2: 'roundRect', 3: 'ellipse', 5: 'triangle', 20: 'line', 32: props.get('lineEndArrowhead') ? 'arrow' : 'line', 202: 'textBox' } as Record<number, string>)[type] ?? (shape.text ? 'textBox' : 'rect')
    if (!shape.text && !type) return
    const attrs = { kind, width, height, rotation, fill: props.get('fFilled') === '0' || kind === 'line' || kind === 'arrow' ? 'none' : bgr('fillColor', '#ffffff'), stroke: props.get('fLine') === '0' ? 'none' : bgr('lineColor', '#000000'), strokeWidth: Number(props.get('lineWidth') ?? 9525) / 12700, ...place }
    this.emitBox(shape.text ?? [], attrs)
    // The picture that follows only keeps the shape's place in the line.
    this.frame.blank = inline
  }
  private emitBox(blocks: PMNode[], attrs: Props): void {
    const lines: string[] = [], pictures: PMNode[] = []
    const visit = (n: PMNode) => {
      if (!n.isTextblock) { n.forEach(visit); return }
      let line = ''
      n.forEach(c => { if (c.type.name === 'image') pictures.push(c); else line += c.text ?? (c.type.name === 'tab' ? '\t' : c.type.name === 'hard_break' ? '\n' : c.attrs.result ?? '') })
      lines.push(line)
    }
    blocks.forEach(visit)
    this.addNode(schema.nodes.shape.create({ kind: 'textBox', fill: '#ffffff', stroke: '#000000', ...attrs, text: lines.join('\n') }))
    // Pictures inside a text box have no home in a shape: keep them next to it.
    pictures.forEach(p => this.addNode(p))
  }

  // ----- equations -----
  private openMath(name: string, s: State): void {
    if (s.dest === 'math') { this.mathWord(name, s); return }
    const root: X = { name: name.slice(1), attrs: {}, children: [], text: '' }
    s.dest = 'math'; s.math = root
    s.end = () => { const latex = ommlToLatex(root).trim(); if (latex) this.addNode(schema.nodes.equation.create({ latex, display: root.name === 'oMathPara' })) }
  }
  private mathWord(name: string, s: State): boolean {
    if (!/^m[a-zA-Z]/.test(name) || name === 'mac' || name === 'min' || name === 'mo') return !['par', 'tab'].includes(name) && !this.passThrough(name, s)
    if (!s.fresh) { if (name === 'mnor' && s.math?.name === 'r') s.math.children.unshift({ name: 'rPr', attrs: {}, text: '', children: [{ name: 'nor', attrs: {}, children: [], text: '' }] }); return true }
    const x: X = { name: name.slice(1), attrs: {}, children: [], text: '' }
    s.math?.children.push(x); s.math = x
    return true
  }
  /** Character formatting inside equations still decides the code page of its bytes. */
  private passThrough(name: string, s: State): boolean { if (name === 'f' || name === 'fcs' || name === 'rtlch' || name === 'ltrch' || name === 'uc') return false; if (CHARS[name]) this.mathText(CHARS[name]); void s; return false }
  private mathText(value: string): void {
    const x = this.s.math; if (!x) return
    const parent = this.stack.findLast(p => p.math && p.math !== x)?.math
    if (parent?.name.endsWith('Pr')) x.attrs.val = (x.attrs.val ?? '') + value.trim()
    else if (x.name === 'r') { const t = x.children.at(-1); if (t?.name === 't') t.children[0].text += value; else x.children.push({ name: 't', attrs: {}, text: '', children: [{ name: '#text', attrs: {}, children: [], text: value }] }) }
  }
  private authorsTable(c: { text: string }): void { const s = this.s; s.end = () => { this.authors = c.text.split(';').map(a => a.trim()) } }
}
const NONE: Mark[] = []
/** Destinations read here although they are marked ignorable. */
const STARRED = new Set(['listtable', 'listoverridetable', 'revtbl', 'cs', 'ts', 'ds', 'shppict', 'shpinst', 'shpgrp', 'fldinst', 'bkmkstart', 'bkmkend', 'atrfstart', 'atrfend', 'atnid', 'atnauthor', 'annotation', 'atnref', 'atndate', 'nesttableprops', 'pn', 'picprop', 'ud', 'moMath', 'moMathPara', 'mmath', 'pict', 'footnote', 'field'])
function pngSize(b: Uint8Array): { width: number; height: number } | null {
  return b[0] === 0x89 && b[1] === 0x50 && b.length > 24 ? { width: b[16] * 16777216 + (b[17] << 16 | b[18] << 8 | b[19]), height: b[20] * 16777216 + (b[21] << 16 | b[22] << 8 | b[23]) } : null
}

export const isRtf = (bytes: Uint8Array): boolean => { let i = 0; while (i < 16 && (bytes[i] === 0xef || bytes[i] === 0xbb || bytes[i] === 0xbf || bytes[i] === 32 || bytes[i] === 10 || bytes[i] === 13)) i++; return bytes[i] === 0x7b && bytes[i + 1] === 0x5c && bytes[i + 2] === 0x72 && bytes[i + 3] === 0x74 }
export function importRtf(bytes: Uint8Array): PMNode {
  if (!isRtf(bytes)) throw new Error('This file is not a Rich Text document.')
  return new RtfReader(bytes).read()
}
/** Used by paste: RTF as a string of bytes or text. `openEnd`: the last paragraph has no paragraph mark. */
export function importRtfText(rtf: string): { doc: PMNode; openEnd: boolean } {
  const bytes = new Uint8Array(rtf.length)
  for (let i = 0; i < rtf.length; i++) bytes[i] = rtf.charCodeAt(i) & 255
  const reader = new RtfReader(bytes), doc = reader.read()
  return { doc, openEnd: reader.openEnd }
}
