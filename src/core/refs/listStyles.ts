/** Paragraph styles of generated lists: missing ones are added when a list is inserted; built-in table looks. */
import type { StyleDef, StyleSheet } from '../model/styles'
import type { ListKind } from './listCodes'

const def = (id: string, name: string, priority: number, para: StyleDef['para'], run?: StyleDef['run']): StyleDef => ({ id, name, type: 'paragraph', basedOn: 'Normal', next: 'Normal', builtin: true, priority, ...(run ? { run } : {}), para })
export function listStyleDef(id: string): StyleDef | null {
  const toc = /^TOC([1-9])$/.exec(id), index = /^Index([1-9])$/.exec(id)
  if (toc) return def(id, `TOC ${toc[1]}`, 39 + Number(toc[1]), { spaceAfter: 5, indentLeft: (Number(toc[1]) - 1) * 12 })
  if (index) return def(id, `Index ${index[1]}`, 49, { spaceAfter: 0, lineSpacing: 1, indentLeft: Number(index[1]) * 12, indentFirstLine: -12 })
  if (id === 'IndexHeading') return def(id, 'Index Heading', 49, { spaceBefore: 12, spaceAfter: 6, keepNext: true }, { bold: true })
  if (id === 'TableofFigures') return def(id, 'Table of Figures', 49, { spaceAfter: 0 })
  if (id === 'Bibliography') return def(id, 'Bibliography', 37, { indentLeft: 36, indentFirstLine: -36 })
  return null
}
/** Style of one list line. */
export const lineStyleId = (kind: ListKind, entry: { level?: number; heading?: boolean }): string => {
  const level = Math.max(1, Math.min(9, entry.level || 1))
  return kind === 'bibliography' ? 'Bibliography' : kind === 'figures' ? 'TableofFigures' : kind === 'index' ? entry.heading ? 'IndexHeading' : `Index${level}` : `TOC${level}`
}
/** The sheet with the styles a list needs; the same object when nothing is missing. */
export function withListStyles(sheet: StyleSheet, ids: Iterable<string>): StyleSheet {
  const add: StyleDef[] = []
  for (const id of new Set(ids)) if (!sheet.styles.some(s => s.id === id)) { const d = listStyleDef(id); if (d) add.push(d) }
  return add.length ? { ...sheet, styles: [...sheet.styles, ...add] } : sheet
}

export interface TocLook { id: string; label: string; leader: string; levels: { para?: StyleDef['para']; run?: StyleDef['run'] }[] }
const levels = (n: number, f: (level: number) => TocLook['levels'][number]) => Array.from({ length: n }, (_, i) => f(i + 1))
/** Word's "Formats" list for tables of contents. "template" leaves the TOC styles alone. */
export const TOC_LOOKS: TocLook[] = [
  { id: 'template', label: 'From template', leader: 'dot', levels: [] },
  { id: 'classic', label: 'Classic', leader: 'none', levels: levels(9, l => l === 1 ? { para: { spaceBefore: 6, spaceAfter: 6, indentLeft: 0 }, run: { bold: true, caps: true } } : { para: { spaceBefore: 0, spaceAfter: 0, indentLeft: (l - 1) * 12 }, run: l === 2 ? { smallCaps: true } : l === 3 ? { italic: true } : { fontSize: 9 } }) },
  { id: 'distinctive', label: 'Distinctive', leader: 'underscore', levels: levels(9, l => ({ para: { spaceBefore: l === 1 ? 6 : 0, spaceAfter: 0, indentLeft: (l - 1) * 12 }, run: l === 1 ? { bold: true, italic: true } : l === 2 ? { bold: true } : {} })) },
  { id: 'fancy', label: 'Fancy', leader: 'none', levels: levels(9, l => l === 1 ? { para: { spaceBefore: 12, spaceAfter: 6, indentLeft: 0, borders: { top: { style: 'single', width: 0.5, color: '#000000' }, bottom: { style: 'single', width: 0.5, color: '#000000' } } }, run: { bold: true, caps: true, charSpacing: 0.5 } } : { para: { spaceBefore: 0, spaceAfter: 0, indentLeft: (l - 2) * 12 }, run: l === 2 ? { bold: true, smallCaps: true } : l === 3 ? { smallCaps: true } : {} }) },
  { id: 'modern', label: 'Modern', leader: 'none', levels: levels(9, l => ({ para: { spaceBefore: l === 1 ? 18 : l === 2 ? 12 : 0, spaceAfter: 0, indentLeft: Math.max(0, l - 3) * 12 }, run: l === 1 ? { bold: true, caps: true, fontSize: 12 } : l === 2 ? { bold: true, fontSize: 10 } : { fontSize: 10 } })) },
  { id: 'formal', label: 'Formal', leader: 'dot', levels: levels(9, l => ({ para: { spaceBefore: l === 1 ? 6 : 0, spaceAfter: l === 1 ? 6 : 0, indentLeft: (l - 1) * 12 }, run: l === 1 ? { bold: true, caps: true, fontSize: 10 } : l === 2 ? { smallCaps: true, fontSize: 10 } : l === 3 ? { italic: true, fontSize: 10 } : { fontSize: 9 } })) },
  { id: 'simple', label: 'Simple', leader: 'none', levels: levels(9, l => ({ para: { spaceBefore: 0, spaceAfter: 0, indentLeft: (l - 1) * 12 }, run: {} })) }
]
export function applyTocLook(sheet: StyleSheet, id: string): StyleSheet {
  const look = TOC_LOOKS.find(l => l.id === id)
  if (!look?.levels.length) return sheet
  const full = withListStyles(sheet, look.levels.map((_, i) => `TOC${i + 1}`))
  return { ...full, styles: full.styles.map(s => { const m = /^TOC([1-9])$/.exec(s.id); const l = m && look.levels[Number(m[1]) - 1]; return l ? { ...s, para: l.para ?? {}, run: l.run ?? {} } : s }) }
}
