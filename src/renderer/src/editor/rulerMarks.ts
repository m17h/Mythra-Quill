/** Marks of a ruler `length` long with its zero at `origin`: eighths of `inch`, numbered every inch, counted from zero in both directions (PURE). */
export interface RulerMark { index: number; at: number; kind: 'number' | 'half' | 'tick' }
export function rulerMarks(origin: number, length: number, inch: number): RulerMark[] {
  const step = inch / 8, out: RulerMark[] = []
  for (let i = Math.ceil(-origin / step - 1e-6); origin + i * step <= length + 1e-6; i++) out.push({ index: i, at: origin + i * step, kind: i % 8 === 0 ? 'number' : i % 4 === 0 ? 'half' : 'tick' })
  return out
}
