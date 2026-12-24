/** Text of generated content (contents lists, content controls) for formats without a native equivalent. */
import type { Props } from './formatting'

/** The Word field that builds a generated list, or null when it should be written as plain paragraphs. */
export function tocInstruction(a: Props): string | null {
  const kind = a.kind ?? 'toc', options = a.options ?? {}
  if (kind === 'toc') return `TOC \\o "1-${a.levels}"${a.hyperlinks ? ' \\h' : ''}${a.showPageNumbers ? '' : ' \\n "1-9"'} \\z \\u`
  if (kind === 'figures') return `TOC${a.hyperlinks ? ' \\h' : ''} \\z \\c "${String(options.label ?? 'Figure').replace(/"/g, '')}"`
  return null
}
export function tocLine(a: Props, entry: Props): { text: string; page: string } {
  const text = Array.isArray(entry.runs) && entry.runs.length ? entry.runs.map((r: Props) => r.text).join('') : String(entry.text ?? '')
  return { text, page: a.showPageNumbers === false ? '' : String(entry.pages ?? entry.page ?? '') }
}
export function controlText(a: Props): string {
  if (a.controlType === 'checkbox') return a.checked ? '\u2612' : '\u2610'
  return (a.items as { text: string; value: string }[] | undefined)?.find(i => i.value === a.value)?.text || a.value || a.placeholder || ''
}
