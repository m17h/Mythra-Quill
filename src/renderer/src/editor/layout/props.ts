/**
 * Effective paragraph / run / table-cell formatting and its CSS. PURE (no DOM) so it is shared by the
 * live editor decorations, the static header/footer renderer, the paginator and tests.
 *
 * Precedence (like Word): document defaults < table style < paragraph style chain < numbering level
 * indents < direct paragraph attrs. Marks (run direct formatting) are rendered by their own toDOM.
 */
import { fontStack, resolveCharacterStyle, resolveParagraphStyle, resolveTableStyle, type BorderEdge, type Borders, type ParaProps, type RunProps, type StyleSheet, type TableStyleProps } from '@core/model/styles'
import type { ListLabel } from '@core/model/numbering'
import type { TabStop } from '@core/model/schema'

/** CSS px per point at zoom 1. */
export const PX = 96 / 72
/** Fallback Word "single" line height relative to the font size (when font metrics are unavailable). */
export const LINE_FACTOR = 1.2

/**
 * Word "single" line height factor for a font family (ascent + descent + line gap of the font, which is
 * what Word uses for "auto" spacing). The renderer installs a resolver that measures the real font
 * (editor/fontMetrics.ts); pure code and tests fall back to LINE_FACTOR.
 */
let lineFactorResolver: ((family: string | undefined) => number) | null = null
let metricsVersion = 0
export function setLineFactorResolver(fn: ((family: string | undefined) => number) | null): void { lineFactorResolver = fn; metricsVersion++ }
/** Bumped when font metrics change (fonts loaded); part of formatting cache keys. */
export const lineMetricsVersion = (): number => metricsVersion
export function bumpLineMetrics(): void { metricsVersion++ }
export function lineFactor(family?: string): number {
  const f = lineFactorResolver?.(family)
  return f && Number.isFinite(f) && f > 0.5 && f < 3 ? f : LINE_FACTOR
}

export interface EffectivePara extends ParaProps {
  tabs: TabStop[]
  direction: 'ltr' | 'rtl' | null
  dropCap: { lines: number; type: 'drop' | 'margin' } | null
}
export interface EffectiveFormatting { para: EffectivePara; run: RunProps }

/** Conditional formatting a table cell contributes to the paragraphs inside it. */
export interface CellContext {
  table: TableStyleProps
  tablePara: ParaProps
  tableRun: RunProps
  headerRow: boolean
  firstCol: boolean
  lastRow: boolean
  lastCol: boolean
  /** Shaded band row (banded rows on, odd/even data row). */
  band: boolean
}

const styleOnlyCache = new WeakMap<StyleSheet, Map<string, { para: ParaProps; run: RunProps }>>()
/** Style chain contributions WITHOUT document defaults (so table styles can sit between them). */
export function styleOnly(sheet: StyleSheet, styleId: string | null | undefined): { para: ParaProps; run: RunProps } {
  let m = styleOnlyCache.get(sheet)
  if (!m) { m = new Map(); styleOnlyCache.set(sheet, m) }
  const id = styleId || 'Normal'
  let r = m.get(id)
  if (!r) { r = resolveParagraphStyle({ defaults: { run: {}, para: {} }, styles: sheet.styles }, id); m.set(id, r) }
  return r
}

const charCache = new WeakMap<StyleSheet, Map<string, RunProps>>()
export function charStyleRun(sheet: StyleSheet, id: string): RunProps {
  let m = charCache.get(sheet)
  if (!m) { m = new Map(); charCache.set(sheet, m) }
  let r = m.get(id)
  if (!r) { r = resolveCharacterStyle(sheet, id); m.set(id, r) }
  return r
}

const tableCache = new WeakMap<StyleSheet, Map<string, ReturnType<typeof resolveTableStyle>>>()
export function tableStyle(sheet: StyleSheet, id: string | null | undefined): ReturnType<typeof resolveTableStyle> {
  let m = tableCache.get(sheet)
  if (!m) { m = new Map(); tableCache.set(sheet, m) }
  const key = id || 'TableNormal'
  let r = m.get(key)
  if (!r) { r = resolveTableStyle(sheet, key); m.set(key, r) }
  return r
}

const defined = <T extends object>(o: T | undefined | null): Partial<T> => Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => v !== undefined && v !== null)) as Partial<T>

const DIRECT_PARA_KEYS = ['align', 'indentLeft', 'indentRight', 'indentFirstLine', 'spaceBefore', 'spaceAfter', 'lineSpacing', 'lineRule', 'keepNext', 'keepLines', 'pageBreakBefore', 'widowControl', 'outlineLevel', 'contextualSpacing', 'shading', 'borders'] as const

/** Effective formatting of a paragraph node's attrs. */
export function effectiveParagraph(sheet: StyleSheet, attrs: Record<string, unknown>, label?: ListLabel | null, cell?: CellContext | null): EffectiveFormatting {
  const own = styleOnly(sheet, attrs.styleId as string)
  let para: ParaProps = { ...sheet.defaults.para }
  let run: RunProps = { ...sheet.defaults.run }
  if (cell) {
    para = { ...para, ...defined(cell.tablePara) }
    run = { ...run, ...defined(cell.tableRun) }
    if (cell.headerRow) run = { ...run, ...(cell.table.headerBold ? { bold: true } : {}), ...(cell.table.headerColor ? { color: cell.table.headerColor } : {}) }
    if (cell.firstCol && cell.table.firstColBold) run.bold = true
  }
  para = { ...para, ...defined(own.para) }
  run = { ...run, ...defined(own.run) }
  if (label) {
    para.indentLeft = label.level.indent
    para.indentFirstLine = -label.level.hanging
  }
  for (const k of DIRECT_PARA_KEYS) { const v = attrs[k]; if (v !== null && v !== undefined) (para as Record<string, unknown>)[k] = v }
  const tabs = Array.isArray(attrs.tabs) ? (attrs.tabs as TabStop[]) : []
  return {
    para: { ...para, tabs, direction: attrs.direction === 'rtl' ? 'rtl' : attrs.direction === 'ltr' ? 'ltr' : null, dropCap: (attrs.dropCap as EffectivePara['dropCap']) ?? null },
    run
  }
}

export interface ParaLayoutContext {
  /** Previous / next sibling paragraph style ids (contextual spacing) and borders (border grouping). */
  prevStyleId?: string | null
  nextStyleId?: string | null
  prevBorders?: Borders | null
  nextBorders?: Borders | null
  /**
   * Space after (pt) of the previous sibling when both use margins (shading/borders): added to this
   * paragraph's top margin so CSS margin collapsing cannot merge them (Word adds both).
   */
  collapseWith?: number
  /** Leave underline/strike from the style off the paragraph element (applied per run instead). */
  runDecorations?: boolean
}

/** Space before/after in points after contextual spacing (Word: no space between same-style paragraphs). */
export function spacing(p: EffectivePara, styleId: string, ctx: ParaLayoutContext = {}): { before: number; after: number } {
  let before = p.spaceBefore ?? 0, after = p.spaceAfter ?? 0
  if (p.contextualSpacing) {
    if (ctx.prevStyleId && ctx.prevStyleId === styleId) before = 0
    if (ctx.nextStyleId && ctx.nextStyleId === styleId) after = 0
  }
  return { before, after }
}

export function lineHeightCss(p: ParaProps, family?: string): string {
  const v = p.lineSpacing ?? 1
  const f = lineFactor(family)
  switch (p.lineRule) {
    case 'exact': return `${v}pt`
    case 'atLeast': return `max(${Math.round(f * 1000) / 1000}em, ${v}pt)`
    default: return String(Math.round(v * f * 1000) / 1000)
  }
}

const BORDER_CSS: Record<string, string> = { single: 'solid', double: 'double', dotted: 'dotted', dashed: 'dashed', thick: 'solid', none: 'none' }
export function borderCss(e: BorderEdge | undefined | null): string | null {
  if (!e || e.style === 'none') return null
  const w = Math.max(e.style === 'thick' ? 1.5 : e.style === 'double' ? 2.25 : 0.5, e.width ?? 0.5)
  return `${w}pt ${BORDER_CSS[e.style] ?? 'solid'} ${e.color || '#000000'}`
}
const sameBorders = (a: Borders | null | undefined, b: Borders | null | undefined): boolean => !!a && !!b && JSON.stringify(a) === JSON.stringify(b)

/** Run properties as CSS declarations (inherited by text in the element). */
export function runCss(run: RunProps): string[] {
  const s: string[] = []
  if (run.fontFamily) s.push(`font-family:${fontStack(run.fontFamily)}`)
  if (run.fontSize) s.push(`font-size:${run.fontSize}pt`)
  if (run.color) s.push(`color:${run.color}`)
  if (run.bold !== undefined) s.push(`font-weight:${run.bold ? 700 : 400}`)
  if (run.italic !== undefined) s.push(`font-style:${run.italic ? 'italic' : 'normal'}`)
  const deco: string[] = []
  if (run.underline && run.underline !== 'none') deco.push('underline')
  if (run.strike || run.doubleStrike) deco.push('line-through')
  if (deco.length) s.push(`text-decoration-line:${deco.join(' ')}`)
  if (run.underline === 'double' || run.doubleStrike) s.push('text-decoration-style:double')
  else if (run.underline === 'dotted' || run.underline === 'dashed' || run.underline === 'wave') s.push(`text-decoration-style:${run.underline === 'wave' ? 'wavy' : run.underline}`)
  if (run.caps) s.push('text-transform:uppercase')
  if (run.smallCaps) s.push('font-variant:small-caps')
  if (run.charSpacing) s.push(`letter-spacing:${run.charSpacing}pt`)
  if (run.highlight) s.push(`background-color:${run.highlight}`)
  if (run.vertAlign === 'superscript' || run.vertAlign === 'subscript') s.push(`vertical-align:${run.vertAlign === 'superscript' ? 'super' : 'sub'};font-size:smaller`)
  return s
}

/** Run properties that a run_off mark can force off (Word w:b w:val="0" etc.). */
export const RUN_OFF_PROPS = ['bold', 'italic', 'underline', 'strike', 'caps', 'small_caps', 'hidden', 'vert_align'] as const
export type RunOffProp = typeof RUN_OFF_PROPS[number]

/**
 * Apply run_off: each listed property is forced off even if the style turns it on, unless a positive mark
 * of the same name is present (`positive` = mark names on the run).
 */
export function applyRunOff(run: RunProps, off: readonly string[], positive: readonly string[] = []): RunProps {
  const out: RunProps = { ...run }
  for (const p of off) {
    if (positive.includes(p)) continue
    switch (p) {
      case 'bold': out.bold = false; break
      case 'italic': out.italic = false; break
      case 'underline': out.underline = 'none'; break
      case 'strike': out.strike = false; out.doubleStrike = false; break
      case 'caps': out.caps = false; break
      case 'small_caps': out.smallCaps = false; break
      case 'hidden': out.hidden = false; break
      case 'vert_align': out.vertAlign = 'baseline'; break
    }
  }
  return out
}

/** CSS that cancels inherited run properties for run_off (placed on the innermost span of the run). */
export function runOffCss(off: readonly string[], positive: readonly string[] = []): string[] {
  const s: string[] = []
  for (const p of off) {
    if (positive.includes(p)) continue
    switch (p) {
      case 'bold': s.push('font-weight:400'); break
      case 'italic': s.push('font-style:normal'); break
      case 'caps': s.push('text-transform:none'); break
      case 'small_caps': s.push('font-variant:normal'); break
      case 'hidden': s.push('display:inline'); break
      case 'vert_align': s.push('vertical-align:baseline'); break
    }
  }
  return s
}

export interface ParagraphRender {
  style: string
  /** Space before / after in px (zoom 1) — used by the paginator. */
  marginTop: number
  marginBottom: number
  className: string
  /** "pad": spacing rendered as padding (no margin collapse); "margin": as margins (borders/shading). */
  spacing: "pad" | "margin"
}

/** CSS for a paragraph element. */
export function paragraphRender(eff: EffectiveFormatting, styleId: string, ctx: ParaLayoutContext = {}): ParagraphRender {
  const p = eff.para
  const { before, after } = spacing(p, styleId, ctx)
  const s: string[] = []
  const usePad = !p.shading && !p.borders
  const top = usePad ? before : before + (ctx.collapseWith ?? 0)
  if (usePad) s.push(`padding-top:${before}pt`, `padding-bottom:${after}pt`, "margin-top:0", "margin-bottom:0")
  else s.push(`margin-top:${top}pt`, `margin-bottom:${after}pt`)
  s.push(`margin-left:${p.indentLeft ?? 0}pt`, `margin-right:calc(${p.indentRight ?? 0}pt + var(--q-col-dr, 0px))`, `text-indent:${p.indentFirstLine ?? 0}pt`, `--q-ind:${p.indentLeft ?? 0}pt`)
  s.push(`line-height:${lineHeightCss(p, eff.run.fontFamily)}`)
  s.push(`text-align:${p.align === 'justify' ? 'justify' : p.align === 'center' ? 'center' : p.align === 'right' ? 'right' : 'left'}`)
  if (p.shading) s.push(`background-color:${p.shading}`)
  const b = p.borders
  if (b) {
    const groupedTop = sameBorders(b, ctx.prevBorders), groupedBottom = sameBorders(b, ctx.nextBorders)
    const top = groupedTop ? b.between : b.top, bottom = groupedBottom ? null : b.bottom
    const edges: [string, BorderEdge | undefined | null][] = [['top', top], ['bottom', bottom], ['left', b.left], ['right', b.right]]
    for (const [side, e] of edges) {
      const css = borderCss(e)
      if (css) { s.push(`border-${side}:${css}`); if (e?.space) s.push(`padding-${side}:${e.space}pt`) }
    }
  }
  s.push(...runCss(ctx.runDecorations ? { ...eff.run, underline: undefined, strike: undefined, doubleStrike: undefined } : eff.run))
  const classes = ['q-p']
  if (p.dropCap && p.dropCap.lines > 1) classes.push(`q-dropcap`, `q-dropcap-${Math.min(10, p.dropCap.lines)}`)
  return { style: s.join(';'), marginTop: top * PX, marginBottom: after * PX, className: classes.join(' '), spacing: usePad ? 'pad' : 'margin' }
}

/** Table-cell conditional context from the table node attrs and the cell's grid position. */
export function cellContext(sheet: StyleSheet, tableAttrs: Record<string, unknown>, row: number, col: number, rows: number, cols: number): CellContext {
  const ts = tableStyle(sheet, tableAttrs.styleId as string)
  const look = (tableAttrs.look ?? {}) as Record<string, boolean>
  const headerRow = !!look.firstRow && row === 0
  const dataRow = look.firstRow ? row - 1 : row
  return {
    table: { ...ts.table, ...(tableAttrs.cellMargins ? { cellMargins: tableAttrs.cellMargins as TableStyleProps['cellMargins'] } : {}), ...(tableAttrs.borders ? { borders: tableAttrs.borders as Borders } : {}) },
    tablePara: ts.para, tableRun: ts.run,
    headerRow, firstCol: !!look.firstCol && col === 0, lastRow: !!look.lastRow && row === rows - 1, lastCol: !!look.lastCol && col === cols - 1,
    band: !headerRow && look.bandedRows !== false && !!ts.table.bandFill && dataRow >= 0 && dataRow % 2 === 0
  }
}

/** CSS for a table cell element (borders from table style/attrs, fill, padding, vertical alignment). */
export function cellCss(ctx: CellContext, cellAttrs: Record<string, unknown>, edges: { top: boolean; bottom: boolean; left: boolean; right: boolean }): string {
  const s: string[] = []
  const tb = ctx.table.borders ?? {}
  const cb = (cellAttrs.borders ?? {}) as Borders
  const pick = (side: 'top' | 'bottom' | 'left' | 'right'): BorderEdge | undefined => {
    if (cb[side]) return cb[side]
    if (side === 'top') return edges.top ? tb.top : tb.insideH
    if (side === 'bottom') return edges.bottom ? tb.bottom : tb.insideH
    if (side === 'left') return edges.left ? tb.left : tb.insideV
    return edges.right ? tb.right : tb.insideV
  }
  for (const side of ['top', 'bottom', 'left', 'right'] as const) {
    const css = borderCss(pick(side))
    s.push(`border-${side}:${css ?? 'none'}`)
  }
  const fill = (cellAttrs.background as string | null) ?? (ctx.headerRow ? ctx.table.headerFill : undefined) ?? (ctx.band ? ctx.table.bandFill : undefined) ?? ctx.table.fill
  if (fill) s.push(`background-color:${fill}`)
  const pad = (cellAttrs.padding as { top: number; right: number; bottom: number; left: number } | null) ?? ctx.table.cellMargins ?? { top: 0, bottom: 0, left: 5.4, right: 5.4 }
  s.push(`padding:${pad.top}pt ${pad.right}pt ${pad.bottom}pt ${pad.left}pt`)
  const v = cellAttrs.vAlign as string
  s.push(`vertical-align:${v === 'center' ? 'middle' : v === 'bottom' ? 'bottom' : 'top'}`)
  if (cellAttrs.textDirection === 'btLr' || cellAttrs.textDirection === 'tbRl') s.push(`writing-mode:vertical-rl${cellAttrs.textDirection === 'btLr' ? ';transform:rotate(180deg)' : ''}`)
  return s.join(';')
}

/** CSS width/alignment for the <table> element. `contentWidth` in pt (text area). */
export function tableCss(attrs: Record<string, unknown>, contentWidth: number): string {
  const s: string[] = []
  const w = attrs.width as number | null
  if (w && attrs.widthType === 'pct') s.push(`width:${Math.min(100, w)}%`)
  else if (w && (attrs.widthType === 'dxa' || attrs.widthType === 'pt' || attrs.widthType === 'fixed')) s.push(`width:${Math.min(w, contentWidth * 1.5)}pt`)
  const indent = (attrs.indent as number) || 0
  if (attrs.align === 'center') s.push('margin-left:auto', 'margin-right:auto')
  else if (attrs.align === 'right') s.push('margin-left:auto', 'margin-right:0')
  else s.push(`margin-left:${indent}pt`)
  if (attrs.layout === 'fixed') s.push('table-layout:fixed')
  return s.join(';')
}
