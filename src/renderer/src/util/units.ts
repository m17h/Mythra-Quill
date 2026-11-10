/**
 * Measurement parsing/formatting for dialogs and ribbon spinners. Model values are points.
 * Accepts Word-style input: "1.5 in", '1.5"', "2 cm", "12 pt", "10mm", "3 pi", "0.5" (default unit).
 */
export type Unit = 'in' | 'cm' | 'mm' | 'pt' | 'pi' | 'px' | 'li'

const PT_PER: Record<Unit, number> = { in: 72, cm: 72 / 2.54, mm: 72 / 25.4, pt: 1, pi: 12, px: 0.75, li: 12 }
const ALIASES: Record<string, Unit> = {
  in: 'in', inch: 'in', inches: 'in', '"': 'in', '”': 'in', '″': 'in',
  cm: 'cm', mm: 'mm', pt: 'pt', pts: 'pt', point: 'pt', points: 'pt', pi: 'pi', pica: 'pi', picas: 'pi', px: 'px', li: 'li', line: 'li', lines: 'li'
}

/** Parse a length into points. Returns null for invalid input. */
export function parseLength(input: string | number, defaultUnit: Unit = 'in'): number | null {
  if (typeof input === 'number') return Number.isFinite(input) ? input * PT_PER[defaultUnit] : null
  const m = /^\s*([-+]?(?:\d+(?:[.,]\d*)?|[.,]\d+))\s*([a-z"”″]*)\s*$/i.exec(input)
  if (!m) return null
  const value = Number(m[1].replace(',', '.'))
  if (!Number.isFinite(value)) return null
  const unitText = m[2].toLowerCase()
  const unit = unitText ? ALIASES[unitText] : defaultUnit
  if (!unit) return null
  return value * PT_PER[unit]
}

/** Format points in a unit, Word-style: "1\"" / "2.54 cm" / "12 pt". */
export function formatLength(pt: number, unit: Unit = 'in', digits = 2): string {
  const v = pt / PT_PER[unit]
  const rounded = Number(v.toFixed(digits))
  const text = String(Object.is(rounded, -0) ? 0 : rounded)
  return unit === 'in' ? `${text}"` : `${text} ${unit}`
}

/** Parse a font size ("12", "10.5", "12 pt"); Word allows 1..1638 in half points. */
export function parseFontSize(input: string): number | null {
  const v = parseLength(input, 'pt')
  if (v === null || v < 1 || v > 1638) return null
  return Math.round(v * 2) / 2
}

/** Parse a zoom percentage ("120", "120%") into a zoom factor (1 = 100%). */
export function parseZoom(input: string): number | null {
  const m = /^\s*(\d+(?:\.\d+)?)\s*%?\s*$/.exec(input)
  if (!m) return null
  const pct = Number(m[1])
  if (pct < 10 || pct > 500) return null
  return pct / 100
}

/**
 * Paragraph line spacing from the dialog: rule + value. "Multiple" values are line multiples, "exactly"
 * and "at least" are points.
 */
export function lineSpacingLabel(lineSpacing: number, lineRule: string): string {
  if (lineRule === 'exact') return `Exactly ${lineSpacing} pt`
  if (lineRule === 'atLeast') return `At least ${lineSpacing} pt`
  return lineSpacing === 1 ? 'Single' : lineSpacing === 1.5 ? '1.5 lines' : lineSpacing === 2 ? 'Double' : `Multiple ${lineSpacing}`
}
