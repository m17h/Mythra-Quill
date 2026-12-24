import { describe, expect, it } from 'vitest'
import { addMonths, monthDays, weekStart } from './calendar'

const iso = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`
describe('date picker calendar', () => {
  it('shows six whole weeks from the first day of the week', () => {
    const sunday = monthDays(new Date(2026, 11, 24), 0), monday = monthDays(new Date(2026, 1, 1), 1)
    expect(sunday).toHaveLength(42); expect(iso(sunday[0])).toBe('2026-11-29'); expect(iso(sunday[41])).toBe('2027-1-9')
    expect(iso(monday[0])).toBe('2026-1-26')
  })
  it('keeps the day when moving by month, or uses the last day of a shorter month', () => {
    expect(iso(addMonths(new Date(2028, 0, 31), 1))).toBe('2028-2-29')
    expect(iso(addMonths(new Date(2026, 0, 15), -1))).toBe('2025-12-15')
  })
  it('follows the region for the first day of the week', () => { expect(weekStart('en-US')).toBe(0); expect(weekStart('de-DE')).toBe(1); expect(weekStart('not a locale!')).toBe(0) })
})
