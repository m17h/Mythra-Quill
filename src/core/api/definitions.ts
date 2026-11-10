/** Native content builders shared by individual inserts and atomic batches. */
import type { Mark, Node as PMNode } from 'prosemirror-model'
import { schema, PARAGRAPH_ATTRS, FORMAT_MARKS } from '../model/schema'
import { docAttrs, newId, textWithTabs } from '../model/document'
import { findStyleByName } from '../model/styles'
import { validateColumns, validateLineNumbers } from '../commands/sections'
import { createTable } from '../commands/insert'
import { safeHref, validateNode } from './addressing'
import { toolRegistry } from './schemas'
import type { z } from 'zod'

export function styleId(doc: PMNode, name: string, kind = 'paragraph'): string {
  const style = findStyleByName(docAttrs(doc).styles, name)
  if (!style || style.type !== kind) throw new Error(`Unknown ${kind} style: ${name}`)
  return style.id
}
export function assertAttrs(node: PMNode, attrs: Record<string, unknown>, allowId = false): void {
  for (const key of Object.keys(attrs)) if (!Object.hasOwn(node.attrs, key) || (!allowId && ['id', 'markRevision', 'propRevision', 'revision'].includes(key))) throw new Error(`Unknown or protected ${node.type.name} attribute: ${key}`)
  for (const [key, value] of Object.entries(attrs)) {
    if (typeof value === 'number' && !Number.isFinite(value)) throw new Error(`Invalid finite number for ${key}`)
    if (['width', 'height', 'pageWidth', 'pageHeight'].includes(key) && value !== null && (typeof value !== 'number' || value <= 0 || value > 10000)) throw new Error(`Invalid ${key}; expected positive points <=10000.`)
    if (key === 'align' && value !== null && !['left', 'center', 'right', 'justify'].includes(String(value))) throw new Error('Unknown alignment.')
    if (key === 'colwidth' && value !== null && (!Array.isArray(value) || value.some(v => typeof v !== 'number' || !Number.isFinite(v) || v <= 0))) throw new Error('colwidth must contain positive pixel widths.')
    if (key === 'src' && typeof value === 'string') validateNode(schema.nodes.image.create({ src: value }))
    if (['colspan', 'rowspan'].includes(key)) throw new Error('Use table merge/split for spans, not raw cell attributes.')
    if (key === 'margins') {
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Margins must be a points object.')
      for (const [side, n] of Object.entries(value)) if (!['top', 'bottom', 'left', 'right', 'header', 'footer', 'gutter'].includes(side) || typeof n !== 'number' || !Number.isFinite(n) || n < 0 || n > 10000) throw new Error(`Invalid margin: ${side}`)
    }
    if (key === 'lineNumbers') validateLineNumbers(value as import('../model/schema').LineNumbering | null)
    if (key === 'vAlign' && !['top', 'center', 'bottom', 'both'].includes(String(value))) throw new Error('Invalid vertical alignment.')
    if (key === 'columns') {
      validateColumns(value as import('../model/schema').ColumnsDef)
      const c = value as { count?: unknown; space?: unknown; separator?: unknown } | null
      if (!c || typeof c !== 'object' || !Number.isInteger(c.count) || Number(c.count) < 1 || Number(c.count) > 12 || typeof c.space !== 'number' || !Number.isFinite(c.space) || c.space < 0 || typeof c.separator !== 'boolean') throw new Error('Columns need count 1–12, nonnegative space in points and a boolean separator.')
    }
    if (node.type.name === 'section' && ['headers', 'footers'].includes(key)) throw new Error('Use headers_footers for header/footer content.')
    if (key === 'orientation' && !['portrait', 'landscape'].includes(String(value))) throw new Error('Orientation must be portrait or landscape.')
    if (key === 'numLevel' && (!Number.isInteger(value) || Number(value) < 0 || Number(value) > 8)) throw new Error('List level must be an integer 0–8.')
    if (['indentLeft', 'indentRight', 'indentFirstLine', 'spaceBefore', 'spaceAfter', 'lineSpacing'].includes(key) && value !== null && (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > 10000)) throw new Error(`Invalid ${key} (points or line multiple).`)
    if (['keepNext', 'keepLines', 'pageBreakBefore', 'widowControl', 'contextualSpacing', 'suppressLineNumbers', 'titlePage', 'header', 'cantSplit'].includes(key) && value !== null && typeof value !== 'boolean') throw new Error(`${key} must be a boolean or null.`)
    if (key === 'tabs' && value !== null && (!Array.isArray(value) || value.length > 100 || value.some(t => !t || typeof t.pos !== 'number' || !Number.isFinite(t.pos) || !['left', 'center', 'right', 'decimal', 'bar', 'clear'].includes(t.align) || !['none', 'dot', 'hyphen', 'underscore', 'middleDot'].includes(t.leader)))) throw new Error('Invalid tab stops (pos points, align, leader required).')
    if (key === 'dropCap' && value !== null) { const cap = value as { lines?: unknown; type?: unknown }; if (!cap || !Number.isInteger(cap.lines) || Number(cap.lines) < 1 || Number(cap.lines) > 10 || !['drop', 'margin'].includes(String(cap.type))) throw new Error('Drop cap requires 1–10 lines and type drop/margin.') }
  }
}
export function formatMark(type: string, attrs: Record<string, unknown> = {}): Mark {
  if (![...FORMAT_MARKS, 'link'].includes(type)) throw new Error(`Not a formatting mark: ${type}. Use comments/track_changes for annotations.`)
  if (type === 'run_off' && (!Array.isArray(attrs.props) || attrs.props.some(p => !['bold', 'italic', 'underline', 'strike', 'caps', 'small_caps', 'hidden', 'vert_align'].includes(p)))) throw new Error('run_off props must name supported on/off properties.')
  if (type === 'link' && !safeHref(attrs.href)) throw new Error('Links must use http(s), mailto, tel or #bookmark.')
  if (type === 'font_size' && (typeof attrs.size !== 'number' || attrs.size < 1 || attrs.size > 1638)) throw new Error('Font size must be 1–1638 points.')
  if (type === 'font_family' && (typeof attrs.name !== 'string' || attrs.name.length > 200)) throw new Error('Font family name required (<=200 characters).')
  return schema.marks[type].create(attrs)
}
type Content = NonNullable<z.infer<typeof toolRegistry.insert_content.schema>['content']>[number]
export function contentNode(doc: PMNode, item: Content): PMNode {
  if (item.type === 'paragraph') {
    const attrs = { ...item.attrs, id: newId('p'), styleId: item.style ? styleId(doc, item.style) : 'Normal', ...(item.list ? { numId: item.list === 'ordered' ? 'decimal' : item.list, numLevel: item.level ?? 0 } : {}) }
    for (const key of Object.keys(item.attrs ?? {})) if (!PARAGRAPH_ATTRS.includes(key as typeof PARAGRAPH_ATTRS[number]) || ['id', 'styleId', 'markRevision', 'propRevision'].includes(key)) throw new Error(`Unknown or protected paragraph attribute: ${key}`)
    const inline: PMNode[] = []
    for (const run of item.runs ?? [item.text ?? '']) {
      if (typeof run === 'string') inline.push(...textWithTabs(run))
      else {
        const marks = (run.marks ?? []).map(m => formatMark(m.type, m.attrs))
        if (run.bold) marks.push(schema.marks.bold.create()); if (run.italic) marks.push(schema.marks.italic.create()); if (run.link) marks.push(formatMark('link', { href: run.link }))
        inline.push(...textWithTabs(run.text).map(n => n.mark(marks)))
      }
    }
    return validateNode(schema.nodes.paragraph.create(attrs, inline))
  }
  if (item.type === 'table') {
    const t = createTable(item.rows, item.cols, { header: item.header, styleId: item.style ? styleId(doc, item.style, 'table') : undefined })
    if (item.cells && (item.cells.length !== item.rows || item.cells.some(r => r.length !== item.cols))) throw new Error('Table cell matrix must match rows/cols exactly.')
    if (!item.cells) return t
    return schema.nodes.table.create(t.attrs, item.cells.map((r, ri) => schema.nodes.table_row.create(t.child(ri).attrs, r.map((value, ci) => schema.nodes.table_cell.create(t.child(ri).child(ci).attrs, schema.nodes.paragraph.create({ id: newId('p') }, textWithTabs(value)))))))
  }
  if (item.type === 'image') return validateNode(schema.nodes.paragraph.create({ id: newId('p') }, schema.nodes.image.create({ ...item, id: newId('img') })))
  return schema.nodes[item.type].create()
}
