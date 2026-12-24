/** Envelopes and label sheets: common sizes and the sections/tables Word would build for them. Points throughout. */
import type { Node as PMNode } from 'prosemirror-model'
import type { Command } from 'prosemirror-state'
import { schema } from '../model/schema'
import { createDocument, defaultSectionAttrs, docAttrs, newId, textWithTabs, type DocAttrs } from '../model/document'
import { fieldLabel } from './fields'

const mm = (v: number) => Math.round(v * 72 / 25.4 * 100) / 100
export interface EnvelopeSize { id: string; name: string; width: number; height: number }
export const ENVELOPES: EnvelopeSize[] = [
  { id: '10', name: 'Size 10 (4 1/8 x 9 1/2 in)', width: 684, height: 297 }, { id: '6.75', name: 'Size 6 3/4 (3 5/8 x 6 1/2 in)', width: 468, height: 261 },
  { id: 'monarch', name: 'Monarch (3 7/8 x 7 1/2 in)', width: 540, height: 279 }, { id: '9', name: 'Size 9 (3 7/8 x 8 7/8 in)', width: 639, height: 279 },
  { id: '11', name: 'Size 11 (4 1/2 x 10 3/8 in)', width: 747, height: 324 }, { id: '12', name: 'Size 12 (4 3/4 x 11 in)', width: 792, height: 342 }, { id: 'a2', name: 'A2 (4 3/8 x 5 3/4 in)', width: 414, height: 315 },
  { id: 'dl', name: 'DL (110 x 220 mm)', width: mm(220), height: mm(110) }, { id: 'c4', name: 'C4 (229 x 324 mm)', width: mm(324), height: mm(229) }, { id: 'c5', name: 'C5 (162 x 229 mm)', width: mm(229), height: mm(162) },
  { id: 'c6', name: 'C6 (114 x 162 mm)', width: mm(162), height: mm(114) }, { id: 'c65', name: 'C65 (114 x 229 mm)', width: mm(229), height: mm(114) }, { id: 'b5', name: 'B5 (176 x 250 mm)', width: mm(250), height: mm(176) }
]
export interface EnvelopeOptions {
  size: string
  /** Address lines, or the address block field for a merge. */
  delivery: string[] | PMNode
  returnAddress: string[]
  font?: string
  /** Distance of the addresses from the left and top edge; defaults suit the size. */
  deliveryLeft?: number; deliveryTop?: number; returnLeft?: number; returnTop?: number
}
export const envelopeSize = (id: string): EnvelopeSize => { const e = ENVELOPES.find(x => x.id === id); if (!e) throw new Error(`Unknown envelope size: ${id}. Use one of ${ENVELOPES.map(x => x.id).join(', ')}.`); return e }
export function envelopeLayout(o: Pick<EnvelopeOptions, 'size' | 'deliveryLeft' | 'deliveryTop' | 'returnLeft' | 'returnTop'>): { deliveryLeft: number; deliveryTop: number; returnLeft: number; returnTop: number } {
  const s = envelopeSize(o.size)
  return { deliveryLeft: o.deliveryLeft ?? Math.round(s.width * .42), deliveryTop: o.deliveryTop ?? Math.round(s.height * .48), returnLeft: o.returnLeft ?? 28.8, returnTop: o.returnTop ?? 28.8 }
}
const LINE = { delivery: 15, return: 12 }
/** The envelope as a section of its own. The delivery address keeps its place whatever the length of the return address. */
export function envelopeSection(o: EnvelopeOptions): PMNode {
  const size = envelopeSize(o.size), at = envelopeLayout(o)
  const marks = (pt: number) => [schema.marks.font_size.create({ size: pt }), ...(o.font ? [schema.marks.font_family.create({ name: o.font })] : [])]
  const line = (content: PMNode[], pt: number, height: number, attrs = {}) => schema.nodes.paragraph.create({ id: newId('p'), spaceBefore: 0, spaceAfter: 0, lineSpacing: height, lineRule: 'exact', indentLeft: 0, ...attrs }, content.map(n => n.mark(marks(pt))))
  const from = o.returnAddress.filter(l => l.trim())
  const top = [...(from.length ? from : [''])].map(l => line(textWithTabs(l), 10, LINE.return))
  const gap = Math.max(0, at.deliveryTop - at.returnTop - top.length * LINE.return)
  // An address block is one paragraph with line breaks, so "at least" keeps every line visible.
  const to = Array.isArray(o.delivery) ? (o.delivery.length ? o.delivery : ['']).map(textWithTabs) : [[o.delivery]]
  const blocks = to.map((content, i) => line(content, 12, LINE.delivery, { indentLeft: Math.max(0, at.deliveryLeft - at.returnLeft), spaceBefore: i ? 0 : gap }))
  return schema.nodes.section.create({ ...defaultSectionAttrs(), pageWidth: size.width, pageHeight: size.height, orientation: 'landscape', margins: { top: at.returnTop, left: at.returnLeft, right: 28.8, bottom: 14.4, header: 14.4, footer: 7.2, gutter: 0 }, pageNumberStart: 0 }, [...top, ...blocks])
}
/** Word's Add to Document: the envelope becomes page 0, in front of page 1. Replaces an envelope added before. */
export const addEnvelope = (o: EnvelopeOptions): Command => (state, dispatch) => {
  const first = state.doc.firstChild!, previous = first.attrs.pageNumberStart === 0 && state.doc.childCount > 1 && ENVELOPES.some(e => Math.abs(e.width - first.attrs.pageWidth) < 1 && Math.abs(e.height - first.attrs.pageHeight) < 1)
  if (dispatch) {
    const tr = state.tr, section = envelopeSection(o)
    if (previous) tr.replaceWith(0, first.nodeSize, section)
    else { if (first.attrs.breakType !== 'nextPage') tr.setNodeAttribute(0, 'breakType', 'nextPage'); tr.insert(0, section) }
    dispatch(tr.scrollIntoView())
  }
  return true
}

export interface LabelProduct { id: string; name: string; group: 'US Letter' | 'A4' | 'Custom'; pageWidth: number; pageHeight: number; top: number; left: number; width: number; height: number; /** Distance between the left (top) edges of neighbouring labels. */ pitchX: number; pitchY: number; cols: number; rows: number }
const us = (id: string, name: string, cols: number, rows: number, width: number, height: number, left: number, top: number, pitchX: number): LabelProduct => ({ id, name, group: 'US Letter', pageWidth: 612, pageHeight: 792, cols, rows, width, height, left, top, pitchX, pitchY: height })
const a4 = (id: string, name: string, cols: number, rows: number, width: number, height: number, left: number, top: number, pitchX: number): LabelProduct => ({ id, name, group: 'A4', pageWidth: 595.3, pageHeight: 841.9, cols, rows, width, height, left, top, pitchX, pitchY: height })
/** Avery's published sheet geometry; the A4 sheets agree with Word's own label list. */
export const LABELS: LabelProduct[] = [
  us('5160', '5160 / 8160 Address, 1 x 2 5/8 in', 3, 10, 189, 72, 13.5, 36, 198), us('5161', '5161 / 8161 Address, 1 x 4 in', 2, 10, 288, 72, 11.25, 36, 301.5), us('5162', '5162 / 8162 Address, 1 1/3 x 4 in', 2, 7, 288, 96, 11.25, 60, 301.5),
  us('5163', '5163 / 8163 Shipping, 2 x 4 in', 2, 5, 288, 144, 11.25, 36, 301.5), us('5164', '5164 / 8164 Shipping, 3 1/3 x 4 in', 2, 3, 288, 240, 11.25, 36, 301.5), us('5167', '5167 / 8167 Return address, 1/2 x 1 3/4 in', 4, 20, 126, 36, 20.25, 36, 148.5),
  us('5366', '5366 / 8366 File folder, 2/3 x 3 7/16 in', 2, 15, 247.5, 48, 38.25, 36, 288), us('5371', '5371 / 8371 Business card, 2 x 3 1/2 in', 2, 5, 252, 144, 54, 36, 252),
  a4('L7159', 'L7159 Address, 63.5 x 33.9 mm', 3, 8, 180, 96, 20.4, 37, 187.2), a4('L7160', 'L7160 Address, 63.5 x 38.1 mm', 3, 7, 180, 108, 20.4, 42.9, 187.2), a4('L7161', 'L7161 Address, 63.5 x 46.6 mm', 3, 6, 180, 132, 20.4, 25, 187.2),
  a4('L7162', 'L7162 Address, 99.1 x 33.9 mm', 2, 8, 280.8, 96, 13.2, 36.9, 288), a4('L7163', 'L7163 Address, 99.1 x 38.1 mm', 2, 7, 280.8, 108, 13.2, 42.9, 288), a4('L7164', 'L7164 Shipping, 63.5 x 72 mm', 3, 4, 180, 204, 20.4, 12.9, 187.2),
  a4('L7165', 'L7165 Shipping, 99.1 x 67.7 mm', 2, 4, 280.8, 192, 13.2, 36.75, 288), a4('L7166', 'L7166 Shipping, 99.1 x 93.1 mm', 2, 3, 280.8, 264, 13.2, 25, 288), a4('L7173', 'L7173 Shipping, 99.1 x 57 mm', 2, 5, 280.8, 161.55, 13.2, 17, 288),
  a4('L7651', 'L7651 Mini, 38.1 x 21.2 mm', 5, 13, 108, 60, 13.2, 30.85, 115.2), a4('L7654', 'L7654 Mini, 45.7 x 25.4 mm', 4, 10, 129.6, 72, 27.6, 60.7, 136.8), a4('L7636', 'L7636 Mini, 45.7 x 21.2 mm', 4, 12, 129.6, 60, 27.6, 60.85, 136.8)
]
export const labelProduct = (id: string): LabelProduct => { const p = LABELS.find(x => x.id.toLowerCase() === id.toLowerCase()); if (!p) throw new Error(`Unknown label product: ${id}. Use one of ${LABELS.map(x => x.id).join(', ')}.`); return p }
/** Why a (custom) label sheet cannot work, or null. */
export function labelProblem(p: LabelProduct): string | null {
  const all = [p.pageWidth, p.pageHeight, p.width, p.height, p.pitchX, p.pitchY, p.cols, p.rows]
  if (all.some(v => !Number.isFinite(v) || v <= 0) || p.top < 0 || p.left < 0) return 'Every size must be greater than zero.'
  if (p.pitchX < p.width - .01 || p.pitchY < p.height - .01) return 'The pitch cannot be smaller than the label.'
  if (p.left + p.pitchX * (p.cols - 1) + p.width > p.pageWidth + .5) return 'The labels are wider than the page.'
  if (p.top + p.pitchY * (p.rows - 1) + p.height > p.pageHeight + .5) return 'The labels are taller than the page.'
  return null
}
const px = (pt: number) => pt * 96 / 72
const tidy = { spaceBefore: 0, spaceAfter: 0 }
const labelText = (lines: string[]): PMNode[] => (lines.length ? lines : ['']).map(l => schema.nodes.paragraph.create({ ...tidy, lineSpacing: 1, lineRule: 'auto', indentLeft: 4.5, indentRight: 4.5 }, textWithTabs(l)))
/**
 * A sheet as one fixed table: labels in the even columns, gutters in the odd ones. `cell(i)` gives label i
 * (0-based, across then down) its paragraphs; null leaves it empty.
 */
export function labelSection(p: LabelProduct, cell: (index: number) => PMNode[] | null): PMNode {
  const problem = labelProblem(p); if (problem) throw new Error(problem)
  const gapX = p.pitchX - p.width, gapY = p.pitchY - p.height, gutter = gapX > .05
  const fresh = (blocks: PMNode[]) => blocks.map(b => b.type.name === 'paragraph' ? b.type.create({ ...b.attrs, id: newId('p') }, b.content) : b)
  const td = (width: number, blocks: PMNode[] | null) => schema.nodes.table_cell.create({ colwidth: [px(width)], vAlign: 'center', padding: { top: 0, right: .75, bottom: 0, left: .75 } }, blocks?.length ? fresh(blocks) : [schema.nodes.paragraph.create({ ...tidy, id: newId('p') })])
  const tr = (height: number, make: (col: number) => PMNode[] | null) => schema.nodes.table_row.create({ height, heightRule: 'exact', cantSplit: true }, Array.from({ length: p.cols }, (_, c) => [...(c && gutter ? [td(gapX, null)] : []), td(p.width, make(c))]).flat())
  const rows: PMNode[] = []
  for (let r = 0; r < p.rows; r++) { if (r && gapY > .05) rows.push(tr(gapY, () => null)); rows.push(tr(p.height, c => cell(r * p.cols + c))) }
  const none = { style: 'none', width: 0, color: '#000000' }, borders = Object.fromEntries(['top', 'right', 'bottom', 'left', 'insideH', 'insideV'].map(k => [k, none]))
  const table = schema.nodes.table.create({ id: newId('t'), styleId: 'TableNormal', layout: 'fixed', borders, cellMargins: { top: 0, right: .75, bottom: 0, left: .75 }, look: { firstRow: false, lastRow: false, firstCol: false, lastCol: false, bandedRows: false, bandedCols: false } }, rows)
  // Word needs a paragraph after a table. One point high, it still fits under the last row.
  const tail = schema.nodes.paragraph.create({ ...tidy, id: newId('p'), lineSpacing: 1, lineRule: 'exact' })
  return schema.nodes.section.create({ ...defaultSectionAttrs(), pageWidth: p.pageWidth, pageHeight: p.pageHeight, margins: { top: p.top, left: p.left, right: 0, bottom: 0, header: 0, footer: 0, gutter: 0 } }, [table, tail])
}
/** The same address on every label, or on one label (row and column from 1). */
export const labelsWithText = (p: LabelProduct, lines: string[], only?: { row: number; col: number }): PMNode => labelSection(p, i => !only || i === (only.row - 1) * p.cols + only.col - 1 ? labelText(lines) : null)

const nextField = (): PMNode => schema.nodes.field.create({ fieldType: 'NEXT', instruction: 'NEXT', result: fieldLabel('NEXT', 'NEXT') })
const isNext = (n: PMNode): boolean => n.type.name === 'field' && String(n.attrs.fieldType).toUpperCase() === 'NEXT'
/** Merge main document for labels: every label after the first starts with Next Record. */
export const labelTemplate = (p: LabelProduct, first: PMNode[]): PMNode => labelSection(p, i => i ? withNext(first) : first)
function withNext(blocks: PMNode[]): PMNode[] {
  const [head, ...rest] = blocks.length ? blocks : labelText([''])
  return head.type.name === 'paragraph' ? [head.type.create(head.attrs, [nextField(), ...head.children.filter(n => !isNext(n))]), ...rest] : [schema.nodes.paragraph.create(tidy, [nextField()]), ...blocks]
}
export const blankLabel = (): PMNode[] => labelText([''])
/** Update Labels: copy the first label of the sheet to all others. False when the document has no label table. */
export const updateLabels: Command = (state, dispatch) => {
  let done = false
  const tr = state.tr
  state.doc.descendants((table, pos) => {
    if (done || table.type.name !== 'table') return !done && !table.isInline
    const first = table.firstChild?.firstChild, firstRow = table.firstChild
    if (!first || !firstRow || firstRow.attrs.heightRule !== 'exact') return false
    const width = (c: PMNode) => ((c.attrs.colwidth as number[] | null) ?? [0]).reduce((a, b) => a + b, 0)
    const blocks = [...first.children], rows = table.children.map((row, r) => row.type.create(row.attrs, row.children.map((c, i) => (r || i) && row.attrs.height === firstRow.attrs.height && Math.abs(width(c) - width(first)) < 2
      ? c.type.create(c.attrs, withNext(blocks).map(b => b.type.name === 'paragraph' ? b.type.create({ ...b.attrs, id: newId('p') }, b.content) : b)) : c)))
    tr.replaceWith(pos + 1, pos + table.nodeSize - 1, rows)
    done = true
    return false
  })
  if (done && dispatch) dispatch(tr)
  return done
}
/** A new document made of one of the sections above, keeping the styles of `from`. */
export function stationeryDocument(section: PMNode, from?: PMNode): PMNode {
  const base = createDocument(undefined, from ? keepLook(docAttrs(from)) : {})
  return base.type.create(base.attrs, [section.attrs.pageNumberStart === 0 ? section.type.create({ ...section.attrs, pageNumberStart: null }, section.content) : section])
}
const keepLook = (a: DocAttrs): Partial<DocAttrs> => ({ styles: a.styles, settings: { ...a.settings, trackChanges: false, protection: null, watermark: null, pageColor: null } })
