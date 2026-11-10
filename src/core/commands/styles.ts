import type { Command, EditorState, Transaction } from 'prosemirror-state'
import { docAttrs, newId } from '../model/document'
import type { StyleDef, ParaProps, RunProps } from '../model/styles'
import type { NumberingDef } from '../model/numbering'
import { FORMAT_MARKS, PARAGRAPH_ATTRS } from '../model/schema'
import { schema, type BlockJSON } from '../model/schema'
import type { Node as PMNode } from 'prosemirror-model'
import { formattingAt, selectedParagraphs } from './query'

export const createStyle = (def: StyleDef): Command => (state, dispatch) => {
  const sheet = docAttrs(state.doc).styles
  if (!def.id || !def.name.trim() || sheet.styles.some(s => s.id === def.id || s.name.toLowerCase() === def.name.toLowerCase())) throw new Error('Style id and name must be nonempty and unique.')
  if (def.basedOn && !sheet.styles.some(s => s.id === def.basedOn)) throw new Error(`Base style not found: ${def.basedOn}`)
  if (dispatch) dispatch(state.tr.setDocAttribute('styles', { ...sheet, styles: [...sheet.styles, def] }))
  return true
}
export const updateStyle = (id: string, patch: Partial<StyleDef>): Command => (state, dispatch) => {
  const sheet = docAttrs(state.doc).styles, current = sheet.styles.find(s => s.id === id)
  if (!current) return false
  if (patch.id && patch.id !== id) throw new Error('Style ids are stable; create a new style instead.')
  const merged = { ...current, ...patch, run: { ...current.run, ...patch.run }, para: { ...current.para, ...patch.para }, table: { ...current.table, ...patch.table } }
  if (sheet.styles.some(s => s.id !== id && s.name.toLowerCase() === merged.name.toLowerCase())) throw new Error('Style name must be unique.')
  const seen = new Set([id]); let base = merged.basedOn
  while (base) { if (seen.has(base)) throw new Error('Style inheritance would form a cycle.'); seen.add(base); const def = sheet.styles.find(s => s.id === base); if (!def) throw new Error(`Base style not found: ${base}`); base = def.basedOn }
  if (dispatch) dispatch(state.tr.setDocAttribute('styles', { ...sheet, styles: sheet.styles.map(s => s.id === id ? merged : s) }))
  return true
}
export const deleteStyle = (id: string): Command => (state, dispatch) => {
  if (id === 'Normal') throw new Error('Normal is the document fallback and cannot be deleted.')
  const sheet = docAttrs(state.doc).styles, def = sheet.styles.find(s => s.id === id)
  if (!def) return false
  const fallback = def.basedOn ?? 'Normal'
  if (dispatch) {
    const tr = state.tr.setDocAttribute('styles', { ...sheet, styles: sheet.styles.filter(s => s.id !== id).map(s => ({ ...s, ...(s.basedOn === id ? { basedOn: fallback } : {}), ...(s.next === id ? { next: fallback } : {}) })) })
    state.doc.descendants((n, pos) => {
      if (n.attrs.styleId === id) tr.setNodeAttribute(pos, 'styleId', fallback)
      if (n.isInline) for (const m of n.marks) if (m.type.name === 'char_style' && m.attrs.styleId === id) tr.removeMark(pos, pos + n.nodeSize, m)
      // Header/footer and note bodies are schema JSON attrs, not children of the main tree.
      const rewrite = (node: PMNode): PMNode => {
        const marks = node.marks.filter(m => !(m.type.name === 'char_style' && m.attrs.styleId === id))
        if (node.isText) return node.mark(marks)
        const content: PMNode[] = []; node.forEach(child => content.push(rewrite(child)))
        return node.type.create({ ...node.attrs, ...(node.attrs.styleId === id ? { styleId: fallback } : {}) }, content, marks)
      }
      const blocks = (value: BlockJSON[]) => value.map(b => rewrite(schema.nodeFromJSON(b)).toJSON())
      if (n.type.name === 'section') for (const kind of ['headers', 'footers']) {
        const value = Object.fromEntries(Object.entries(n.attrs[kind] as Record<string, BlockJSON[]>).map(([variant, body]) => [variant, blocks(body)]))
        if (JSON.stringify(value) !== JSON.stringify(n.attrs[kind])) tr.setNodeAttribute(pos, kind, value)
      }
      if (n.type.name === 'footnote') { const value = blocks(n.attrs.content); if (JSON.stringify(value) !== JSON.stringify(n.attrs.content)) tr.setNodeAttribute(pos, 'content', value) }
    })
    dispatch(tr)
  }
  return true
}
function captured(state: EditorState): { run: RunProps; para: ParaProps } {
  const fmt = formattingAt(state), para = selectedParagraphs(state)[0]?.node
  const { styleId: _s, charStyleId: _c, link: _l, align, numId, numLevel, lineSpacing, lineRule, spaceBefore, spaceAfter, indentLeft, indentRight, indentFirstLine, ...run } = fmt
  const props = Object.fromEntries(Object.entries(para?.attrs ?? {}).filter(([k, v]) => v != null && !['id', 'styleId'].includes(k)))
  return { run, para: { align, ...(numId ? { numId } : {}), numLevel, lineSpacing, lineRule: lineRule as ParaProps['lineRule'], spaceBefore, spaceAfter, indentLeft, indentRight, indentFirstLine, ...props } }
}
function clearDirect(state: EditorState, tr: Transaction, id: string): void {
  for (const { node, pos } of selectedParagraphs(state)) {
    const attrs: Record<string, unknown> = { ...node.attrs, styleId: id }
    for (const key of PARAGRAPH_ATTRS) if (!['id', 'styleId', 'numId', 'numLevel'].includes(key)) attrs[key] = null
    tr.setNodeMarkup(pos, undefined, attrs)
    for (const name of FORMAT_MARKS) tr.removeMark(pos + 1, pos + node.nodeSize - 1, state.schema.marks[name])
  }
}
export const updateStyleFromSelection = (id: string): Command => (state, dispatch) => {
  const sheet = docAttrs(state.doc).styles, def = sheet.styles.find(s => s.id === id)
  if (!def) return false
  if (dispatch) { const tr = state.tr.setDocAttribute('styles', { ...sheet, styles: sheet.styles.map(s => s.id === id ? { ...s, ...captured(state) } : s) }); clearDirect(state, tr, id); dispatch(tr) }
  return true
}
export const newStyleFromSelection = (name: string): Command => (state, dispatch) => {
  const def: StyleDef = { id: newId('style'), name, type: 'paragraph', basedOn: 'Normal', quick: true, ...captured(state) }
  return createStyle(def)(state, dispatch ? tr => { clearDirect(state, tr, def.id); dispatch(tr) } : undefined)
}
export const setNumberingDef = (def: NumberingDef): Command => (state, dispatch) => {
  if (!def.id || !Array.isArray(def.levels) || !def.levels.length || def.levels.length > 9 || !['bullet', 'ordered', 'multilevel'].includes(def.kind)) throw new Error('Numbering needs an id, a valid kind and 1–9 levels.')
  for (const level of def.levels) {
    if (!level || typeof level.text !== 'string' || level.text.length > 200 || !['decimal', 'decimalZero', 'lowerLetter', 'upperLetter', 'lowerRoman', 'upperRoman', 'bullet', 'none'].includes(level.format) || !Number.isInteger(level.start) || level.start < 0 || level.start > 1000000 || !Number.isFinite(level.indent) || !Number.isFinite(level.hanging)) throw new Error('Invalid numbering level: format, text, integer start, indent and hanging are required.')
  }
  if (dispatch) dispatch(state.tr.setDocAttribute('numbering', [...docAttrs(state.doc).numbering.filter(d => d.id !== def.id), def]))
  return true
}

