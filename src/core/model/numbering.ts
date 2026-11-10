/**
 * Word-style numbering. Lists are NOT nested nodes: a paragraph joins a list via attrs
 * `numId` (a NumberingDef id in doc.attrs.numbering) + `numLevel` (0-8), exactly like OOXML w:numPr.
 * Restarting numbering = new NumberingDef (copy of levels) with a new id.
 */
import type { Node as PMNode } from 'prosemirror-model'

export type NumFormat = 'decimal' | 'decimalZero' | 'lowerLetter' | 'upperLetter' | 'lowerRoman' | 'upperRoman' | 'bullet' | 'none'
export interface LevelDef {
  format: NumFormat
  /** Label template: '%1.' / '%1.%2.' (placeholders are 1-based level numbers) or the bullet glyph. */
  text: string
  start: number
  /** Left indent of the paragraph text in points. */
  indent: number
  /** Hanging indent (label hangs this far left of the text) in points. */
  hanging: number
  font?: string
  align?: 'left' | 'center' | 'right'
  suffix?: 'tab' | 'space' | 'nothing'
}
export interface NumberingDef {
  id: string
  kind: 'bullet' | 'ordered' | 'multilevel'
  levels: LevelDef[]
  name?: string
}

const BULLETS = ['•', '◦', '▪']
export function bulletLevels(glyphs: string[] = BULLETS): LevelDef[] {
  return Array.from({ length: 9 }, (_, i) => ({ format: 'bullet', text: glyphs[i % glyphs.length], start: 1, indent: 36 * (i + 1), hanging: 18, font: glyphs === BULLETS ? undefined : 'Symbol', suffix: 'tab' }))
}
export function orderedLevels(): LevelDef[] {
  const formats: NumFormat[] = ['decimal', 'lowerLetter', 'lowerRoman']
  return Array.from({ length: 9 }, (_, i) => ({ format: formats[i % 3], text: `%${i + 1}.`, start: 1, indent: 36 * (i + 1), hanging: 18, align: i % 3 === 2 ? 'right' : 'left', suffix: 'tab' }))
}
export function multilevelLevels(): LevelDef[] {
  return Array.from({ length: 9 }, (_, i) => ({ format: 'decimal', text: Array.from({ length: i + 1 }, (_, k) => `%${k + 1}`).join('.') + '.', start: 1, indent: 18 + 25.2 * i + 18, hanging: 18 + 7.2 * i, suffix: 'tab' }))
}

/** Built-in list definitions that every new document has. */
export function defaultNumbering(): NumberingDef[] {
  return [
    { id: 'bullet', kind: 'bullet', name: 'Bullets', levels: bulletLevels() },
    { id: 'decimal', kind: 'ordered', name: 'Numbering', levels: orderedLevels() },
    { id: 'multilevel', kind: 'multilevel', name: 'Multilevel', levels: multilevelLevels() }
  ]
}

export function toRoman(n: number): string {
  if (n <= 0 || n >= 4000) return String(n)
  const table: [number, string][] = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]
  let out = ''
  for (const [v, s] of table) while (n >= v) { out += s; n -= v }
  return out
}
export function toLetters(n: number): string {
  if (n <= 0) return String(n)
  // Word repeats letters after z: a..z, aa..zz, aaa..
  const letter = String.fromCharCode(97 + ((n - 1) % 26))
  return letter.repeat(Math.floor((n - 1) / 26) + 1)
}
export function formatNumber(n: number, format: NumFormat): string {
  switch (format) {
    case 'decimal': return String(n)
    case 'decimalZero': return n < 10 ? `0${n}` : String(n)
    case 'lowerLetter': return toLetters(n)
    case 'upperLetter': return toLetters(n).toUpperCase()
    case 'lowerRoman': return toRoman(n)
    case 'upperRoman': return toRoman(n).toUpperCase()
    default: return ''
  }
}

export interface ListLabel { label: string; level: LevelDef; numId: string; numLevel: number }

/**
 * Compute list labels for every numbered paragraph in document order (including paragraphs in tables).
 * Returns paragraph position -> label. Pure; the renderer decorates from this and IO exports from defs.
 */
export function computeListLabels(doc: PMNode): Map<number, ListLabel> {
  const defs = new Map<string, NumberingDef>(((doc.attrs.numbering ?? []) as NumberingDef[]).map(d => [d.id, d]))
  const counters = new Map<string, number[]>()
  const labels = new Map<number, ListLabel>()
  doc.descendants((node, pos) => {
    if (node.type.name !== 'paragraph') return true
    const numId = node.attrs.numId as string | null
    if (!numId) return false
    const def = defs.get(numId)
    if (!def) return false
    const numLevel = Math.max(0, Math.min(8, (node.attrs.numLevel as number) ?? 0))
    const level = def.levels[numLevel] ?? def.levels[0]
    let c = counters.get(numId)
    if (!c) { c = def.levels.map(l => l.start - 1); counters.set(numId, c) }
    c[numLevel] = (c[numLevel] ?? level.start - 1) + 1
    for (let i = numLevel + 1; i < c.length; i++) c[i] = (def.levels[i]?.start ?? 1) - 1
    const label = level.format === 'bullet' ? level.text : level.format === 'none' ? '' : level.text.replace(/%([1-9])/g, (_, d: string) => {
      const i = Number(d) - 1
      const lv = def.levels[i] ?? level
      const value = i <= numLevel ? Math.max(c![i], lv.start) : lv.start
      return formatNumber(value, i === numLevel ? level.format : lv.format)
    })
    labels.set(pos, { label, level, numId, numLevel })
    return false
  })
  return labels
}
