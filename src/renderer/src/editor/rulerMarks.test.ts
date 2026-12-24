import { describe, expect, it } from 'vitest'
import { rulerMarks } from './rulerMarks'
const numbers = (origin: number, length: number, inch: number) => rulerMarks(origin, length, inch).filter(m => m.kind === 'number').map(m => [m.index / 8, Math.round(m.at)])
describe('ruler marks', () => {
  it('numbers every inch from the margin, whatever the margin is', () => {
    expect(numbers(72, 612, 72)).toEqual([[-1, 0], [0, 72], [1, 144], [2, 216], [3, 288], [4, 360], [5, 432], [6, 504], [7, 576]])
    expect(numbers(59.5, 200, 72)).toEqual([[0, 60], [1, 132]])
    expect(numbers(127, 330, 96)).toEqual([[-1, 31], [0, 127], [1, 223], [2, 319]])
  })
  it('stays on the paper', () => {
    const m = rulerMarks(59.5, 200, 72)
    expect(m[0].at).toBeGreaterThanOrEqual(0); expect(m.at(-1)!.at).toBeLessThanOrEqual(200); expect(m.filter(x => x.kind === 'half').length).toBe(3)
  })
})
