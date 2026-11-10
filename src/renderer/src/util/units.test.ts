import { describe, expect, it } from 'vitest'
import { formatLength, lineSpacingLabel, parseFontSize, parseLength, parseZoom } from './units'

describe('parseLength', () => {
  it('parses Word-style measurements into points', () => {
    expect(parseLength('1.5 in')).toBeCloseTo(108)
    expect(parseLength('1.5"')).toBeCloseTo(108)
    expect(parseLength('1.5”')).toBeCloseTo(108)
    expect(parseLength('2 cm')).toBeCloseTo(56.693, 2)
    expect(parseLength('10mm')).toBeCloseTo(28.346, 2)
    expect(parseLength('12 pt')).toBe(12)
    expect(parseLength('12pt')).toBe(12)
    expect(parseLength('3 pi')).toBe(36)
    expect(parseLength(' 0,5 in ')).toBeCloseTo(36)
    expect(parseLength('.5in')).toBeCloseTo(36)
    expect(parseLength('-0.25 in')).toBeCloseTo(-18)
  })
  it('uses the default unit for bare numbers', () => {
    expect(parseLength('1')).toBe(72)
    expect(parseLength('2', 'cm')).toBeCloseTo(56.693, 2)
    expect(parseLength('14', 'pt')).toBe(14)
    expect(parseLength(2, 'in')).toBe(144)
  })
  it('rejects invalid input', () => {
    expect(parseLength('')).toBeNull()
    expect(parseLength('abc')).toBeNull()
    expect(parseLength('1 furlong')).toBeNull()
    expect(parseLength('1..2 in')).toBeNull()
    expect(parseLength(Number.NaN)).toBeNull()
  })
})

describe('formatLength', () => {
  it('formats points in the chosen unit', () => {
    expect(formatLength(72)).toBe('1"')
    expect(formatLength(108)).toBe('1.5"')
    expect(formatLength(72, 'cm')).toBe('2.54 cm')
    expect(formatLength(12, 'pt')).toBe('12 pt')
    expect(formatLength(-0.0001, 'in')).toBe('0"')
  })
  it('round-trips through parseLength', () => {
    for (const pt of [0, 18, 36, 54, 72, 90.5]) for (const u of ['in', 'cm', 'mm', 'pt'] as const) expect(parseLength(formatLength(pt, u, 4), u)).toBeCloseTo(pt, 2)
  })
})

describe('parseFontSize / parseZoom / lineSpacingLabel', () => {
  it('parses font sizes to half points within Word limits', () => {
    expect(parseFontSize('12')).toBe(12)
    expect(parseFontSize('10.5')).toBe(10.5)
    expect(parseFontSize('10.3')).toBe(10.5)
    expect(parseFontSize('0.5')).toBeNull()
    expect(parseFontSize('2000')).toBeNull()
    expect(parseFontSize('big')).toBeNull()
  })
  it('parses zoom percentages', () => {
    expect(parseZoom('120')).toBe(1.2)
    expect(parseZoom('75 %')).toBe(0.75)
    expect(parseZoom('5')).toBeNull()
    expect(parseZoom('600')).toBeNull()
    expect(parseZoom('x')).toBeNull()
  })
  it('labels line spacing', () => {
    expect(lineSpacingLabel(1, 'auto')).toBe('Single')
    expect(lineSpacingLabel(2, 'auto')).toBe('Double')
    expect(lineSpacingLabel(12, 'exact')).toBe('Exactly 12 pt')
    expect(lineSpacingLabel(1.15, 'auto')).toBe('Multiple 1.15')
  })
})
