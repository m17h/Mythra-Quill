/**
 * Effective <-> direct formatting for formats that spell out every property (RTF, ODF, EPUB).
 * Import: subtract what the style already gives, so documents keep using styles.
 * Export: add up document defaults, styles, table style and direct formatting.
 */
import { Fragment, type Mark, type Node as PMNode } from 'prosemirror-model'
import { schema } from '../model/schema'
import { resolveCharacterStyle, resolveParagraphStyle, resolveTableStyle, type Borders, type ParaProps, type RunProps, type StyleSheet, type TableStyleProps } from '../model/styles'
import type { NumberingDef } from '../model/numbering'

export type Props = Record<string, any>
const FLAGS: [keyof RunProps, string][] = [['bold', 'bold'], ['italic', 'italic'], ['caps', 'caps'], ['smallCaps', 'small_caps'], ['hidden', 'hidden']]
const same = (a: unknown, b: unknown) => a === b || typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) < 0.026 || JSON.stringify(a) === JSON.stringify(b)

/** Marks that turn `base` (style formatting) into `run` (what the file says the text looks like). */
export function runMarks(run: RunProps, base: RunProps, charStyle?: string | null): Mark[] {
  const marks: Mark[] = [], off: string[] = []
  const add = (type: string, attrs?: Props) => { marks.push(schema.marks[type].create(attrs)) }
  if (charStyle) add('char_style', { styleId: charStyle })
  for (const [key, type] of FLAGS) { if (run[key] && !base[key]) add(type); else if (run[key] === false && base[key]) off.push(type) }
  const underline = run.underline ?? base.underline ?? 'none', was = base.underline ?? 'none'
  if (underline !== was) { if (underline === 'none') off.push('underline'); else add('underline', { style: underline, color: null }) }
  if (run.strike || run.doubleStrike) { if (!base.strike && !base.doubleStrike) add('strike', { double: !!run.doubleStrike }) }
  else if ((run.strike === false || run.doubleStrike === false) && (base.strike || base.doubleStrike)) off.push('strike')
  const align = run.vertAlign ?? base.vertAlign ?? 'baseline'
  if (align !== (base.vertAlign ?? 'baseline')) { if (align === 'baseline') off.push('vert_align'); else add('vert_align', { value: align }) }
  if (run.fontFamily && run.fontFamily !== base.fontFamily) add('font_family', { name: run.fontFamily })
  if (run.fontSize && !same(run.fontSize, base.fontSize)) add('font_size', { size: run.fontSize })
  if (run.color && run.color.toLowerCase() !== (base.color ?? '#000000').toLowerCase()) add('text_color', { color: run.color.toLowerCase() })
  if (run.highlight && run.highlight !== base.highlight) add('highlight', { color: run.highlight.toLowerCase() })
  if (run.charSpacing != null && !same(run.charSpacing, base.charSpacing ?? 0)) add('char_spacing', { value: run.charSpacing })
  if (off.length) add('run_off', { props: off })
  return marks
}

/** Effective run formatting of inline content with `marks` in a paragraph whose style gives `base`. */
export function effectiveRun(styles: StyleSheet, base: RunProps, marks: readonly Mark[]): RunProps {
  const run: RunProps = { ...base }
  for (const m of marks) if (m.type.name === 'char_style') Object.assign(run, resolveCharacterStyle(styles, m.attrs.styleId))
  for (const m of marks) if (m.type.name === 'run_off') for (const p of m.attrs.props as string[]) {
    if (p === 'underline') run.underline = 'none'
    else if (p === 'vert_align') run.vertAlign = 'baseline'
    else if (p === 'strike') { run.strike = false; run.doubleStrike = false }
    else { const key = FLAGS.find(f => f[1] === p)?.[0]; if (key) (run as Props)[key] = false }
  }
  for (const m of marks) {
    const flag = FLAGS.find(f => f[1] === m.type.name)?.[0]
    if (flag) (run as Props)[flag] = true
    else switch (m.type.name) {
      case 'underline': run.underline = m.attrs.style; break
      case 'strike': if (m.attrs.double) run.doubleStrike = true; else run.strike = true; break
      case 'vert_align': run.vertAlign = m.attrs.value; break
      case 'font_family': run.fontFamily = m.attrs.name; break
      case 'font_size': run.fontSize = m.attrs.size; break
      case 'text_color': run.color = m.attrs.color; break
      case 'highlight': run.highlight = m.attrs.color; break
      case 'char_spacing': run.charSpacing = m.attrs.value; break
    }
  }
  return run
}

const PARA_KEYS = ['align', 'indentLeft', 'indentRight', 'indentFirstLine', 'spaceBefore', 'spaceAfter', 'lineSpacing', 'lineRule', 'keepNext', 'keepLines', 'pageBreakBefore', 'widowControl', 'outlineLevel', 'contextualSpacing', 'shading', 'borders'] as const
/** Paragraph attrs that differ from the style. `given` holds effective values; keys it lacks are inherited. */
export function directPara(given: Props, base: ParaProps): Props {
  const out: Props = {}
  for (const key of PARA_KEYS) {
    const value = given[key]
    if (value === undefined || value === null) continue
    const inherited = (base as Props)[key]
    if (same(value, inherited)) continue
    if (inherited == null && (value === false || value === 0 && key !== 'outlineLevel' && key !== 'lineSpacing' || key === 'align' && value === 'left')) continue
    out[key] = value
  }
  // Line spacing is a pair: a lone rule or value would be read with the other half of the style's.
  if ('lineSpacing' in out || 'lineRule' in out) { out.lineSpacing = given.lineSpacing ?? base.lineSpacing ?? 1; out.lineRule = given.lineRule ?? base.lineRule ?? 'auto' }
  return out
}
/** Effective paragraph formatting: style (plus table style) then list level indents then direct attrs. */
export function effectivePara(styles: StyleSheet, attrs: Props, numbering: NumberingDef[], cell?: CellFormat | null): { para: Props; run: RunProps } {
  const resolved = resolveParagraphStyle(styles, attrs.styleId), chainPara = attrs.styleId === 'Normal' && cell ? cell.para : {}
  const para: Props = { ...resolved.para, ...chainPara }
  const numId = attrs.numId ?? para.numId, level = numbering.find(n => n.id === numId)?.levels[attrs.numId ? attrs.numLevel ?? 0 : para.numLevel ?? 0]
  if (level) { para.indentLeft = level.indent; para.indentFirstLine = -level.hanging }
  for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined) para[k] = v
  para.numId = numId ?? null; para.numLevel = attrs.numId ? attrs.numLevel ?? 0 : para.numLevel ?? 0
  const run = { ...resolved.run }
  if (cell) for (const [k, v] of Object.entries(cell.run)) if (v !== undefined) {
    // Table style run formatting sits below the paragraph style: only Normal text shows it.
    if (attrs.styleId === 'Normal' || (run as Props)[k] === undefined) (run as Props)[k] = v
  }
  return { para, run }
}

export interface CellFormat { fill: string | null; borders: Borders; padding: { top: number; right: number; bottom: number; left: number }; run: RunProps; para: ParaProps }
/** What a cell looks like once the table style's bands, header row and grid lines are applied. */
export function cellFormat(styles: StyleSheet, table: PMNode, cell: PMNode, row: number, col: number, rows: number, cols: number): CellFormat {
  const resolved = resolveTableStyle(styles, table.attrs.styleId), t: TableStyleProps = resolved.table, look = table.attrs.look ?? {}
  const header = !!look.firstRow && row === 0, lead = !!look.firstCol && col === 0, band = !!look.bandedRows && (row - (look.firstRow ? 1 : 0)) % 2 === 0 && !header
  const grid: Borders = { ...(t.borders ?? {}), ...(table.attrs.borders ?? {}) }, own: Borders = cell.attrs.borders ?? {}
  const borders: Borders = {
    top: own.top ?? (row === 0 ? grid.top : grid.insideH), bottom: own.bottom ?? (row + cell.attrs.rowspan >= rows ? grid.bottom : grid.insideH),
    left: own.left ?? (col === 0 ? grid.left : grid.insideV), right: own.right ?? (col + cell.attrs.colspan >= cols ? grid.right : grid.insideV)
  }
  return {
    fill: cell.attrs.background ?? (header ? t.headerFill : band ? t.bandFill : undefined) ?? t.fill ?? null, borders,
    padding: { top: 0, right: 5.4, bottom: 0, left: 5.4, ...(t.cellMargins ?? {}), ...(table.attrs.cellMargins ?? {}), ...(cell.attrs.padding ?? {}) },
    run: { ...resolved.run, ...(header && t.headerBold ? { bold: true } : {}), ...(header && t.headerColor ? { color: t.headerColor } : {}), ...(lead && t.firstColBold ? { bold: true } : {}) },
    para: resolved.para
  }
}

export interface GridCell { node: PMNode; row: number; col: number }
/** Lay the cells of a table out on its grid (rowspans push later cells right). Widths are CSS px. */
export function tableGrid(table: PMNode): { cells: GridCell[][]; cols: number; widths: number[] } {
  const until: number[] = [], cells: GridCell[][] = [], widths: number[] = []
  let cols = 0, r = 0
  table.forEach(row => {
    let c = 0
    const line: GridCell[] = []
    row.forEach(cell => {
      while ((until[c] ?? 0) > r) c++
      line.push({ node: cell, row: r, col: c })
      for (let i = 0; i < cell.attrs.colspan; i++) { until[c + i] = r + cell.attrs.rowspan; const w = cell.attrs.colwidth?.[i]; if (w && !widths[c + i]) widths[c + i] = w }
      c += cell.attrs.colspan; cols = Math.max(cols, c)
    })
    cells.push(line); r++
  })
  const given = widths.filter(Boolean), spare = given.length ? given.reduce((a, b) => a + b, 0) / given.length : Math.max(24, 624 / Math.max(1, cols))
  return { cells, cols, widths: Array.from({ length: cols }, (_, i) => widths[i] || spare) }
}

/** Point the entries of contents lists at paragraph ids instead of the bookmarks the file used. */
export function linkGenerated(doc: PMNode): PMNode {
  const anchors = new Map<string, string>()
  let lists = false
  doc.descendants(n => {
    if (n.type.name === 'toc') lists = true
    if (n.type.name !== 'paragraph') return true
    n.forEach(c => { if (c.type.name === 'bookmark') anchors.set(c.attrs.name, n.attrs.id) })
    return false
  })
  if (!lists) return doc
  const visit = (n: PMNode): PMNode => {
    if (n.type.name === 'toc') return n.type.create({ ...n.attrs, entries: (n.attrs.entries as Props[]).map(e => { const to = anchors.get(e.target); return to ? { ...e, target: to } : e }) })
    if (n.isTextblock || n.isLeaf) return n
    const out: PMNode[] = []; n.forEach(c => { out.push(visit(c)) }); return n.copy(Fragment.from(out))
  }
  return visit(doc)
}
