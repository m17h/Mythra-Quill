/**
 * Line numbering (Word w:lnNumType). PURE: assigns numbers to measured lines of a section.
 * Lines of paragraphs with suppressLineNumbers are skipped (not counted); tables, headers, footers and
 * notes are never numbered (the caller only passes body paragraph lines).
 */
import type { LineNumbering } from '@core/model/schema'

export interface NumberLine { pos: number; top: number; bottom: number; suppressed: boolean; page: number }
export interface NumberLabel { pos: number; top: number; bottom: number; number: number; page: number }

/**
 * Numbers for one section. `carry` = last number of the previous section (for restart 'continuous').
 * Returns the labels to show (multiples of countBy) and the last number used.
 */
export function lineNumberLabels(lines: NumberLine[], cfg: LineNumbering, carry: number | null): { labels: NumberLabel[]; last: number } {
  const start = Math.max(1, Math.round(cfg.start || 1))
  const countBy = Math.max(1, Math.round(cfg.countBy || 1))
  let n = cfg.restart === 'continuous' && carry !== null ? carry : start - 1
  let page = -1
  const labels: NumberLabel[] = []
  for (const l of lines) {
    if (cfg.restart === 'newPage' && l.page !== page) { n = start - 1; page = l.page }
    if (l.suppressed) continue
    n++
    if (n % countBy === 0) labels.push({ pos: l.pos, top: l.top, bottom: l.bottom, number: n, page: l.page })
  }
  return { labels, last: n }
}
