/**
 * Quill document schema (ProseMirror). Word-faithful, flat structure:
 *
 *   doc(attrs: styles, numbering, comments, settings, metadata)
 *     section+ (page size, margins, columns, headers/footers)   — a Word section
 *       block+  = paragraph | table | page_break | horizontal_rule | toc
 *
 * - Headings are paragraphs with styleId 'Heading1'..'Heading9' (like Word), not separate nodes.
 * - Lists are paragraph attrs numId/numLevel (see numbering.ts), not nested list nodes.
 * - Paragraph attrs and formatting marks are DIRECT formatting; `null` = inherit from style.
 * - Lengths in points (see units.ts). EXCEPTION: table_cell.colwidth is CSS px at zoom 1
 *   because prosemirror-tables' column resizing reads and writes it.
 * - Every attr value must be JSON-serialisable; never mutate attrs objects in place.
 *
 * toDOM/parseDOM here are the canonical HTML mapping used for clipboard and HTML import/export.
 * The editor may override rendering with node views and decorations.
 */
import { Schema, type DOMOutputSpec, type Mark, type Node as PMNode, type NodeSpec, type MarkSpec, type TagParseRule } from 'prosemirror-model'
import { fontStack } from './styles'
import { controlText } from './controls'

// ----- attribute types (exported for commands, IO, tools) -----
export interface Margins { top: number; right: number; bottom: number; left: number; header: number; footer: number; gutter: number }
export type BlockJSON = Record<string, unknown>
/** Header/footer variants of a section. `undefined` key = inherit from the previous section (Word "Link to Previous"). */
export interface HeaderFooterSet { default?: BlockJSON[]; first?: BlockJSON[]; even?: BlockJSON[] }
export interface SectionAttrs {
  id: string
  pageWidth: number
  pageHeight: number
  orientation: 'portrait' | 'landscape'
  margins: Margins
  /**
   * Text columns. equalWidth (default true) uses count/space; otherwise `cols` gives each column width and the
   * space after it (points), Word w:cols/w:col.
   */
  columns: ColumnsDef
  /** How this section starts relative to the previous one. */
  breakType: 'nextPage' | 'continuous' | 'evenPage' | 'oddPage'
  /** Different first page header/footer. */
  titlePage: boolean
  headers: HeaderFooterSet
  footers: HeaderFooterSet
  pageNumberStart: number | null
  pageNumberFormat: 'decimal' | 'lowerRoman' | 'upperRoman' | 'lowerLetter' | 'upperLetter'
  vAlign: 'top' | 'center' | 'bottom' | 'both'
  /** Line numbering in the margin (Word w:lnNumType), or null when off. */
  lineNumbers: LineNumbering | null
  /** Page border (Word w:pgBorders), or null when off. */
  pageBorders: PageBorders | null
}
export interface PageBorderSide { style: string; width: number; color: string; space: number }
export interface PageBorders { offsetFrom: 'page' | 'text'; display: 'allPages' | 'firstPage' | 'notFirstPage'; top?: PageBorderSide | null; right?: PageBorderSide | null; bottom?: PageBorderSide | null; left?: PageBorderSide | null; /** Word's Shadow setting. */ shadow?: boolean }
/** Picture/shape appearance. Every key optional; percentages are 0-200 with 100 = unchanged. Colours #rrggbb, lengths in points. */
export interface ObjectEffects {
  brightness?: number; contrast?: number; saturation?: number; grayscale?: boolean; sepia?: boolean
  /** 0-1 */
  opacity?: number
  cornerRadius?: number; softEdges?: number
  shadow?: { x: number; y: number; blur: number; color: string; opacity: number } | null
  glow?: { radius: number; color: string } | null
  reflection?: boolean
  gradient?: { from: string; to: string; angle: number } | null
  flipH?: boolean; flipV?: boolean
  /** Duotone recolour of a picture: shadows take `dark`, highlights take `light`. */
  recolor?: { dark: string; light: string } | null
  /** Picture cropped to a shape (a shape kind, see shapeGeometry.ts). */
  shape?: string | null
}
/** Shape details beyond fill/stroke: line dash and arrowheads, geometry adjustments, text margins, preserved custom path. */
export interface ShapeOptions {
  dash?: 'solid' | 'dot' | 'dash' | 'dashDot' | 'longDash' | 'longDashDot'
  headEnd?: ArrowEnd; tailEnd?: ArrowEnd
  /** DrawingML adjust values by guide name (adj, adj1 ...), in 1/100000 units. */
  adjust?: Record<string, number>
  /** Text insets in points. */
  margins?: { top: number; right: number; bottom: number; left: number }
  /** Unknown Word preset name, or custom geometry (path in 0..w / 0..h units), preserved from an imported file. */
  preset?: string
  path?: { w: number; h: number; d: string }[]
}
export type ArrowEnd = 'none' | 'triangle' | 'stealth' | 'arrow' | 'diamond' | 'oval'
/** Chart appearance beyond the basic type (Word chart elements). Missing keys use the defaults of the chart type. */
export interface ChartOptions {
  grouping?: 'clustered' | 'stacked' | 'percentStacked'
  /** Series colours in order (repeated); defaults to the theme accents. */
  colors?: string[]
  legendPosition?: 'right' | 'bottom' | 'top' | 'left'
  xTitle?: string; yTitle?: string; y2Title?: string
  gridlines?: { major?: boolean; vertical?: boolean }
  dataLabels?: 'none' | 'value' | 'percent' | 'category'
  /** Excel number format for the value axis and labels. */
  numberFormat?: string
  /** 100 = full pie; doughnut hole size in percent. */
  holeSize?: number
  gapWidth?: number; overlap?: number
  yMin?: number | null; yMax?: number | null
  markers?: boolean; smooth?: boolean
  /** Per-series overrides (same order as series). */
  seriesOptions?: { type?: 'column' | 'line' | 'area' | null; secondary?: boolean; color?: string | null; trendline?: boolean }[]
}
/** Text formatting of a shape / WordArt. */
export interface ShapeTextStyle { font?: string; size?: number; color?: string; bold?: boolean; italic?: boolean; align?: 'left' | 'center' | 'right'; vAlign?: 'top' | 'center' | 'bottom'; outline?: string | null; gradient?: { from: string; to: string; angle: number } | null; warp?: string | null }
/** A bibliography source (Word b:Source). `type` uses Word's SourceType names (Book, JournalArticle, InternetSite, ...). */
export interface BibSource { tag: string; type: string; authors: { first?: string; middle?: string; last: string }[]; corporateAuthor?: string; title: string; year?: string; fields: Record<string, string> }
export interface DocTheme { name: string; colors: { dark1: string; light1: string; dark2: string; light2: string; accent1: string; accent2: string; accent3: string; accent4: string; accent5: string; accent6: string; hyperlink: string; followedHyperlink: string }; fonts: { heading: string; body: string } }
/** Restrict Editing (Word w:documentProtection). hash/salt are optional: absent = no password. */
export interface DocProtection { mode: 'readOnly' | 'comments' | 'trackedChanges' | 'forms'; algorithm?: string; hash?: string; salt?: string; spinCount?: number }
export interface ColumnsDef { count: number; space: number; separator: boolean; equalWidth?: boolean; cols?: { width: number; space: number }[] | null }
export interface LineNumbering { countBy: number; start: number; distance: number; restart: 'continuous' | 'newPage' | 'newSection' }
/** Tracked change on a block (paragraph mark, table row) rather than on text. */
export interface BlockRevision { type: 'insert' | 'delete'; id: string; author: string; date: string }
/** Tracked paragraph-property change: `before` holds the paragraph attrs (excluding id/revisions) prior to the change. */
export interface ParaPropRevision { id: string; author: string; date: string; before: Record<string, unknown> }
/**
 * Absolute anchor of a floating object (Word wp:positionH/positionV). Offsets in points relative to `relative`.
 * When null, a floating object is placed by `align` beside the anchor paragraph.
 */
export interface ObjectPosition {
  h: { relative: 'page' | 'margin' | 'column' | 'character'; offset: number; align?: 'left' | 'center' | 'right' | null }
  v: { relative: 'page' | 'margin' | 'paragraph' | 'line'; offset: number; align?: 'top' | 'center' | 'bottom' | null }
  behindText?: boolean
  /** Stacking order among floating objects of the same layer (0 = document order; Word relativeHeight). */
  z?: number
  /** Preserved Word wrap polygon for tight/through wrapping (wp:wrapPolygon), points relative to the object. */
  wrapPolygon?: { edited?: string; points: { kind: 'start' | 'lineTo'; x: number; y: number }[] }
}
/** Distance from surrounding text for wrapped objects, points. */
export interface WrapDistance { top: number; right: number; bottom: number; left: number }
export interface TabStop { pos: number; align: 'left' | 'center' | 'right' | 'decimal' | 'bar' | 'clear'; leader: 'none' | 'dot' | 'hyphen' | 'underscore' | 'middleDot' }
export interface CommentDef { id: string; author: string; initials?: string; date: string; text: string; parentId?: string | null; resolved: boolean }
export interface Watermark { text: string; color: string; layout: 'diagonal' | 'horizontal'; opacity: number; font: string }
export interface DocSettings {
  trackChanges: boolean; defaultTabStop: number; evenAndOddHeaders: boolean; language: string
  /** Page background colour (#rrggbb) or null for white. */
  pageColor?: string | null
  /** Text watermark drawn behind page content, or null. */
  watermark?: Watermark | null
  /** Citations: sources used in this document and the citation style id ('apa' | 'mla' | 'chicago' | 'ieee' | ...). */
  bibliography?: { style: string; sources: BibSource[] } | null
  theme?: DocTheme | null
  protection?: DocProtection | null
  /** Word's Mark as Final (docProps/custom.xml _MarkAsFinal). */
  markedFinal?: boolean
  /** Word's Always Open Read-Only (w:writeProtection w:recommended). */
  readOnlyRecommended?: boolean
  autoHyphenation?: boolean
}
export interface DocMetadata { title: string; subject: string; author: string; keywords: string; description: string; created: string; modified: string; lastModifiedBy: string; revision: number }

const paragraphAttrs = {
  id: { default: null },
  styleId: { default: 'Normal' },
  align: { default: null },
  indentLeft: { default: null },
  indentRight: { default: null },
  indentFirstLine: { default: null },
  spaceBefore: { default: null },
  spaceAfter: { default: null },
  lineSpacing: { default: null },
  lineRule: { default: null },
  keepNext: { default: null },
  keepLines: { default: null },
  pageBreakBefore: { default: null },
  widowControl: { default: null },
  outlineLevel: { default: null },
  contextualSpacing: { default: null },
  numId: { default: null },
  numLevel: { default: 0 },
  tabs: { default: null },
  shading: { default: null },
  borders: { default: null },
  direction: { default: null },
  /** { lines: number, type: 'drop' | 'margin' } */
  dropCap: { default: null },
  /** Exclude this paragraph from section line numbering (Word w:suppressLineNumbers). */
  suppressLineNumbers: { default: null },
  /** BlockRevision for the paragraph mark (tracked split/merge/insert/delete of whole paragraphs). */
  markRevision: { default: null },
  /** ParaPropRevision: tracked change of paragraph formatting/style. */
  propRevision: { default: null }
} as const
export type ParagraphAttrName = keyof typeof paragraphAttrs
export const PARAGRAPH_ATTRS = Object.keys(paragraphAttrs) as ParagraphAttrName[]

function paragraphStyle(attrs: Record<string, unknown>): string {
  const s: string[] = []
  if (attrs.align) s.push(`text-align:${attrs.align}`)
  const n = (k: string) => typeof attrs[k] === 'number' ? attrs[k] as number : null
  if (n('indentLeft') !== null) s.push(`margin-left:${n('indentLeft')}pt`)
  if (n('indentRight') !== null) s.push(`margin-right:${n('indentRight')}pt`)
  if (n('indentFirstLine') !== null) s.push(`text-indent:${n('indentFirstLine')}pt`)
  if (n('spaceBefore') !== null) s.push(`margin-top:${n('spaceBefore')}pt`)
  if (n('spaceAfter') !== null) s.push(`margin-bottom:${n('spaceAfter')}pt`)
  if (n('lineSpacing') !== null) s.push(`line-height:${attrs.lineRule === 'exact' || attrs.lineRule === 'atLeast' ? `${n('lineSpacing')}pt` : n('lineSpacing')}`)
  if (typeof attrs.shading === 'string') s.push(`background-color:${attrs.shading}`)
  if (attrs.direction === 'rtl') s.push('direction:rtl')
  return s.join(';')
}
const pt = (v: string | undefined): number | null => {
  if (!v) return null
  const m = /^(-?[\d.]+)(pt|px|in|cm|mm|em)?$/.exec(v.trim())
  if (!m) return null
  const x = Number(m[1]), unit = m[2] ?? 'px'
  return unit === 'pt' ? x : unit === 'px' ? x * 0.75 : unit === 'in' ? x * 72 : unit === 'cm' ? x * 72 / 2.54 : unit === 'mm' ? x * 72 / 25.4 : x * 12
}
function parseParagraph(el: El, styleId: string): Record<string, unknown> {
  const st = el.style
  const align = st.textAlign || el.getAttribute('align')
  return {
    id: el.getAttribute('data-id') || null,
    styleId: el.getAttribute('data-style') || styleId,
    align: align === 'center' || align === 'right' || align === 'justify' ? align : align === 'left' || align === 'start' ? 'left' : null,
    indentLeft: pt(st.marginLeft), indentRight: pt(st.marginRight), indentFirstLine: pt(st.textIndent),
    spaceBefore: pt(st.marginTop), spaceAfter: pt(st.marginBottom),
    numId: el.getAttribute('data-num-id') || null, numLevel: Number(el.getAttribute('data-num-level') ?? 0) || 0,
    direction: st.direction === 'rtl' || el.getAttribute('dir') === 'rtl' ? 'rtl' : null
  }
}

/** Minimal DOM element shape used by parse rules (core stays free of the DOM lib). */
interface El { getAttribute(name: string): string | null; style: Record<string, string>; tagName: string; parentElement: El | null; classList: { contains(c: string): boolean }; textContent: string | null }

const headingRules: TagParseRule[] = [1, 2, 3, 4, 5, 6].map(level => ({ tag: `h${level}`, getAttrs: el => parseParagraph(el as unknown as El, `Heading${level}`) }))

const nodes: Record<string, NodeSpec> = {
  doc: {
    content: 'section+',
    attrs: { styles: { default: null }, numbering: { default: null }, comments: { default: [] }, settings: { default: null }, metadata: { default: null } }
  },
  section: {
    content: 'block+',
    isolating: true,
    attrs: {
      id: { default: null }, pageWidth: { default: 612 }, pageHeight: { default: 792 }, orientation: { default: 'portrait' },
      margins: { default: { top: 72, right: 72, bottom: 72, left: 72, header: 36, footer: 36, gutter: 0 } },
      columns: { default: { count: 1, space: 36, separator: false } }, breakType: { default: 'nextPage' }, titlePage: { default: false },
      headers: { default: {} }, footers: { default: {} }, pageNumberStart: { default: null }, pageNumberFormat: { default: 'decimal' }, vAlign: { default: 'top' },
      lineNumbers: { default: null }, pageBorders: { default: null }
    },
    parseDOM: [{ tag: 'section[data-section]', getAttrs: el => { try { return JSON.parse((el as unknown as El).getAttribute('data-section') || '{}') } catch { return {} } } }],
    toDOM: node => ['section', { 'data-section': JSON.stringify({ ...node.attrs, headers: {}, footers: {} }), class: 'q-section' }, 0]
  },
  paragraph: {
    group: 'block',
    content: 'inline*',
    attrs: paragraphAttrs,
    parseDOM: [{ tag: 'p', getAttrs: el => parseParagraph(el as unknown as El, 'Normal') }, ...headingRules,
      { tag: 'blockquote', getAttrs: el => parseParagraph(el as unknown as El, 'Quote') }, { tag: 'pre', preserveWhitespace: 'full', getAttrs: el => parseParagraph(el as unknown as El, 'NoSpacing') },
      { tag: 'li', getAttrs: el => ({ ...parseParagraph(el as unknown as El, 'ListParagraph'), numId: (el as unknown as El).parentElement?.tagName === 'OL' ? 'decimal' : 'bullet', numLevel: Math.max(0, listDepth(el as unknown as El) - 1) }) }],
    toDOM: node => {
      const level = /^Heading([1-6])$/.exec(node.attrs.styleId)?.[1]
      const attrs: Record<string, string> = { 'data-style': node.attrs.styleId }
      const style = paragraphStyle(node.attrs); if (style) attrs.style = style
      if (node.attrs.id) attrs['data-id'] = node.attrs.id
      if (node.attrs.numId) { attrs['data-num-id'] = node.attrs.numId; attrs['data-num-level'] = String(node.attrs.numLevel) }
      return [level ? `h${level}` : 'p', attrs, 0]
    }
  },
  table: {
    group: 'block',
    content: 'table_row+',
    tableRole: 'table',
    isolating: true,
    attrs: {
      id: { default: null }, styleId: { default: 'TableGrid' }, width: { default: null }, widthType: { default: 'auto' }, align: { default: 'left' }, indent: { default: 0 },
      layout: { default: 'autofit' }, borders: { default: null }, cellMargins: { default: null },
      look: { default: { firstRow: true, lastRow: false, firstCol: true, lastCol: false, bandedRows: true, bandedCols: false } }
    },
    parseDOM: [{ tag: 'table', getAttrs: el => ({ id: (el as unknown as El).getAttribute('data-id') || null, styleId: (el as unknown as El).getAttribute('data-style') || 'TableGrid' }) }],
    toDOM: node => ['table', { 'data-style': node.attrs.styleId, ...(node.attrs.id ? { 'data-id': node.attrs.id } : {}), class: 'q-table' }, ['tbody', 0]]
  },
  table_row: {
    content: 'table_cell*',
    tableRole: 'row',
    /** revision: BlockRevision for tracked row insertion/deletion. */
    attrs: { height: { default: null }, heightRule: { default: 'auto' }, header: { default: false }, cantSplit: { default: false }, revision: { default: null } },
    parseDOM: [{ tag: 'tr', getAttrs: el => ({ header: (el as unknown as El).parentElement?.tagName === 'THEAD' }) }],
    toDOM: node => ['tr', node.attrs.height ? { style: `height:${node.attrs.height}pt` } : {}, 0]
  },
  table_cell: {
    content: 'block+',
    tableRole: 'cell',
    isolating: true,
    attrs: {
      colspan: { default: 1 }, rowspan: { default: 1 }, colwidth: { default: null }, background: { default: null }, vAlign: { default: 'top' },
      borders: { default: null }, padding: { default: null }, textDirection: { default: null }
    },
    parseDOM: [{ tag: 'td', getAttrs: cellAttrs }, { tag: 'th', getAttrs: cellAttrs }],
    toDOM: node => {
      const a: Record<string, string> = {}
      if (node.attrs.colspan !== 1) a.colspan = String(node.attrs.colspan)
      if (node.attrs.rowspan !== 1) a.rowspan = String(node.attrs.rowspan)
      if (node.attrs.colwidth) a['data-colwidth'] = (node.attrs.colwidth as number[]).join(',')
      const style = [node.attrs.background ? `background-color:${node.attrs.background}` : '', node.attrs.vAlign !== 'top' ? `vertical-align:${node.attrs.vAlign === 'center' ? 'middle' : node.attrs.vAlign}` : ''].filter(Boolean).join(';')
      if (style) a.style = style
      return ['td', a, 0]
    }
  },
  page_break: {
    group: 'block', atom: true, selectable: true,
    /** revision: BlockRevision for a tracked insertion/deletion. */
    attrs: { revision: { default: null } },
    parseDOM: [{ tag: 'div.q-page-break' }, { tag: 'hr.q-page-break' }],
    toDOM: () => ['div', { class: 'q-page-break', style: 'break-after:page' }]
  },
  horizontal_rule: {
    group: 'block', atom: true, selectable: true,
    attrs: { revision: { default: null } },
    parseDOM: [{ tag: 'hr' }],
    toDOM: () => ['hr']
  },
  toc: {
    group: 'block', atom: true, selectable: true, draggable: false,
    /** entries: { text, level (1-9), target (paragraph id), page (number|null) }[] — refreshed by updateToc. */
    /**
     * kind: 'toc' | 'figures' (options.label = caption label) | 'index' (options.columns, from XE fields) | 'bibliography'.
     * Entries of generated lists may carry `runs` ({ text, italic?, bold?, link? }[]) and `pages` (string) besides text/level/target/page.
     */
    attrs: { id: { default: null }, kind: { default: 'toc' }, options: { default: null }, levels: { default: 3 }, title: { default: 'Contents' }, entries: { default: [] }, hyperlinks: { default: true }, showPageNumbers: { default: true }, leader: { default: 'dot' } },
    parseDOM: [{ tag: 'nav.q-toc', getAttrs: el => { try { return JSON.parse((el as unknown as El).getAttribute('data-toc') || '{}') } catch { return {} } } }],
    toDOM: node => {
      const entries = (node.attrs.entries as { text: string; level: number; page?: number | null; pages?: string; runs?: { text: string; italic?: boolean; bold?: boolean }[] }[]).map(e => ['p', { style: `margin-left:${(e.level - 1) * 12}pt` }, ...(e.runs?.length ? e.runs : [{ text: e.text, italic: false, bold: false }]).map(r => r.italic ? ['em', r.text] : r.bold ? ['strong', r.text] : ['span', r.text]), ...(e.runs?.some(r => r.text === '\t') && node.attrs.kind === 'index' || node.attrs.kind === 'bibliography' ? [] : node.attrs.kind === 'index' ? (e.pages ? [`\t${e.pages}`] : []) : node.attrs.showPageNumbers !== false && e.page ? [`\t${e.page}`] : [])] as DOMOutputSpec)
      return ['nav', { class: 'q-toc', 'data-toc': JSON.stringify(node.attrs) }, ['p', { class: 'q-toc-title' }, node.attrs.title ?? ''], ...entries]
    }
  },
  text: { group: 'inline' },
  hard_break: {
    inline: true, group: 'inline', selectable: false,
    /** 'line' = Shift+Enter; 'column' = column break. */
    attrs: { type: { default: 'line' } },
    parseDOM: [{ tag: 'br', getAttrs: el => ({ type: (el as unknown as El).getAttribute('data-type') === 'column' ? 'column' : 'line' }) }],
    toDOM: node => ['br', node.attrs.type === 'line' ? {} : { 'data-type': node.attrs.type }]
  },
  tab: {
    inline: true, group: 'inline', atom: true, selectable: false,
    parseDOM: [{ tag: 'span.q-tab' }],
    toDOM: () => ['span', { class: 'q-tab' }, '\t']
  },
  image: {
    inline: true, group: 'inline', atom: true, draggable: true,
    /**
     * src: data: URL (images are embedded). width/height in points.
     * wrap 'inline' flows with text; other values float (approximated with CSS float/positioning).
     */
    attrs: { id: { default: null }, src: { default: '' }, alt: { default: '' }, title: { default: '' }, width: { default: null }, height: { default: null }, wrap: { default: 'inline' }, align: { default: null }, rotation: { default: 0 }, border: { default: null }, crop: { default: null }, position: { default: null }, distance: { default: null }, /** ObjectEffects | null */ effects: { default: null }, /** Re-editable origin of a generated picture, e.g. { kind: 'diagram' | 'icon', ... } */ source: { default: null } },
    parseDOM: [{ tag: 'img[src]', getAttrs: el => { const e = el as unknown as El; return { src: e.getAttribute('src') ?? '', alt: e.getAttribute('alt') ?? '', title: e.getAttribute('title') ?? '', width: pt(e.style.width) ?? (e.getAttribute('width') ? Number(e.getAttribute('width')) * 0.75 : null), height: pt(e.style.height) ?? (e.getAttribute('height') ? Number(e.getAttribute('height')) * 0.75 : null) } } }],
    toDOM: node => ['img', { src: node.attrs.src, alt: node.attrs.alt, title: node.attrs.title || null, style: [node.attrs.width ? `width:${node.attrs.width}pt` : '', node.attrs.height ? `height:${node.attrs.height}pt` : ''].filter(Boolean).join(';') || null }]
  },
  shape: {
    inline: true, group: 'inline', atom: true, draggable: true,
    /** kind: a DrawingML preset name (see shapeGeometry.ts) or textBox | arrow. Sizes in points. */
    attrs: { id: { default: null }, kind: { default: 'rect' }, width: { default: 144 }, height: { default: 72 }, fill: { default: '#156082' }, stroke: { default: '#0e2841' }, strokeWidth: { default: 1 }, text: { default: '' }, wrap: { default: 'inline' }, align: { default: null }, rotation: { default: 0 }, position: { default: null }, distance: { default: null }, /** ObjectEffects | null */ effects: { default: null }, /** ShapeTextStyle | null */ textStyle: { default: null }, /** ShapeOptions | null */ options: { default: null } },
    parseDOM: [{ tag: 'span.q-shape', getAttrs: el => { try { return JSON.parse((el as unknown as El).getAttribute('data-shape') || '{}') } catch { return {} } } }],
    toDOM: node => ['span', { class: 'q-shape', 'data-shape': JSON.stringify(node.attrs) }, node.attrs.text]
  },
  chart: {
    inline: true, group: 'inline', atom: true, draggable: true,
    /** chartType: column | bar | line | pie | doughnut | area | scatter. series: { name, values: number[] }[]. Sizes in points. */
    attrs: { id: { default: null }, chartType: { default: 'column' }, title: { default: '' }, categories: { default: [] }, series: { default: [] }, width: { default: 360 }, height: { default: 216 }, legend: { default: true }, /** ChartOptions | null */ options: { default: null } },
    parseDOM: [{ tag: 'span.q-chart', getAttrs: el => { try { return JSON.parse((el as unknown as El).getAttribute('data-chart') || '{}') } catch { return {} } } }],
    toDOM: node => ['span', { class: 'q-chart', 'data-chart': JSON.stringify(node.attrs) }, node.attrs.title || 'Chart']
  },
  footnote: {
    inline: true, group: 'inline', atom: true, selectable: true,
    /** content: BlockJSON[] (paragraphs) — the note body. Numbers are computed from document order per kind. */
    attrs: { id: { default: null }, kind: { default: 'footnote' }, content: { default: [] } },
    parseDOM: [{ tag: 'sup.q-note', getAttrs: el => { try { return JSON.parse((el as unknown as El).getAttribute('data-note') || '{}') } catch { return {} } } }],
    toDOM: node => ['sup', { class: 'q-note', 'data-note': JSON.stringify(node.attrs) }, '*']
  },
  field: {
    inline: true, group: 'inline', atom: true, selectable: true,
    /**
     * fieldType: PAGE | NUMPAGES | SECTIONPAGES | DATE | TIME | AUTHOR | TITLE | FILENAME | REF | PAGEREF | SEQ | NUMWORDS | OTHER.
     * Also CITATION, XE (index entry), MERGEFIELD, FORMULA (table formula); raw Word field code in `instruction`.
     * instruction: raw Word field code (e.g. 'DATE \\@ "MMMM d, yyyy"'); result: last computed display text.
     */
    attrs: { fieldType: { default: 'OTHER' }, instruction: { default: '' }, format: { default: null }, result: { default: '' } },
    parseDOM: [{ tag: 'span.q-field', getAttrs: el => ({ fieldType: (el as unknown as El).getAttribute('data-field') || 'OTHER', instruction: (el as unknown as El).getAttribute('data-instruction') || '', format: (el as unknown as El).getAttribute('data-format') || null, result: el.textContent ?? '' }) }],
    toDOM: node => ['span', { class: 'q-field', 'data-field': node.attrs.fieldType, 'data-instruction': node.attrs.instruction, ...(node.attrs.format ? { 'data-format': node.attrs.format } : {}) }, node.attrs.result || ' ']
  },
  bookmark: {
    inline: true, group: 'inline', atom: true, selectable: false,
    /**
     * kind: 'point' (collapsed) or 'start'/'end' pair delimiting a range with the same name (Word bookmarkStart/End).
     * REF fields show the text between start and end.
     */
    attrs: { name: { default: '' }, kind: { default: 'point' } },
    parseDOM: [{ tag: 'a[data-bookmark]', getAttrs: el => ({ name: (el as unknown as El).getAttribute('data-bookmark'), kind: (el as unknown as El).getAttribute('data-kind') || 'point' }) }],
    toDOM: node => ['a', { 'data-bookmark': node.attrs.name, 'data-kind': node.attrs.kind, ...(node.attrs.kind === 'end' ? {} : { id: node.attrs.name }), class: 'q-bookmark' }]
  },
  /**
   * Content control / form field (Word run-level w:sdt).
   * controlType: text | checkbox | dropdown | combo | date. value: text, chosen item value or ISO date; checked for checkboxes.
   */
  content_control: {
    inline: true, group: 'inline', atom: true, selectable: true,
    attrs: { id: { default: null }, controlType: { default: 'text' }, title: { default: '' }, tag: { default: '' }, placeholder: { default: '' }, value: { default: '' }, checked: { default: false }, items: { default: [] }, dateFormat: { default: null }, multiLine: { default: false }, locked: { default: false }, /** Contents cannot be edited (`locked` = the control cannot be deleted). */ contentLocked: { default: false } },
    parseDOM: [{ tag: 'span.q-control', getAttrs: el => { try { return JSON.parse((el as unknown as El).getAttribute('data-control') || '{}') } catch { return {} } } }],
    toDOM: node => {
      const a = node.attrs
      return ['span', { class: 'q-control', 'data-control': JSON.stringify(a) }, controlText(a) || a.placeholder || ' ']
    }
  },
  equation: {
    inline: true, group: 'inline', atom: true, selectable: true,
    /** latex source; display = own line (Word "display" math). */
    attrs: { latex: { default: '' }, display: { default: false } },
    parseDOM: [{ tag: 'span.q-equation', getAttrs: el => ({ latex: (el as unknown as El).getAttribute('data-latex') ?? el.textContent ?? '', display: (el as unknown as El).getAttribute('data-display') === 'true' }) }],
    toDOM: node => ['span', { class: 'q-equation', 'data-latex': node.attrs.latex, 'data-display': String(node.attrs.display) }, node.attrs.latex]
  }
}

function listDepth(el: El): number { let d = 0; for (let p: El | null = el; p; p = p.parentElement) if (p.tagName === 'OL' || p.tagName === 'UL') d++; return d }
function cellAttrs(dom: unknown): Record<string, unknown> {
  const el = dom as El
  const widths = el.getAttribute('data-colwidth')
  const colwidth = widths && /^\d+(,\d+)*$/.test(widths) ? widths.split(',').map(Number) : null
  return { colspan: Number(el.getAttribute('colspan') || 1), rowspan: Number(el.getAttribute('rowspan') || 1), colwidth, background: el.style.backgroundColor || null }
}

const span = (style: string): DOMOutputSpec => ['span', { style }, 0]
const marks: Record<string, MarkSpec> = {
  /** Annotation and revision marks first so they wrap formatting marks in the DOM. */
  link: {
    attrs: { href: { default: '' }, title: { default: null } },
    inclusive: false,
    parseDOM: [{ tag: 'a[href]', getAttrs: el => ({ href: (el as unknown as El).getAttribute('href'), title: (el as unknown as El).getAttribute('title') }) }],
    toDOM: mark => ['a', { href: mark.attrs.href, title: mark.attrs.title }, 0]
  },
  comment: {
    attrs: { id: { default: '' } },
    inclusive: false,
    excludes: '',
    parseDOM: [{ tag: 'span[data-comment]', getAttrs: el => ({ id: (el as unknown as El).getAttribute('data-comment') }) }],
    toDOM: mark => ['span', { 'data-comment': mark.attrs.id, class: 'q-comment' }, 0]
  },
  insertion: {
    attrs: { id: { default: '' }, author: { default: '' }, date: { default: '' } },
    inclusive: false,
    excludes: 'deletion',
    parseDOM: [{ tag: 'ins', getAttrs: el => ({ id: (el as unknown as El).getAttribute('data-id') ?? '', author: (el as unknown as El).getAttribute('data-author') ?? '', date: (el as unknown as El).getAttribute('datetime') ?? '' }) }],
    toDOM: mark => ['ins', { 'data-id': mark.attrs.id, 'data-author': mark.attrs.author, datetime: mark.attrs.date, class: 'q-ins' }, 0]
  },
  deletion: {
    attrs: { id: { default: '' }, author: { default: '' }, date: { default: '' } },
    inclusive: false,
    excludes: 'insertion',
    parseDOM: [{ tag: 'del', getAttrs: el => ({ id: (el as unknown as El).getAttribute('data-id') ?? '', author: (el as unknown as El).getAttribute('data-author') ?? '', date: (el as unknown as El).getAttribute('datetime') ?? '' }) }],
    toDOM: mark => ['del', { 'data-id': mark.attrs.id, 'data-author': mark.attrs.author, datetime: mark.attrs.date, class: 'q-del' }, 0]
  },
  /**
   * Tracked formatting change: `before` is the list of format marks (JSON) the text had before the change.
   * Accept = drop this mark; reject = restore `before` on the range.
   */
  format_change: {
    attrs: { id: { default: '' }, author: { default: '' }, date: { default: '' }, before: { default: [] } },
    inclusive: false,
    excludes: '',
    parseDOM: [{ tag: 'span[data-format-change]', getAttrs: el => { try { return JSON.parse((el as unknown as El).getAttribute('data-format-change') || '{}') } catch { return {} } } }],
    toDOM: mark => ['span', { 'data-format-change': JSON.stringify(mark.attrs), class: 'q-fmt-change' }, 0]
  },
  /**
   * Explicit "off" overrides of inherited run properties (Word <w:b w:val="0"/> etc.).
   * props: subset of ['bold','italic','underline','strike','caps','small_caps','hidden','vert_align'] forced off even when
   * the paragraph/character style turns them on. A positive mark of the same name wins over its off entry.
   */
  run_off: {
    attrs: { props: { default: [] } },
    parseDOM: [{ tag: 'span[data-run-off]', getAttrs: el => ({ props: ((el as unknown as El).getAttribute('data-run-off') || '').split(',').filter(Boolean) }) }],
    toDOM: mark => ['span', { 'data-run-off': (mark.attrs.props as string[]).join(','), class: 'q-run-off' }, 0]
  },
  char_style: {
    attrs: { styleId: { default: '' } },
    parseDOM: [{ tag: 'span[data-char-style]', getAttrs: el => ({ styleId: (el as unknown as El).getAttribute('data-char-style') }) }],
    toDOM: mark => ['span', { 'data-char-style': mark.attrs.styleId }, 0]
  },
  bold: {
    parseDOM: [{ tag: 'strong' }, { tag: 'b', getAttrs: el => (el as unknown as El).style.fontWeight !== 'normal' && null }, { style: 'font-weight', getAttrs: v => /^(bold(er)?|[6-9]\d\d)$/.test(v) && null }],
    toDOM: () => ['strong', 0]
  },
  italic: {
    parseDOM: [{ tag: 'em' }, { tag: 'i' }, { style: 'font-style=italic' }],
    toDOM: () => ['em', 0]
  },
  underline: {
    attrs: { style: { default: 'single' }, color: { default: null } },
    parseDOM: [{ tag: 'u' }, { style: 'text-decoration-line', getAttrs: v => v.includes('underline') ? {} : false }, { style: 'text-decoration', getAttrs: v => v.includes('underline') ? {} : false }],
    toDOM: mark => {
      const map: Record<string, string> = { single: 'solid', words: 'solid', thick: 'solid', double: 'double', dotted: 'dotted', dashed: 'dashed', dotDash: 'dashed', wave: 'wavy' }
      return ['u', { style: `text-decoration-style:${map[mark.attrs.style] ?? 'solid'}${mark.attrs.style === 'thick' ? ';text-decoration-thickness:2px' : ''}${mark.attrs.color ? `;text-decoration-color:${mark.attrs.color}` : ''}` }, 0]
    }
  },
  strike: {
    attrs: { double: { default: false } },
    parseDOM: [{ tag: 's' }, { tag: 'strike' }, { style: 'text-decoration-line', getAttrs: v => v.includes('line-through') ? {} : false }, { style: 'text-decoration', getAttrs: v => v.includes('line-through') ? {} : false }],
    toDOM: mark => ['s', mark.attrs.double ? { style: 'text-decoration-style:double' } : {}, 0]
  },
  vert_align: {
    attrs: { value: { default: 'superscript' } },
    parseDOM: [{ tag: 'sup', getAttrs: el => (el as unknown as El).classList.contains('q-note') ? false : { value: 'superscript' } }, { tag: 'sub', getAttrs: () => ({ value: 'subscript' }) }],
    toDOM: mark => [mark.attrs.value === 'subscript' ? 'sub' : 'sup', 0]
  },
  font_family: {
    attrs: { name: { default: '' } },
    parseDOM: [{ style: 'font-family', getAttrs: v => ({ name: v.split(',')[0].trim().replace(/^["']|["']$/g, '') }) }],
    toDOM: mark => span(`font-family:${fontStack(mark.attrs.name)}`)
  },
  font_size: {
    /** Points. */
    attrs: { size: { default: 12 } },
    parseDOM: [{ style: 'font-size', getAttrs: v => { const size = pt(v); return size ? { size: Math.round(size * 2) / 2 } : false } }],
    toDOM: mark => span(`font-size:${mark.attrs.size}pt`)
  },
  text_color: {
    attrs: { color: { default: '#000000' } },
    parseDOM: [{ style: 'color', getAttrs: v => ({ color: v }) }],
    toDOM: mark => span(`color:${mark.attrs.color}`)
  },
  highlight: {
    /** Word highlight colours are a fixed palette, stored as #rrggbb. */
    attrs: { color: { default: '#ffff00' } },
    parseDOM: [{ tag: 'mark', getAttrs: el => ({ color: (el as unknown as El).style.backgroundColor || '#ffff00' }) }, { style: 'background-color', getAttrs: v => v && v !== 'transparent' && !/^(initial|inherit)$/.test(v) ? { color: v } : false }],
    toDOM: mark => ['mark', { style: `background-color:${mark.attrs.color}` }, 0]
  },
  caps: { parseDOM: [{ style: 'text-transform=uppercase' }], toDOM: () => span('text-transform:uppercase') },
  small_caps: { parseDOM: [{ style: 'font-variant=small-caps' }], toDOM: () => span('font-variant:small-caps') },
  hidden: { parseDOM: [{ tag: 'span.q-hidden' }], toDOM: () => ['span', { class: 'q-hidden' }, 0] },
  char_spacing: {
    attrs: { value: { default: 0 } },
    parseDOM: [{ style: 'letter-spacing', getAttrs: v => { const s = pt(v); return s ? { value: s } : false } }],
    toDOM: mark => span(`letter-spacing:${mark.attrs.value}pt`)
  },
  /** Word text effects (w14:shadow, w14:textOutline, w14:glow). */
  text_effect: {
    attrs: { shadow: { default: false }, outline: { default: null }, glow: { default: null } },
    parseDOM: [{ tag: 'span[data-text-effect]', getAttrs: el => { try { return JSON.parse((el as unknown as El).getAttribute('data-text-effect') || '{}') } catch { return {} } } }],
    toDOM: mark => ['span', { 'data-text-effect': JSON.stringify(mark.attrs), style: [mark.attrs.shadow || mark.attrs.glow ? `text-shadow:${[mark.attrs.shadow ? '1px 1px 2px rgba(0,0,0,.45)' : '', mark.attrs.glow ? `0 0 6px ${mark.attrs.glow}` : ''].filter(Boolean).join(',')}` : '', mark.attrs.outline ? `-webkit-text-stroke:0.6px ${mark.attrs.outline}` : ''].filter(Boolean).join(';') }, 0]
  },
  /** Proofing language (w:lang; null = the document's) and w:noProof. Not formatting: Clear Formatting keeps it and it is never tracked. */
  proofing: {
    attrs: { lang: { default: null }, noProof: { default: false } },
    parseDOM: [{ tag: 'span[data-proofing]', getAttrs: el => ({ lang: (el as unknown as El).getAttribute('lang') || null, noProof: (el as unknown as El).getAttribute('data-proofing') === 'off' }) }],
    toDOM: mark => ['span', { 'data-proofing': mark.attrs.noProof ? 'off' : 'on', lang: mark.attrs.lang, ...(mark.attrs.noProof ? { spellcheck: 'false' } : mark.attrs.lang ? { spellcheck: String(!/^en(-|$)/i.test(mark.attrs.lang)) } : {}) }, 0]
  }
}

export const schema = new Schema({ nodes, marks })
export type QuillSchema = typeof schema

/** Every mark name, for tools and serialisers. */
export const MARK_NAMES = Object.keys(marks)
/** Marks that carry formatting (cleared by "Clear Formatting"); excludes annotations/revisions/links. */
export const FORMAT_MARKS = ['run_off', 'char_style', 'bold', 'italic', 'underline', 'strike', 'vert_align', 'font_family', 'font_size', 'text_color', 'highlight', 'caps', 'small_caps', 'hidden', 'char_spacing', 'text_effect']
export const isFormatMark = (m: Mark): boolean => FORMAT_MARKS.includes(m.type.name)
export type { PMNode }
