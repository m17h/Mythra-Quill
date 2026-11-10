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

/** Fonts browsers cannot map like Word does (symbol fonts); bullets are stored as Unicode glyphs. */
export const isSymbolFont = (f?: string): boolean => !!f && /^(symbol|wingdings|webdings)/i.test(f)
