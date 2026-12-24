/**
 * Word-style style sheet: paragraph, character and table styles with basedOn inheritance.
 * Lives in doc.attrs.styles so style edits are undoable document changes.
 * Paragraph/run "direct formatting" on nodes/marks overrides resolved style values; `null`/missing
 * on a node means "inherit from style".
 */
export type Align = 'left' | 'center' | 'right' | 'justify'
export type LineRule = 'auto' | 'exact' | 'atLeast'
export type UnderlineStyle = 'single' | 'double' | 'thick' | 'dotted' | 'dashed' | 'dotDash' | 'wave' | 'words'
export type BorderStyle = 'single' | 'double' | 'dotted' | 'dashed' | 'thick' | 'none'
export interface BorderEdge { style: BorderStyle; width: number; color: string; space?: number }
export interface Borders { top?: BorderEdge; bottom?: BorderEdge; left?: BorderEdge; right?: BorderEdge; between?: BorderEdge; insideH?: BorderEdge; insideV?: BorderEdge }

export interface RunProps {
  fontFamily?: string
  /** Points. */
  fontSize?: number
  bold?: boolean
  italic?: boolean
  underline?: UnderlineStyle | 'none'
  strike?: boolean
  doubleStrike?: boolean
  /** #rrggbb */
  color?: string
  highlight?: string
  caps?: boolean
  smallCaps?: boolean
  vertAlign?: 'superscript' | 'subscript' | 'baseline'
  /** Extra letter spacing in points. */
  charSpacing?: number
  hidden?: boolean
}

export interface ParaProps {
  align?: Align
  indentLeft?: number
  indentRight?: number
  /** Positive = first-line indent, negative = hanging indent. */
  indentFirstLine?: number
  spaceBefore?: number
  spaceAfter?: number
  /** For lineRule 'auto' a multiple (1 = single, 1.15, 2 = double); otherwise points. */
  lineSpacing?: number
  lineRule?: LineRule
  keepNext?: boolean
  keepLines?: boolean
  pageBreakBefore?: boolean
  widowControl?: boolean
  /** 0-8 = outline levels (Heading 1 = 0); 9 = body text. Drives navigation pane and TOC. */
  outlineLevel?: number
  /** Don't add space between paragraphs of the same style. */
  contextualSpacing?: boolean
  shading?: string
  borders?: Borders
  numId?: string
  numLevel?: number
}

export interface TableStyleProps {
  borders?: Borders
  /** Cell padding in points. */
  cellMargins?: { top: number; right: number; bottom: number; left: number }
  headerFill?: string
  headerBold?: boolean
  headerColor?: string
  bandFill?: string
  firstColBold?: boolean
  fill?: string
}

export type StyleType = 'paragraph' | 'character' | 'table'
export interface StyleDef {
  id: string
  name: string
  type: StyleType
  basedOn?: string
  /** Style applied to the paragraph created by pressing Enter at the end of this one. */
  next?: string
  run?: RunProps
  para?: ParaProps
  table?: TableStyleProps
  builtin?: boolean
  /** Shown in the Styles gallery. */
  quick?: boolean
  hidden?: boolean
  /** Gallery sort order (lower first). */
  priority?: number
}

export interface StyleSheet {
  defaults: { run: RunProps; para: ParaProps }
  styles: StyleDef[]
}

export const BODY_FONT = 'Aptos'
export const HEADING_FONT = 'Aptos Display'
const HEADING_COLOR = '#0f4761'

const heading = (level: number, size: number, extra: RunProps = {}, para: ParaProps = {}): StyleDef => ({
  id: `Heading${level}`, name: `Heading ${level}`, type: 'paragraph', basedOn: 'Normal', next: 'Normal', builtin: true, quick: true, priority: 9 + level,
  run: { fontFamily: level <= 2 ? HEADING_FONT : BODY_FONT, fontSize: size, color: HEADING_COLOR, ...extra },
  para: { spaceBefore: level === 1 ? 18 : level <= 3 ? 8 : 4, spaceAfter: level <= 3 ? 4 : 2, keepNext: true, keepLines: true, outlineLevel: level - 1, ...para }
})

/** Built-in styles modelled on current Word defaults. */
export function defaultStyleSheet(): StyleSheet {
  return {
    defaults: {
      run: { fontFamily: BODY_FONT, fontSize: 12, color: '#000000' },
      para: { spaceBefore: 0, spaceAfter: 8, lineSpacing: 1.15, lineRule: 'auto', align: 'left', widowControl: true }
    },
    styles: [
      { id: 'Normal', name: 'Normal', type: 'paragraph', next: 'Normal', builtin: true, quick: true, priority: 0 },
      { id: 'NoSpacing', name: 'No Spacing', type: 'paragraph', basedOn: 'Normal', builtin: true, quick: true, priority: 1, para: { spaceAfter: 0, lineSpacing: 1, lineRule: 'auto' } },
      heading(1, 20), heading(2, 16), heading(3, 14), heading(4, 12, { italic: true }), heading(5, 12), heading(6, 12, { italic: true, color: '#595959' }),
      heading(7, 12, { color: '#595959' }), heading(8, 12, { italic: true, color: '#272727' }), heading(9, 12, { color: '#272727' }),
      { id: 'Title', name: 'Title', type: 'paragraph', basedOn: 'Normal', next: 'Normal', builtin: true, quick: true, priority: 2, run: { fontFamily: HEADING_FONT, fontSize: 28, charSpacing: -0.5 }, para: { spaceAfter: 4, lineSpacing: 1, contextualSpacing: true } },
      { id: 'Subtitle', name: 'Subtitle', type: 'paragraph', basedOn: 'Normal', next: 'Normal', builtin: true, quick: true, priority: 3, run: { fontSize: 14, color: '#595959', charSpacing: 0.75 }, para: { spaceAfter: 8 } },
      { id: 'Quote', name: 'Quote', type: 'paragraph', basedOn: 'Normal', next: 'Normal', builtin: true, quick: true, priority: 20, run: { italic: true, color: '#404040' }, para: { align: 'center', spaceBefore: 8, indentLeft: 43.2, indentRight: 43.2 } },
      { id: 'IntenseQuote', name: 'Intense Quote', type: 'paragraph', basedOn: 'Normal', next: 'Normal', builtin: true, quick: true, priority: 21, run: { italic: true, color: HEADING_COLOR }, para: { align: 'center', spaceBefore: 18, spaceAfter: 18, indentLeft: 43.2, indentRight: 43.2, borders: { top: { style: 'single', width: 0.5, color: HEADING_COLOR, space: 10 }, bottom: { style: 'single', width: 0.5, color: HEADING_COLOR, space: 10 } } } },
      { id: 'ListParagraph', name: 'List Paragraph', type: 'paragraph', basedOn: 'Normal', builtin: true, quick: true, priority: 22, para: { indentLeft: 36, contextualSpacing: true } },
      { id: 'Caption', name: 'Caption', type: 'paragraph', basedOn: 'Normal', next: 'Normal', builtin: true, priority: 30, run: { italic: true, fontSize: 9, color: '#0e2841' }, para: { spaceAfter: 10, lineSpacing: 1 } },
      { id: 'TOCHeading', name: 'TOC Heading', type: 'paragraph', basedOn: 'Heading1', next: 'Normal', builtin: true, priority: 39, para: { outlineLevel: 9, spaceBefore: 12 } },
      { id: 'TOC1', name: 'TOC 1', type: 'paragraph', basedOn: 'Normal', next: 'Normal', builtin: true, priority: 40, para: { spaceAfter: 5 } },
      { id: 'TOC2', name: 'TOC 2', type: 'paragraph', basedOn: 'Normal', next: 'Normal', builtin: true, priority: 41, para: { spaceAfter: 5, indentLeft: 12 } },
      { id: 'TOC3', name: 'TOC 3', type: 'paragraph', basedOn: 'Normal', next: 'Normal', builtin: true, priority: 42, para: { spaceAfter: 5, indentLeft: 24 } },
      { id: 'Header', name: 'Header', type: 'paragraph', basedOn: 'Normal', builtin: true, hidden: true, priority: 50, para: { spaceAfter: 0, lineSpacing: 1 } },
      { id: 'Footer', name: 'Footer', type: 'paragraph', basedOn: 'Normal', builtin: true, hidden: true, priority: 51, para: { spaceAfter: 0, lineSpacing: 1 } },
      { id: 'FootnoteText', name: 'Footnote Text', type: 'paragraph', basedOn: 'Normal', builtin: true, hidden: true, priority: 52, run: { fontSize: 10 }, para: { spaceAfter: 0, lineSpacing: 1 } },
      { id: 'EndnoteText', name: 'Endnote Text', type: 'paragraph', basedOn: 'Normal', builtin: true, hidden: true, priority: 53, run: { fontSize: 10 }, para: { spaceAfter: 0, lineSpacing: 1 } },
      { id: 'Strong', name: 'Strong', type: 'character', builtin: true, quick: true, priority: 60, run: { bold: true } },
      { id: 'Emphasis', name: 'Emphasis', type: 'character', builtin: true, quick: true, priority: 61, run: { italic: true } },
      { id: 'IntenseEmphasis', name: 'Intense Emphasis', type: 'character', builtin: true, quick: true, priority: 62, run: { italic: true, color: HEADING_COLOR } },
      { id: 'SubtleEmphasis', name: 'Subtle Emphasis', type: 'character', builtin: true, quick: true, priority: 63, run: { italic: true, color: '#404040' } },
      { id: 'Hyperlink', name: 'Hyperlink', type: 'character', builtin: true, hidden: true, priority: 64, run: { color: '#467886', underline: 'single' } },
      { id: 'FootnoteReference', name: 'Footnote Reference', type: 'character', builtin: true, hidden: true, priority: 65, run: { vertAlign: 'superscript' } },
      { id: 'TableNormal', name: 'Normal Table', type: 'table', builtin: true, hidden: true, priority: 70, table: { cellMargins: { top: 0, bottom: 0, left: 5.4, right: 5.4 } } },
      { id: 'TableGrid', name: 'Table Grid', type: 'table', basedOn: 'TableNormal', builtin: true, priority: 71, table: { borders: { top: edge(), bottom: edge(), left: edge(), right: edge(), insideH: edge(), insideV: edge() } }, para: { spaceAfter: 0, lineSpacing: 1 } },
      { id: 'GridTable4Accent1', name: 'Grid Table 4 - Accent 1', type: 'table', basedOn: 'TableNormal', builtin: true, priority: 72, table: { borders: { top: edge('#45b0e1'), bottom: edge('#45b0e1'), left: edge('#45b0e1'), right: edge('#45b0e1'), insideH: edge('#45b0e1'), insideV: edge('#45b0e1') }, headerFill: '#156082', headerColor: '#ffffff', headerBold: true, bandFill: '#c1e4f5' }, para: { spaceAfter: 0, lineSpacing: 1 } },
      { id: 'PlainTable1', name: 'Plain Table 1', type: 'table', basedOn: 'TableNormal', builtin: true, priority: 73, table: { borders: { top: edge('#bfbfbf'), bottom: edge('#bfbfbf'), left: edge('#bfbfbf'), right: edge('#bfbfbf'), insideH: edge('#bfbfbf'), insideV: edge('#bfbfbf') }, headerBold: true, bandFill: '#f2f2f2' }, para: { spaceAfter: 0, lineSpacing: 1 } }
    ]
  }
}
function edge(color = '#000000'): BorderEdge { return { style: 'single', width: 0.5, color } }

export function findStyle(sheet: StyleSheet, id: string | null | undefined): StyleDef | undefined {
  return id ? sheet.styles.find(s => s.id === id) : undefined
}
export function findStyleByName(sheet: StyleSheet, name: string): StyleDef | undefined {
  const lower = name.toLowerCase()
  return sheet.styles.find(s => s.name.toLowerCase() === lower || s.id.toLowerCase() === lower)
}

/** Walk the basedOn chain (root first). Cycles are cut. */
export function styleChain(sheet: StyleSheet, id: string | null | undefined): StyleDef[] {
  const chain: StyleDef[] = []
  const seen = new Set<string>()
  let current = findStyle(sheet, id)
  while (current && !seen.has(current.id)) { seen.add(current.id); chain.unshift(current); current = findStyle(sheet, current.basedOn) }
  return chain
}

const defined = <T extends object>(o: T | undefined): Partial<T> => Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => v !== undefined)) as Partial<T>

/** Fully resolved paragraph + run properties of a paragraph style, including document defaults. */
export function resolveParagraphStyle(sheet: StyleSheet, styleId: string | null | undefined): { para: ParaProps; run: RunProps } {
  let para: ParaProps = { ...sheet.defaults.para }
  let run: RunProps = { ...sheet.defaults.run }
  const chain = styleChain(sheet, styleId ?? 'Normal')
  // A style that is not based on Normal still sits on the document defaults; Normal itself is applied first.
  if (!chain.some(s => s.id === 'Normal') && styleId !== 'Normal') { const normal = findStyle(sheet, 'Normal'); if (normal) { para = { ...para, ...defined(normal.para) }; run = { ...run, ...defined(normal.run) } } }
  for (const s of chain) { para = { ...para, ...defined(s.para) }; run = { ...run, ...defined(s.run) } }
  return { para, run }
}

/** Resolved run properties contributed by a character style (no defaults). */
export function resolveCharacterStyle(sheet: StyleSheet, styleId: string | null | undefined): RunProps {
  let run: RunProps = {}
  for (const s of styleChain(sheet, styleId)) run = { ...run, ...defined(s.run) }
  return run
}

/** Resolved table style properties. */
export function resolveTableStyle(sheet: StyleSheet, styleId: string | null | undefined): { table: TableStyleProps; para: ParaProps; run: RunProps } {
  let table: TableStyleProps = {}, para: ParaProps = {}, run: RunProps = {}
  for (const s of styleChain(sheet, styleId ?? 'TableNormal')) { table = { ...table, ...defined(s.table) }; para = { ...para, ...defined(s.para) }; run = { ...run, ...defined(s.run) } }
  return { table, para, run }
}

/** Styles shown in the gallery, sorted. */
export function quickStyles(sheet: StyleSheet): StyleDef[] {
  return sheet.styles.filter(s => s.quick && !s.hidden).sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99))
}

/** CSS font-family stack with sensible cross-platform fallbacks for Office fonts. */
export function fontStack(name: string | undefined): string {
  const n = name || BODY_FONT
  const quoted = /^[\w-]+$/.test(n) ? n : `"${n.replace(/"/g, '')}"`
  const sans = '"Segoe UI", -apple-system, "Helvetica Neue", Arial, sans-serif'
  const fallbacks: Record<string, string> = {
    'Aptos': `Calibri, Carlito, ${sans}`, 'Aptos Display': `"Calibri Light", Calibri, Carlito, ${sans}`,
    'Calibri': `Carlito, ${sans}`, 'Calibri Light': `Calibri, Carlito, ${sans}`, 'Cambria': `Caladea, Georgia, "Times New Roman", serif`,
    'Times New Roman': `Times, "Liberation Serif", serif`, 'Georgia': 'serif', 'Arial': `Helvetica, "Liberation Sans", sans-serif`,
    'Courier New': `Courier, "Liberation Mono", monospace`, 'Consolas': `Menlo, Monaco, "Courier New", monospace`,
    'Palatino Linotype': 'Palatino, "Book Antiqua", Georgia, serif', 'Book Antiqua': '"Palatino Linotype", Palatino, Georgia, serif', 'Garamond': '"EB Garamond", "Apple Garamond", Baskerville, Georgia, serif',
    'Century Gothic': '"URW Gothic", Futura, "Trebuchet MS", Verdana, sans-serif', 'Gill Sans MT': `"Gill Sans", Calibri, ${sans}`, 'Trebuchet MS': '"Lucida Grande", Verdana, sans-serif', 'Verdana': 'Geneva, Tahoma, sans-serif',
    'Segoe UI': '-apple-system, "Helvetica Neue", Arial, sans-serif', 'Segoe UI Semibold': '"Segoe UI", -apple-system, "Helvetica Neue", Arial, sans-serif', 'Arial Black': 'Arial, sans-serif', 'Impact': '"Arial Narrow", sans-serif'
  }
  return `${quoted}, ${fallbacks[n] ?? sans}`
}
