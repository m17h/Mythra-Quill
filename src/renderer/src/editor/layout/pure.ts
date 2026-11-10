/** Small pure helpers: header/footer resolution, note numbering, list label layout. */
import type { Node as PMNode } from 'prosemirror-model'
import type { BlockJSON, SectionAttrs } from '@core/model/schema'
import type { LevelDef } from '@core/model/numbering'
import type { Variant } from './plan'

export type HFKind = 'headers' | 'footers'

/**
 * Effective header/footer blocks for a section + variant, following Word "Link to Previous": a missing
 * variant inherits from the closest previous section that defines it. Returns the defining section index
 * (`source`) so edits can be written where the content lives; `source` = -1 when nothing defines it.
 */
export function resolveHeaderFooter(sections: Pick<SectionAttrs, 'headers' | 'footers'>[], index: number, kind: HFKind, variant: Variant): { blocks: BlockJSON[] | null; source: number } {
  for (let i = Math.min(index, sections.length - 1); i >= 0; i--) {
    const set = sections[i]?.[kind] ?? {}
    const v = (set as Record<string, BlockJSON[] | undefined>)[variant]
    if (v !== undefined) return { blocks: v, source: i }
  }
  return { blocks: null, source: -1 }
}

/** Footnote / endnote reference numbers by position, numbered per kind in document order. */
export function noteNumbers(doc: PMNode): Map<number, { number: number; kind: 'footnote' | 'endnote'; id: string }> {
  const counters = { footnote: 0, endnote: 0 }
  const out = new Map<number, { number: number; kind: 'footnote' | 'endnote'; id: string }>()
  doc.descendants((n, pos) => {
    if (n.type.name === 'footnote') {
      const kind = n.attrs.kind === 'endnote' ? 'endnote' : 'footnote'
      out.set(pos, { number: ++counters[kind], kind, id: (n.attrs.id as string) ?? `note-${pos}` })
      return false
    }
    return !n.isLeaf
  })
  return out
}

/** Word formats endnotes as lower roman by default and footnotes as decimal. */
export function noteLabel(number: number, kind: 'footnote' | 'endnote'): string {
  if (kind === 'footnote') return String(number)
  const table: [number, string][] = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]
  let n = number, s = ''
  for (const [v, r] of table) while (n >= v) { s += r; n -= v }
  return s
}

/** How a list label box is laid out inside the hanging indent (all pt). */
export function listLabelLayout(level: Pick<LevelDef, 'hanging' | 'align' | 'suffix'>): { minWidth: number; textAlign: 'left' | 'center' | 'right'; suffix: 'tab' | 'space' | 'nothing'; paddingRight: number } {
  const suffix = level.suffix ?? 'tab'
  const hanging = Math.max(0, level.hanging)
  if (suffix !== 'tab') return { minWidth: 0, textAlign: 'left', suffix, paddingRight: suffix === 'space' ? 3 : 0 }
  // Right/center aligned numbers hang off their position; keep a small gap before the text.
  const textAlign = level.align === 'right' ? 'right' : level.align === 'center' ? 'center' : 'left'
  return { minWidth: hanging, textAlign, suffix, paddingRight: textAlign === 'left' ? 0 : Math.min(6, hanging / 3) }
}

/**
 * Text columns of a section (Word w:cols) as boxes relative to the text-area left edge, in the unit of
 * `textWidth` (`scale` converts the stored points into that unit). Unequal columns use `cols`.
 */
export function sectionColumns(columns: SectionAttrs['columns'] | null | undefined, textWidth: number, scale = 1): { x: number; width: number }[] {
  const count = Math.max(1, Math.min(45, Math.round(Number(columns?.count) || 1)))
  if (count <= 1 || !columns) return [{ x: 0, width: textWidth }]
  if (columns.equalWidth === false && Array.isArray(columns.cols) && columns.cols.length === count) {
    let x = 0
    return columns.cols.map(c => { const box = { x, width: Math.max(1, c.width * scale) }; x += (c.width + (c.space || 0)) * scale; return box })
  }
  const space = Math.max(0, Number(columns.space ?? 36)) * scale
  const width = Math.max(1, (textWidth - space * (count - 1)) / count)
  return Array.from({ length: count }, (_, i) => ({ x: i * (width + space), width }))
}

/** Fonts browsers cannot map like Word does (symbol fonts); bullets are stored as Unicode glyphs. */
export const isSymbolFont = (f?: string): boolean => !!f && /^(symbol|wingdings|webdings)/i.test(f)

const AUTHOR_COLORS = ['#c00000', '#2b579a', '#7a3e9d', '#107c10', '#ca5010', '#008272', '#b4009e', '#5c2e91']
/** Stable revision colour per author (Word "By author"). */
export function authorColor(author: string): string {
  let h = 0
  for (let i = 0; i < author.length; i++) h = (h * 31 + author.charCodeAt(i)) >>> 0
  return AUTHOR_COLORS[h % AUTHOR_COLORS.length]
}

const FORMAT_NAMES: Record<string, string> = { bold: 'Bold', italic: 'Italic', underline: 'Underline', strike: 'Strikethrough', caps: 'All caps', small_caps: 'Small caps', hidden: 'Hidden', highlight: 'Highlight', text_color: 'Font color', char_spacing: 'Spacing', char_style: 'Character style' }
interface MarkLike { type: string; attrs?: Record<string, unknown> }
/** Word-like description of a tracked run-formatting change ("Formatted: Bold, Not Italic, Font: 14 pt"). */
export function describeFormatChange(before: MarkLike[], after: MarkLike[]): string {
  const FORMAT = new Set(['bold', 'italic', 'underline', 'strike', 'vert_align', 'font_family', 'font_size', 'text_color', 'highlight', 'caps', 'small_caps', 'hidden', 'char_spacing', 'char_style'])
  const b = new Map(before.filter(m => FORMAT.has(m.type)).map(m => [m.type, m]))
  const a = new Map(after.filter(m => FORMAT.has(m.type)).map(m => [m.type, m]))
  const parts: string[] = []
  const label = (m: MarkLike): string => {
    switch (m.type) {
      case 'font_size': return `Font: ${m.attrs?.size} pt`
      case 'font_family': return `Font: ${m.attrs?.name}`
      case 'vert_align': return m.attrs?.value === 'subscript' ? 'Subscript' : 'Superscript'
      case 'char_style': return `Style: ${m.attrs?.styleId}`
      default: return FORMAT_NAMES[m.type] ?? m.type
    }
  }
  for (const [k, m] of a) if (!b.has(k) || JSON.stringify(b.get(k)!.attrs ?? {}) !== JSON.stringify(m.attrs ?? {})) parts.push(label(m))
  for (const [k, m] of b) if (!a.has(k)) parts.push(k === 'font_size' || k === 'font_family' || k === 'char_style' || k === 'text_color' ? `${label(m)} (removed)` : `Not ${label(m)}`)
  return parts.length ? `Formatted: ${parts.join(', ')}` : 'Formatted'
}
