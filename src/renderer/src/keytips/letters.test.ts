import { describe, expect, it } from 'vitest'
import { assignLetters, TOP_LETTERS, wordLetters } from './letters'

const ambiguous = (codes: string[]) => codes.some((a, i) => codes.some((b, j) => i !== j && b.startsWith(a)))
describe('KeyTip letters', () => {
  it('uses the letters Word uses', () => {
    expect(TOP_LETTERS.Home).toBe('H')
    expect(assignLetters(['Bold', 'Italic'], n => wordLetters('home', n))).toEqual(['1', '2'])
  })
  it('gives new controls unique codes that never start another', () => {
    const names = ['Bold', 'Bullets', 'Read Aloud', 'Read', 'Accessibility', 'Read', '???', 'Bold']
    const codes = assignLetters(names, n => wordLetters('home', n))
    expect(codes.every(Boolean)).toBe(true)
    expect(new Set(codes).size).toBe(codes.length)
    expect(ambiguous(codes)).toBe(false)
  })
  it('copes with a crowded tab', () => {
    const codes = assignLetters(Array.from({ length: 80 }, (_, i) => `Thing ${i}`), () => undefined)
    expect(codes.filter(Boolean).length).toBe(80)
    expect(ambiguous(codes)).toBe(false)
  })
})
