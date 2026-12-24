import type { Command } from 'prosemirror-state'
import { schema } from '../model/schema'
import { docAttrs, newId } from '../model/document'
import { nextSequence, parseFieldCode } from './fields'
import { insertInline } from './insert'
import { ancestorOfType, paragraphAt } from './query'
import { defaultShapeSize, isOpenKind, SHAPE_KINDS } from '../model/shapeGeometry'
import { accentsOf, themeOf } from '../model/themes'
import { CHART_KINDS, checkChartOptions } from '../model/chartData'
import { assertEffects, assertPlacement, assertShapeOptions, assertTextStyle } from './objectChecks'
import { sequenceName } from '../refs/listCodes'
/** Attribute payloads (including JSON imported by tools) are data, never executable markup. */
export function assertObjectAttrs(node: import('prosemirror-model').Node): void {
  const a = node.attrs, type = node.type.name
  if (['image', 'shape', 'chart'].includes(type)) for (const key of ['width', 'height']) if (a[key] !== null && (typeof a[key] !== 'number' || !Number.isFinite(a[key]) || a[key] <= 0 || a[key] > 10000)) throw new Error(`${type} ${key} must be positive points <=10000.`)
  if (type === 'image' || type === 'shape') { assertEffects(a.effects); assertPlacement(a) }
  if (type === 'shape') {
    if (!SHAPE_KINDS.includes(a.kind) || typeof a.text !== 'string' || typeof a.fill !== 'string' || typeof a.stroke !== 'string' || typeof a.strokeWidth !== 'number' || !Number.isFinite(a.strokeWidth) || a.strokeWidth < 0 || a.strokeWidth > 100) throw new Error('Invalid shape kind, text, colors or stroke width.')
    assertShapeOptions(a.options); assertTextStyle(a.textStyle)
  }
  if (type === 'chart') {
    if (!(CHART_KINDS as readonly string[]).includes(a.chartType) || typeof a.title !== 'string' || typeof a.legend !== 'boolean' || !Array.isArray(a.categories) || a.categories.length > 5000 || a.categories.some((v: unknown) => typeof v !== 'string') || !Array.isArray(a.series) || a.series.length > 100) throw new Error('Invalid chart type/categories/series; maximum 100 series and 5000 categories.')
    for (const series of a.series) if (!series || typeof series.name !== 'string' || !Array.isArray(series.values) || series.values.length > 5000 || series.values.some((n: unknown) => typeof n !== 'number' || !Number.isFinite(n))) throw new Error('Each chart series needs a name and up to 5000 finite numeric values.')
    checkChartOptions(a.options)
  }
  if (type === 'equation' && (typeof a.latex !== 'string' || a.latex.length > 10000 || typeof a.display !== 'boolean')) throw new Error('Equation needs LaTeX (<=10000 characters) and a boolean display option.')
  if (type === 'field' && (typeof a.fieldType !== 'string' || typeof a.instruction !== 'string' || typeof a.result !== 'string' || (a.format !== null && typeof a.format !== 'string'))) throw new Error('Field type, instruction, result and format must be text.')
}
export const setNodeAttrsAt = (pos: number, patch: Record<string, unknown>): Command => (state, dispatch) => {
  const node = state.doc.nodeAt(pos)
  if (!node || node.isText) return false
  for (const key of Object.keys(patch)) if (!Object.hasOwn(node.attrs, key)) throw new Error(`Unknown ${node.type.name} attribute: ${key}`)
  assertObjectAttrs(node.type.create({ ...node.attrs, ...patch }, node.content, node.marks))
  if (node.type.name === 'bookmark' && patch.name !== undefined) {
    if (typeof patch.name !== 'string' || !/^[\p{L}_][\p{L}\p{N}_-]{0,39}$/u.test(patch.name)) throw new Error('Invalid bookmark name.')
    let duplicate = false
    state.doc.descendants((n, at) => { if (at !== pos && n.type.name === 'bookmark' && n.attrs.name.toLowerCase() === String(patch.name).toLowerCase()) duplicate = true })
    if (duplicate) throw new Error(`Bookmark already exists: ${patch.name}`)
  }
  if (dispatch) dispatch(state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...patch }))
  return true
}
export const insertBookmark = (name: string): Command => (state, dispatch) => {
  if (!/^[\p{L}_][\p{L}\p{N}_-]{0,39}$/u.test(name)) throw new Error('Bookmark must begin with a letter or underscore and contain at most 40 letters, digits, underscores or hyphens.')
  let exists = false
  state.doc.descendants(n => { if (n.type.name === 'bookmark' && n.attrs.name.toLowerCase() === name.toLowerCase()) exists = true })
  if (exists) throw new Error(`Bookmark already exists: ${name}`)
  if (state.selection.empty) return insertInline(schema.nodes.bookmark.create({ name, kind: 'point' }))(state, dispatch)
  if (!state.selection.$from.parent.inlineContent || !state.selection.$to.parent.inlineContent) return false
  if (dispatch) {
    const { from, to } = state.selection
    dispatch(state.tr.insert(to, schema.nodes.bookmark.create({ name, kind: 'end' })).insert(from, schema.nodes.bookmark.create({ name, kind: 'start' })))
  }
  return true
}
export const insertRangeBookmark = insertBookmark
export const insertCaption = (label: string, text: string, position: 'above' | 'below'): Command => (state, dispatch) => {
  const block = ancestorOfType(state, 'table') ?? paragraphAt(state)
  if (!block) return false
  const counters = new Map<string, number>(), sequence = sequenceName(label)
  if (!/^\p{L}[\p{L}\p{N}_]{0,39}$/u.test(sequence)) throw new Error('A caption label starts with a letter and holds up to 40 letters, digits and spaces.')
  state.doc.nodesBetween(0, position === 'above' ? block.pos : block.pos + block.node.nodeSize, n => { if (n.type.name === 'field' && n.attrs.fieldType === 'SEQ' && !n.marks.some(m => m.type.name === 'deletion')) nextSequence(parseFieldCode(n.attrs.instruction), counters) })
  const number = nextSequence(parseFieldCode(`SEQ ${sequence}`), counters)
  const paragraph = schema.nodes.paragraph.create({ id: newId('p'), styleId: 'Caption' }, [schema.text(`${label} `), schema.nodes.field.create({ fieldType: 'SEQ', instruction: `SEQ ${sequence}`, result: String(number) }), ...(text ? [schema.text(`: ${text}`)] : [])])
  if (dispatch) dispatch(state.tr.insert(position === 'above' ? block.pos : block.pos + block.node.nodeSize, paragraph))
  return true
}
/** New shapes and charts use the document theme's colours unless told otherwise. */
export const insertShape = (kind: string, opts: Record<string, unknown> = {}): Command => {
  if (!SHAPE_KINDS.includes(kind)) throw new Error(`Unknown shape: ${kind}`)
  const make = (extra: Record<string, unknown> = {}) => { const node = schema.nodes.shape.create({ ...extra, ...opts, kind, id: newId('shape') }); assertObjectAttrs(node); return node }
  make()
  return (state, dispatch, view) => { const c = themeOf(docAttrs(state.doc).settings).colors, [width, height] = defaultShapeSize(kind); return insertInline(make({ width, height, fill: isOpenKind(kind) ? 'none' : c.accent1, stroke: isOpenKind(kind) ? c.accent1 : c.dark2, ...(isOpenKind(kind) ? { strokeWidth: 1.5 } : {}) }))(state, dispatch, view) }
}
export const insertChart = (opts: Record<string, unknown> = {}): Command => {
  const make = (extra: Record<string, unknown> = {}) => { const node = schema.nodes.chart.create({ ...opts, ...extra, id: newId('chart') }); assertObjectAttrs(node); return node }
  make()
  return (state, dispatch, view) => { const theme = docAttrs(state.doc).settings.theme, o = opts.options as { colors?: string[] } | null | undefined; return insertInline(make(theme && !o?.colors ? { options: { ...o, colors: accentsOf(theme) } } : {}))(state, dispatch, view) }
}
export const insertEquation = (latex: string, display = false): Command => { const node = schema.nodes.equation.create({ latex, display }); assertObjectAttrs(node); return insertInline(node) }
