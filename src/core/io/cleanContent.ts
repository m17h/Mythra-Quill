/**
 * Content from outside (HTML files, pasted HTML) can carry attributes written by anyone: shapes, charts, controls,
 * notes, generated lists and sections travel as JSON in data attributes. Malformed values are replaced by defaults
 * here, so nothing that draws, edits or exports the document has to cope with them. Valid content is unchanged.
 */
import { Fragment, Slice, type Mark, type Node as PMNode } from 'prosemirror-model'
import { FORMAT_MARKS, schema } from '../model/schema'
import { CONTROL_TYPES } from '../model/controls'
import { assertObjectAttrs } from '../commands/objects'

type Props = Record<string, any>
const isObject = (v: unknown): v is Props => typeof v === 'object' && v !== null && !Array.isArray(v)
const isText = (v: unknown): v is string => typeof v === 'string'
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const oneOf = (v: unknown, values: readonly string[], fallback: string): string => isText(v) && values.includes(v) ? v : fallback
const optional = (o: Props, checks: Record<string, (v: unknown) => boolean>): boolean => Object.entries(checks).every(([k, ok]) => o[k] === undefined || o[k] === null || ok(o[k]))
const objects = (v: unknown): Props[] => Array.isArray(v) ? v.filter(isObject) : []

/** Same type as the attribute's default. Attributes whose default is null are checked per node below. */
function byDefault(attrs: Props, defaults: Props): Props {
  const out: Props = {}
  for (const [k, fallback] of Object.entries(defaults)) {
    const v = attrs[k], ok = fallback === null ? v !== undefined : typeof fallback === 'number' ? isNumber(v) : Array.isArray(fallback) ? Array.isArray(v) : typeof fallback === 'object' ? isObject(v) : typeof v === typeof fallback
    out[k] = ok ? v : fallback
  }
  return out
}
const textOrNull = (v: unknown): string | null => isText(v) ? v : null
const run = (r: Props): boolean => isText(r.text) && optional(r, { link: isText })
function tocAttrs(a: Props): Props {
  const entries = objects(a.entries).filter(e => isText(e.text)).map(e => ({ ...e, level: isNumber(e.level) ? Math.min(9, Math.max(1, Math.round(e.level))) : 1, target: textOrNull(e.target), page: isNumber(e.page) || isText(e.page) ? e.page : null,
    ...(e.pages === undefined ? {} : { pages: isText(e.pages) ? e.pages : '' }), ...(e.runs === undefined ? {} : { runs: objects(e.runs).filter(run) }) }))
  const options = isObject(a.options) && optional(a.options, { label: isText, columns: isNumber }) ? a.options : null
  return { ...a, id: textOrNull(a.id), kind: oneOf(a.kind, ['toc', 'figures', 'index', 'bibliography'], 'toc'), levels: Math.min(9, Math.max(1, Math.round(a.levels))), entries, options }
}
function sectionAttrs(a: Props, defaults: Props): Props {
  const m = a.margins, c = a.columns, l = a.lineNumbers, b = a.pageBorders, positive = (v: unknown): boolean => isNumber(v) && v > 0
  const side = (v: unknown): boolean => isObject(v) && isText(v.style) && isNumber(v.width) && isText(v.color) && (v.space === undefined || isNumber(v.space))
  const size = positive(a.pageWidth) && positive(a.pageHeight) && a.pageWidth <= 1584 * 2 && a.pageHeight <= 1584 * 2, margins = Object.keys(defaults.margins).every(k => isNumber(m[k])) && m.left + m.right < a.pageWidth && m.top + m.bottom < a.pageHeight
  const cols = (v: unknown): boolean => Array.isArray(v) && v.every(x => isObject(x) && positive(x.width) && isNumber(x.space))
  return { ...a, id: textOrNull(a.id), headers: {}, footers: {}, ...(size && margins ? {} : { pageWidth: defaults.pageWidth, pageHeight: defaults.pageHeight, margins: defaults.margins }),
    orientation: oneOf(a.orientation, ['portrait', 'landscape'], 'portrait'), breakType: oneOf(a.breakType, ['nextPage', 'continuous', 'evenPage', 'oddPage', 'nextColumn'], 'nextPage'), vAlign: oneOf(a.vAlign, ['top', 'center', 'bottom', 'both', 'justify'], 'top'),
    columns: Number.isInteger(c.count) && c.count >= 1 && c.count <= 45 && isNumber(c.space) && optional(c, { cols }) ? c : defaults.columns, pageNumberStart: isNumber(a.pageNumberStart) ? a.pageNumberStart : null,
    lineNumbers: isObject(l) && positive(l.countBy) && isNumber(l.start) && isNumber(l.distance) && isText(l.restart) ? l : null,
    pageBorders: isObject(b) && optional(b, { top: side, right: side, bottom: side, left: side, offsetFrom: isText, display: isText }) ? b : null }
}
function controlAttrs(a: Props): Props {
  return { ...a, id: textOrNull(a.id), controlType: oneOf(a.controlType, CONTROL_TYPES, 'text'), dateFormat: textOrNull(a.dateFormat), items: objects(a.items).filter(i => isText(i.text) && isText(i.value)) }
}
function noteAttrs(a: Props): Props {
  let content: unknown[] = []
  try { content = clean(Fragment.from(objects(a.content).map(b => { const n = schema.nodeFromJSON(b); n.check(); return n }))).content.filter(n => n.isBlock).map(n => n.toJSON()) } catch { /* unreadable: an empty note */ }
  return { ...a, id: textOrNull(a.id), kind: oneOf(a.kind, ['footnote', 'endnote'], 'footnote'), content }
}

function cleanMark(m: Mark): Mark | null {
  const defaults = m.type.create().attrs, a = byDefault(m.attrs, defaults)
  if (m.type.name === 'format_change') a.before = objects(a.before).filter(b => { try { return FORMAT_MARKS.includes(b.type) && cleanMark(schema.markFromJSON(b)) !== null } catch { return false } })
  if (m.type.name === 'text_effect') { a.outline = textOrNull(a.outline); a.glow = textOrNull(a.glow) }
  if (m.type.name === 'link' && /^\s*(javascript|vbscript|file|data):/i.test(a.href)) return null
  return m.type.create(a)
}
/** An object that can't be drawn: a plain one with its text, or for a chart its title. */
function plainObject(n: PMNode, marks: readonly Mark[]): PMNode | null {
  if (n.type.name !== 'shape') { const text = n.attrs.title || n.attrs.alt; return isText(text) && text ? schema.text(text, marks) : null }
  return schema.nodes.shape.create({ id: textOrNull(n.attrs.id), text: isText(n.attrs.text) ? n.attrs.text : '' }, null, marks)
}
function cleanNode(n: PMNode): PMNode | null {
  const marks = n.marks.map(cleanMark).filter((m): m is Mark => m !== null)
  if (n.isText) return n.mark(marks)
  const defaults = Object.fromEntries(Object.entries(n.type.spec.attrs ?? {}).map(([k, v]) => [k, (v as { default: unknown }).default])), name = n.type.name
  let a = byDefault(n.attrs, defaults)
  if (name === 'toc') a = tocAttrs(a)
  else if (name === 'section') a = sectionAttrs(a, defaults)
  else if (name === 'content_control') a = controlAttrs(a)
  else if (name === 'footnote') a = noteAttrs(a)
  const made = n.type.create(a, clean(n.content), marks)
  try { assertObjectAttrs(made) } catch { return plainObject(n, marks) }
  return made
}
function clean(content: Fragment): Fragment {
  const out: PMNode[] = []
  content.forEach(n => { const c = cleanNode(n); if (c) out.push(c) })
  return Fragment.from(out)
}
export const cleanContent = clean
export const cleanSlice = (slice: Slice): Slice => new Slice(clean(slice.content), slice.openStart, slice.openEnd)
