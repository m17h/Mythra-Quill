/** Table formulas: FORMULA fields computed from the cells around them. */
import type { Command, EditorState, Transaction } from 'prosemirror-state'
import type { Node as PMNode } from 'prosemirror-model'
import { TableMap } from 'prosemirror-tables'
import { schema } from '../model/schema'
import { buildFormulaCode, cellNumber, cellName, evaluateFormula, formatFormula, FormulaError, parseFormula, parseFormulaCode, type Direction, type FormulaContext } from '../refs/formula'
import { referenceTarget } from './fields'
import { ancestorOfType } from './query'

export { buildFormulaCode, parseFormulaCode, NUMBER_FORMATS, FORMULA_FUNCTIONS, cellName } from '../refs/formula'

interface Grid { /** Cells as Word counts them: every row lists its cells, continued ones as blanks. */ rows: { pos: number; own: boolean; col: number }[][] }
/** Computes formulas with shared caches; a formula may use the results of others. */
class Calculator {
  private grids = new Map<PMNode, Grid>()
  private results = new Map<number, string>()
  private busy = new Set<number>()
  constructor(private doc: PMNode) {}
  private grid(table: PMNode): Grid {
    let g = this.grids.get(table)
    if (!g) {
      const map = TableMap.get(table); g = { rows: [] }
      for (let r = 0; r < map.height; r++) { const row: Grid['rows'][number] = []; let last = -1; for (let c = 0; c < map.width; c++) { const pos = map.map[r * map.width + c]; if (pos === last) continue; last = pos; row.push({ pos, own: map.findCell(pos).top === r, col: c }) } g.rows.push(row) }
      this.grids.set(table, g)
    }
    return g
  }
  private number(tableStart: number, cell: { pos: number; own: boolean }, self: number): number | null | undefined {
    if (!cell.own) return undefined
    const at = tableStart + cell.pos, node = this.doc.nodeAt(at)
    if (!node || at <= self && self < at + node.nodeSize) return undefined
    const text = this.text(node, at)
    return text.trim() ? cellNumber(text) : undefined
  }
  private text(cell: PMNode, at: number): string {
    let s = '', paragraphs = 0
    cell.descendants((n, o) => {
      if (n.type.name === 'table') return false
      if (n.type.name === 'paragraph') { if (paragraphs++) s += '\n'; return true }
      if (n.marks.some(m => m.type.name === 'deletion')) return false
      if (n.isText) s += n.text; else if (n.type.name === 'field') s += n.attrs.fieldType === 'FORMULA' ? this.result(at + 1 + o) : n.attrs.result ?? ''; else if (n.type.name === 'tab') s += ' '
      return true
    })
    return s
  }
  result(pos: number): string {
    const cached = this.results.get(pos)
    if (cached !== undefined) return cached
    const node = this.doc.nodeAt(pos)!, code = parseFormulaCode(node.attrs.instruction)
    if (!code) return node.attrs.result
    if (this.busy.has(pos)) throw new FormulaError('!Circular Reference')
    this.busy.add(pos)
    let out: string
    try { out = formatFormula(evaluateFormula(parseFormula(code.expression), this.context(pos)), code.format) }
    catch (e) { if (!(e instanceof FormulaError)) throw e; if (this.busy.size > 1 && e.message === '!Circular Reference') { this.busy.delete(pos); throw e } out = e.unsupported ? node.attrs.result : e.message }
    this.busy.delete(pos)
    this.results.set(pos, out)
    return out
  }
  context(pos: number): FormulaContext {
    const $pos = this.doc.resolve(pos)
    let table: PMNode | null = null, start = 0, cellPos = 0
    for (let d = $pos.depth; d > 0 && !table; d--) if ($pos.node(d).type.name === 'table') { table = $pos.node(d); start = $pos.start(d); cellPos = $pos.before(d + 2) - start }
    const outside = (): never => { throw new FormulaError('!The Formula Not In Table') }
    if (!table) return { positional: outside, range: outside, bookmark: n => this.bookmark(n) }
    const { rows } = this.grid(table), map = TableMap.get(table), here = map.findCell(cellPos)
    const numbers = (cells: { pos: number; own: boolean }[], stopAtBlank: boolean): number[] => { const out: number[] = []; for (const c of cells) { const n = this.number(start, c, pos); if (n === undefined && stopAtBlank && c.own) break; if (typeof n === 'number') out.push(n) } return out }
    const at = (r: number, col: number) => rows[r].find((c, i) => c.col <= col && (rows[r][i + 1]?.col ?? map.width) > col)
    return {
      positional: (dir: Direction) => {
        if (dir === 'LEFT') return numbers(rows[here.top].filter(c => c.col < here.left).reverse(), true)
        if (dir === 'RIGHT') return numbers(rows[here.top].filter(c => c.col >= here.right), true)
        const cells: { pos: number; own: boolean }[] = []
        if (dir === 'ABOVE') for (let r = here.top - 1; r >= 0; r--) cells.push(at(r, here.left)!); else for (let r = here.bottom; r < map.height; r++) cells.push(at(r, here.left)!)
        return numbers(cells, true)
      },
      range: ({ from, to }) => {
        const span = (a: number | null, b: number | null, max: number): [number, number] => a === null || b === null ? [0, max] : [Math.min(a, b), Math.max(a, b)]
        const [r1, r2] = span(from.row, to.row, map.height - 1), [c1, c2] = span(from.col, to.col, map.width - 1)
        return numbers(rows.slice(r1, r2 + 1).flatMap(row => row.slice(c1, c2 + 1)), false)
      },
      bookmark: n => this.bookmark(n)
    }
  }
  private bookmark(name: string): string | undefined { const t = referenceTarget(this.doc, name); return t ? this.doc.textBetween(t.from, t.to, ' ', leaf => leaf.type.name === 'field' ? leaf.attrs.result : '') : undefined }
}

/** Recalculate every formula field (table order does not matter). */
export function refreshFormulas(tr: Transaction): Transaction {
  const doc = tr.doc; let calc: Calculator | null = null
  doc.descendants((n, pos) => {
    if (n.type.name !== 'field') return !n.isLeaf
    if (n.attrs.fieldType !== 'FORMULA' || n.marks.some(m => m.type.name === 'deletion')) return false
    calc ??= new Calculator(doc)
    const result = calc.result(pos)
    if (result !== n.attrs.result) tr.setNodeAttribute(pos, 'result', result)
    return false
  })
  return tr
}
/** Insert a formula at the selection, or replace the formula field there. */
export const insertFormula = (expression: string, format?: string | null): Command => (state, dispatch) => {
  const instruction = buildFormulaCode(expression, format), existing = formulaAt(state)
  if (!state.selection.$from.parent.inlineContent) return false
  parseFormula(expression)
  if (dispatch) {
    const tr = state.tr, marks = existing?.node.marks ?? (state.storedMarks ?? state.selection.$from.marks()).filter(m => m.type.name !== 'link')
    const field = schema.nodes.field.create({ fieldType: 'FORMULA', instruction, format: format ?? null, result: '' }, null, marks)
    if (existing) tr.replaceWith(existing.pos, existing.pos + existing.node.nodeSize, field); else tr.replaceSelectionWith(field, false)
    dispatch(refreshFormulas(tr).scrollIntoView())
  }
  return true
}
export const updateFormulas = (): Command => (state, dispatch) => {
  if (dispatch) { const tr = refreshFormulas(state.tr.setMeta('addToHistory', false).setMeta('quill:origin', 'system')); if (tr.docChanged) dispatch(tr) }
  return true
}
/** Result the formula would have at the selection; throws FormulaError with Word's message. */
export function previewFormula(state: EditorState, expression: string, format?: string | null): string {
  return formatFormula(evaluateFormula(parseFormula(expression), new Calculator(state.doc).context(formulaAt(state)?.pos ?? state.selection.from)), format)
}
export function formulaAt(state: EditorState): { pos: number; node: PMNode; expression: string; format: string | null } | null {
  const { $from } = state.selection
  for (const p of [$from.pos, $from.pos - ($from.nodeBefore?.nodeSize ?? 0)]) { const node = p >= 0 ? state.doc.nodeAt(p) : null; if (node?.type.name === 'field' && node.attrs.fieldType === 'FORMULA') { const c = parseFormulaCode(node.attrs.instruction); if (c) return { pos: p, node, ...c } } }
  return null
}
/** What Word proposes: numbers above win over numbers to the left. */
export function suggestFormula(state: EditorState): string {
  if (!ancestorOfType(state, 'table')) return '='
  const ctx = new Calculator(state.doc).context(state.selection.from)
  try { return ctx.positional('ABOVE').length ? '=SUM(ABOVE)' : ctx.positional('LEFT').length ? '=SUM(LEFT)' : '=' } catch { return '=' }
}
/** "C4" for the cell at the selection, or null outside a table. */
export function cellReference(state: EditorState): string | null {
  const table = ancestorOfType(state, 'table'), cell = table && ancestorOfType(state, 'table_cell')
  if (!table || !cell) return null
  const map = TableMap.get(table.node), rect = map.findCell(cell.pos - table.pos - 1), seen = new Set<number>()
  for (let c = 0; c < rect.left; c++) seen.add(map.map[rect.top * map.width + c])
  return cellName(rect.top, seen.size)
}
