/**
 * Formatting decorations: effective paragraph styling (styles + direct attrs), list labels, table
 * style rendering, character styles, run_off overrides, section page geometry (incl. column width),
 * formatting marks (spaces), footnote numbers and tracked-change rendering for the four markup modes.
 * After a change every block's decorations are looked up in a per-node cache and only blocks whose content,
 * neighbours, list labels, note numbers or active comment changed are decorated again (updateFormatting).
 * buildFormatting is the plain full rebuild with the same result; formatting-incremental.test.ts compares them.
 * DOM-free at module load.
 */
import { Plugin, PluginKey, type EditorState } from 'prosemirror-state'
import { Decoration, DecorationSet } from 'prosemirror-view'
import type { Mark, Node as PMNode } from 'prosemirror-model'
import { TableMap } from 'prosemirror-tables'
import { computeListLabels, ListNumberer, type ListLabel } from '@core/model/numbering'
import { docAttrs } from '@core/model/document'
import { COVER_BOOKMARK } from '@core/commands'
import type { RunProps, StyleSheet } from '@core/model/styles'
import type { BlockRevision, ParaPropRevision, SectionAttrs } from '@core/model/schema'
import { applyRunOff, cellContext, cellCss, charStyleRun, effectiveParagraph, lineMetricsVersion, paragraphRender, runCss, runOffCss, spacing, type CellContext, type EffectiveFormatting } from './layout/props'
import { authorColor, describeFormatChange, isSymbolFont, listLabelLayout, noteNumbers, sectionColumns } from './layout/pure'
import { fontStack } from '@core/model/styles'
import { viewOptions, viewOptionsKey, type ViewOptions } from './options'
import { blockFacts } from './blockFacts'
import { buildDecorationTree, movedDecoration, treeSet, type TreeChildren } from './decorationTree'

const PX = 96 / 72

export interface FormattingState {
  decorations: DecorationSet
  labels: Map<number, ListLabel>
  notes: Map<number, { number: number; kind: 'footnote' | 'endnote'; id: string }>
  /** What the cached decorations of a block depend on besides the block (null: built without the cache). */
  shared: SharedInputs | null
}
export const formattingKey = new PluginKey<FormattingState>('quill:formatting')

/** Effective formatting cache: per paragraph node identity + context key. */
const effCache = new WeakMap<PMNode, { key: string; sheet: StyleSheet; eff: EffectiveFormatting; attrs: Record<string, string> }>()
/** Stable ids for attrs objects (attrs are immutable; a changed paragraph gets a new attrs object). */
const attrIds = new WeakMap<object, number>()
let attrSeq = 0
const attrId = (o: object | null | undefined): number => { if (!o) return 0; let id = attrIds.get(o); if (!id) { id = ++attrSeq; attrIds.set(o, id) } return id }

interface Ctx { sheet: StyleSheet; labels: Map<number, ListLabel>; decos: Decoration[]; showMarks: boolean; mode: string; pageColor: string | null; markup: ViewOptions['markup'] }

const isMarginMode = (e: EffectiveFormatting | null) => !!e && (!!e.para.shading || !!e.para.borders)
const UNDERLINE_STYLE: Record<string, string> = { double: 'double', dotted: 'dotted', dashed: 'dashed', wave: 'wavy' }

/** Paragraph attrs shown for the markup mode (Original shows the paragraph formatting before a tracked change). */
function shownAttrs(node: PMNode, markup: ViewOptions['markup']): Record<string, unknown> {
  const rev = node.attrs.propRevision as ParaPropRevision | null
  if (markup === 'original' && rev?.before) return { ...node.attrs, ...rev.before }
  return node.attrs
}

function paragraphDecos(ctx: Ctx, node: PMNode, pos: number, prev: PMNode | null, next: PMNode | null, cell: CellContext | null, cellKey: string): void {
  const label = ctx.labels.get(pos) ?? null
  const prevP = prev?.type.name === 'paragraph' ? prev : null
  const nextP = next?.type.name === 'paragraph' ? next : null
  const runDecos = runDecorationsNeeded(node)
  const key = `${label?.label ?? ''}|${label?.numId ?? ''}|${label?.numLevel ?? ''}|${attrId(prevP?.attrs)}|${attrId(nextP?.attrs)}|${cellKey}|${ctx.markup}|${lineMetricsVersion()}|${runDecos}`
  let c = effCache.get(node)
  if (!c || c.key !== key || c.sheet !== ctx.sheet) {
    const eff = effectiveParagraph(ctx.sheet, shownAttrs(node, ctx.markup), label, cell)
    const prevFull = prevP ? effectiveParagraph(ctx.sheet, shownAttrs(prevP, ctx.markup), null, cell) : null
    const nextEff = nextP ? effectiveParagraph(ctx.sheet, shownAttrs(nextP, ctx.markup), null, cell).para : null
    const prevAfter = prevFull && isMarginMode(prevFull) && isMarginMode(eff) ? spacing(prevFull.para, prevP!.attrs.styleId, { nextStyleId: node.attrs.styleId }).after : 0
    const r = paragraphRender(eff, node.attrs.styleId, { prevStyleId: prevP?.attrs.styleId ?? null, nextStyleId: nextP?.attrs.styleId ?? null, prevBorders: prevFull?.para.borders ?? null, nextBorders: nextEff?.borders ?? null, collapseWith: prevAfter, runDecorations: runDecos })
    const attrs: Record<string, string> = { class: r.className, style: r.style, 'data-mt': String(r.marginTop), 'data-mb': String(r.marginBottom), 'data-sp': r.spacing }
    if (eff.para.direction) attrs.dir = eff.para.direction
    if (eff.para.keepNext) attrs['data-keep-next'] = '1'
    if (eff.para.keepLines) attrs['data-keep-lines'] = '1'
    if (eff.para.pageBreakBefore) attrs['data-pbb'] = '1'
    if (eff.para.widowControl === false) attrs['data-no-widow'] = '1'
    // Tracked paragraph mark / paragraph property changes.
    const mark = node.attrs.markRevision as BlockRevision | null
    const classes: string[] = []
    let color: string | null = null
    if (mark) { classes.push(mark.type === 'insert' ? 'q-mark-ins' : 'q-mark-del'); color = authorColor(mark.author ?? ''); attrs.title = `${mark.type === 'insert' ? 'Inserted' : 'Deleted'} paragraph mark · ${mark.author || 'Unknown'}` }
    const prevMark = prevP?.attrs.markRevision as BlockRevision | null
    if (prevMark) classes.push(prevMark.type === 'insert' ? 'q-merge-after-ins' : 'q-merge-after-del')
    const prop = node.attrs.propRevision as ParaPropRevision | null
    if (prop) { classes.push('q-rev-bar', 'q-prop-change'); color ??= authorColor(prop.author ?? ''); attrs.title = `Formatted (paragraph) · ${prop.author || 'Unknown'}` }
    if (mark) classes.push('q-rev-bar')
    if (classes.length) attrs.class += ' ' + classes.join(' ')
    if (color) attrs.style += `;--rev-color:${color}`
    c = { key, sheet: ctx.sheet, eff, attrs }
    effCache.set(node, c)
  }
  const attrs = hasRunRevisions(node) && !c.attrs.class.includes('q-rev-bar') ? { ...c.attrs, class: c.attrs.class + ' q-rev-bar' } : c.attrs
  ctx.decos.push(Decoration.node(pos, pos + node.nodeSize, attrs, { eff: c.eff }))
  if (label) {
    const lay = listLabelLayout(label.level)
    const run = c.eff.run
    const font = label.level.font && (!isSymbolFont(label.level.font) || /[\uf020-\uf0ff]/.test(label.label)) ? label.level.font : run.fontFamily
    const css = [...runCss({ ...run, fontFamily: font, underline: undefined, strike: undefined, highlight: undefined }), `min-width:${lay.minWidth}pt`, `text-align:${lay.textAlign}`, `padding-right:${lay.paddingRight}pt`].join(';')
    const text = label.label
    ctx.decos.push(Decoration.widget(pos + 1, () => {
      const span = document.createElement('span')
      span.className = `q-list-label q-list-suffix-${lay.suffix}`
      span.contentEditable = 'false'
      span.setAttribute('style', css)
      span.textContent = text + (lay.suffix === 'space' ? ' ' : '')
      return span
    }, { side: -1, key: `lbl:${text}:${css}`, ignoreSelection: true, marks: [], label: true }))
  }
  // Inline: char styles, run_off overrides, style-level underline/strike, format changes, formatting-mark spaces.
  const paraRun = c.eff.run
  node.forEach((child, offset) => {
    if (!child.isText && !child.isInline) return
    const from = pos + 1 + offset
    const to = from + child.nodeSize
    const names = child.marks.map(m => m.type.name)
    const off = (child.marks.find(m => m.type.name === 'run_off')?.attrs.props ?? []) as string[]
    const styles: string[] = []
    const cs = child.marks.find(m => m.type.name === 'char_style')
    if (cs?.attrs.styleId && child.isText) {
      const run = off.length ? applyRunOff(charStyleRun(ctx.sheet, cs.attrs.styleId), off, names) : charStyleRun(ctx.sheet, cs.attrs.styleId)
      styles.push(...runCss(run))
    }
    if (off.length && child.isText) styles.push(...runOffCss(off, names))
    if (runDecos && child.isText) {
      const run: RunProps = off.length ? applyRunOff(paraRun, off, names) : paraRun
      const deco = decorationCss(run)
      if (deco) styles.push(deco)
    }
    const fc = child.marks.find(m => m.type.name === 'format_change')
    const attrs: Record<string, string> = {}
    if (fc && child.isText) {
      const before = (fc.attrs.before ?? []) as { type: string; attrs?: Record<string, unknown> }[]
      if (ctx.markup === 'original') styles.push(...originalFormatCss(before, child.marks, ctx.sheet))
      attrs.class = 'q-fmt-change'
      attrs.title = `${describeFormatChange(before, child.marks.map(m => ({ type: m.type.name, attrs: m.attrs })))} · ${fc.attrs.author || 'Unknown'}`
      styles.push(`--rev-color:${authorColor(String(fc.attrs.author ?? ''))}`)
    }
    if (styles.length) attrs.style = styles.join(';')
    if (Object.keys(attrs).length) ctx.decos.push(Decoration.inline(from, to, attrs))
    if (ctx.showMarks && child.isText) {
      const text = child.text ?? ''
      for (let i = text.indexOf(' '); i >= 0; i = text.indexOf(' ', i + 1)) ctx.decos.push(Decoration.inline(from + i, from + i + 1, { class: 'q-space' }))
    }
  })
}

/** Does the paragraph need per-run underline/strike (style-level decoration that a run_off cancels)? */
function runDecorationsNeeded(node: PMNode): boolean {
  let need = false
  node.forEach(child => { if (!need) { const m = child.marks.find(x => x.type.name === 'run_off'); if (m && ((m.attrs.props as string[]) ?? []).some(p => p === 'underline' || p === 'strike')) need = true } })
  return need
}
function hasRunRevisions(node: PMNode): boolean {
  let found = false
  node.forEach(child => { if (!found && child.marks.some(m => m.type.name === 'insertion' || m.type.name === 'deletion' || m.type.name === 'format_change')) found = true })
  return found
}
function decorationCss(run: RunProps): string {
  const lines: string[] = []
  if (run.underline && run.underline !== 'none') lines.push('underline')
  if (run.strike || run.doubleStrike) lines.push('line-through')
  if (!lines.length) return ''
  const style = run.doubleStrike || run.underline === 'double' ? 'double' : UNDERLINE_STYLE[run.underline ?? ''] ?? 'solid'
  return `text-decoration-line:${lines.join(' ')};text-decoration-style:${style}`
}

/** CSS showing a run as it was before a tracked formatting change (markup mode Original). */
function originalFormatCss(before: { type: string; attrs?: Record<string, unknown> }[], now: readonly Mark[], sheet: StyleSheet): string[] {
  const had = new Map(before.map(m => [m.type, m.attrs ?? {}]))
  const has = new Set(now.map(m => m.type.name))
  const s: string[] = []
  const toggle = (name: string, on: string, off: string) => { if (had.has(name) && !has.has(name)) s.push(on); else if (!had.has(name) && has.has(name)) s.push(off) }
  toggle('bold', 'font-weight:700', 'font-weight:400')
  toggle('italic', 'font-style:italic', 'font-style:normal')
  toggle('caps', 'text-transform:uppercase', 'text-transform:none')
  toggle('small_caps', 'font-variant:small-caps', 'font-variant:normal')
  toggle('underline', 'text-decoration-line:underline', '')
  toggle('strike', 'text-decoration-line:line-through', '')
  const val = (name: string) => had.get(name)
  if (val('font_size')?.size) s.push(`font-size:${val('font_size')!.size}pt`)
  else if (has.has('font_size')) s.push('font-size:inherit')
  if (val('font_family')?.name) s.push(`font-family:${fontStack(String(val('font_family')!.name))}`)
  if (val('text_color')?.color) s.push(`color:${val('text_color')!.color}`)
  if (val('highlight')?.color) s.push(`background-color:${val('highlight')!.color}`)
  else if (has.has('highlight')) s.push('background-color:transparent')
  if (val('char_style')?.styleId) s.push(...runCss(charStyleRun(sheet, String(val('char_style')!.styleId))))
  return s.filter(Boolean)
}

function blockDecos(ctx: Ctx, parent: PMNode, parentPos: number, cell: CellContext | null, cellKey: string): void {
  let prev: PMNode | null = null
  const count = parent.childCount
  let offset = 0
  for (let i = 0; i < count; i++) {
    const node = parent.child(i)
    const pos = parentPos + offset
    const next = i + 1 < count ? parent.child(i + 1) : null
    if (node.type.name === 'paragraph') paragraphDecos(ctx, node, pos, prev, next, cell, cellKey)
    else if (node.type.name === 'table') tableDecos(ctx, node, pos)
    prev = node
    offset += node.nodeSize
  }
}

function tableDecos(ctx: Ctx, table: PMNode, pos: number): void {
  let map: TableMap
  try { map = TableMap.get(table) } catch { return }
  ctx.decos.push(Decoration.node(pos, pos + table.nodeSize, { class: 'q-table-wrap', 'data-table-style': String(table.attrs.styleId ?? '') }))
  let rowPos = pos + 1
  table.forEach((row, _o, rowIndex) => {
    const rowAttrs: Record<string, string> = {}
    const classes: string[] = []
    if (row.attrs.height) rowAttrs.style = `height:${row.attrs.height}pt`
    if (row.attrs.header) rowAttrs['data-header'] = '1'
    if (row.attrs.heightRule === 'exact') classes.push('q-row-exact')
    const rev = row.attrs.revision as BlockRevision | null
    if (rev) {
      classes.push(rev.type === 'insert' ? 'q-row-ins' : 'q-row-del')
      rowAttrs.style = `${rowAttrs.style ? rowAttrs.style + ';' : ''}--rev-color:${authorColor(rev.author ?? '')}`
      rowAttrs.title = `${rev.type === 'insert' ? 'Inserted' : 'Deleted'} row · ${rev.author || 'Unknown'}`
    }
    if (classes.length) rowAttrs.class = classes.join(' ')
    if (Object.keys(rowAttrs).length) ctx.decos.push(Decoration.node(rowPos, rowPos + row.nodeSize, rowAttrs))
    let cellPos = rowPos + 1
    row.forEach(cellNode => {
      let rect = { left: 0, top: rowIndex, right: 1, bottom: rowIndex + 1 }
      try { rect = map.findCell(cellPos - pos - 1) } catch { /* malformed table */ }
      const cctx = cellContext(ctx.sheet, table.attrs, rect.top, rect.left, map.height, map.width)
      const style = cellCss(cctx, cellNode.attrs, { top: rect.top === 0, bottom: rect.bottom >= map.height, left: rect.left === 0, right: rect.right >= map.width })
      ctx.decos.push(Decoration.node(cellPos, cellPos + cellNode.nodeSize, { style, class: cctx.headerRow ? 'q-cell q-cell-header' : 'q-cell' }))
      const key = `${table.attrs.styleId}|${JSON.stringify(table.attrs.look)}|${cctx.headerRow}|${cctx.firstCol}|${cctx.band}`
      blockDecos(ctx, cellNode, cellPos + 1, cctx, key)
      cellPos += cellNode.nodeSize
    })
    rowPos += row.nodeSize
  })
}

function sectionDecos(ctx: Ctx, node: PMNode, pos: number, index: number): void {
  const a = node.attrs as SectionAttrs
  const multi = (a.columns?.count ?? 1) > 1
  const attrs: Record<string, string> = { class: `q-section${a.breakType === 'continuous' && index > 0 ? ' q-sec-continuous' : ''}${multi && ctx.mode === 'print' ? ' q-sec-columns' : ''}`, 'data-sid': String(a.id ?? ''), 'data-index': String(index), 'data-page-height': String(a.pageHeight * PX) }
  if (ctx.mode === 'print') {
    const m = a.margins
    const left = m.left + (m.gutter || 0)
    // Multi-column sections are one flow at the width of the first column (other regions are shifted into place).
    const textW = a.pageWidth - left - m.right
    const col0 = multi ? sectionColumns(a.columns, textW)[0].width : textW
    attrs.style = `width:${a.pageWidth * PX}px;padding-left:${left * PX}px;padding-right:${(m.right + textW - col0) * PX}px${ctx.pageColor ? `;background-color:${ctx.pageColor}` : ''}`
  }
  else if (index === 0 && isCover(node)) {
    // The text of a cover sits on its shapes, so it keeps its page in the views without pages (Read Mode fits it to the column).
    const m = a.margins
    attrs.class += ' q-cover'
    attrs.style = `width:${a.pageWidth * PX}px;height:${a.pageHeight * PX}px;padding:${[m.top, m.right, m.bottom, m.left + (m.gutter || 0)].map(v => `${v * PX}px`).join(' ')}${ctx.mode === 'read' ? `;zoom:${Math.min(1, 648 / (a.pageWidth * PX)).toFixed(3)}` : ''}`
  }
  ctx.decos.push(Decoration.node(pos, pos + node.nodeSize, attrs))
}
function isCover(section: PMNode): boolean {
  let found = false
  section.firstChild?.descendants(n => { if (n.type.name === 'bookmark' && n.attrs.name === COVER_BOOKMARK) found = true; return !found })
  return found
}

/** Every decoration from scratch, without the block cache. */
export function buildFormatting(state: EditorState): FormattingState {
  const doc = state.doc
  const { styles } = docAttrs(doc)
  const opts = viewOptions(state)
  const labels = computeListLabels(doc)
  const notes = noteNumbers(doc)
  const pageColor = (docAttrs(doc).settings as { pageColor?: string | null }).pageColor ?? null
  const ctx: Ctx = { sheet: styles, labels, decos: [], showMarks: opts.showMarks, mode: opts.mode, pageColor, markup: opts.markup ?? 'all' }
  let index = 0
  doc.forEach((section, offset) => {
    if (section.type.name !== 'section') return
    sectionDecos(ctx, section, offset, index++)
    blockDecos(ctx, section, offset + 1, null, '')
  })
  for (const [pos, n] of notes) ctx.decos.push(noteDeco(pos, n))
  // Comment under the cursor / selected in the comments pane.
  const active = opts.activeCommentId ?? commentAt(state)
  if (active) commentDecos(ctx, doc, 0, active)
  return { decorations: buildDecorationTree(doc, ctx.decos), labels, notes, shared: null }
}

/** Inputs shared by all blocks. Compared by identity: changed styles or options redo every block. */
interface SharedInputs { sheet: unknown; metrics: number; showMarks: boolean; mode: string; markup: string }
function sharedInputs(state: EditorState, last: SharedInputs | null): SharedInputs {
  const o = viewOptions(state)
  const next: SharedInputs = { sheet: state.doc.attrs.styles, metrics: lineMetricsVersion(), showMarks: o.showMarks, mode: o.mode, markup: o.markup ?? 'all' }
  return last && (Object.keys(next) as (keyof SharedInputs)[]).every(k => last[k] === next[k]) ? last : next
}

type NoteNumber = { number: number; kind: 'footnote' | 'endnote'; id: string }
interface BlockEntry {
  shared: SharedInputs
  prev: object | null
  next: object | null
  labels: readonly (ListLabel | null)[]
  notes: readonly NoteNumber[]
  /** Active comment, when this block contains it. */
  comment: string | null
  /** Decorations on the block node itself / inside it (relative positions). */
  outer: readonly Decoration[]
  inner: DecorationSet
}
const blockCache = new WeakMap<PMNode, BlockEntry>()
const NO_LABELS: readonly (ListLabel | null)[] = []
const NO_NOTES: readonly NoteNumber[] = []
const sameLabels = (a: readonly (ListLabel | null)[], b: readonly (ListLabel | null)[]) => a === b || (a.length === b.length && a.every((x, i) => { const y = b[i]; return x === y || (!!x && !!y && x.label === y.label && x.level === y.level && x.numId === y.numId && x.numLevel === y.numLevel) }))
const sameNotes = (a: readonly NoteNumber[], b: readonly NoteNumber[]) => a === b || (a.length === b.length && a.every((x, i) => x.number === b[i].number && x.kind === b[i].kind))
const paragraphAttrs = (n: PMNode | null): object | null => n?.type.name === 'paragraph' ? n.attrs : null

/** The same decorations as buildFormatting(state), reusing the blocks that `last` (or any earlier state) decorated. */
export function updateFormatting(state: EditorState, last: FormattingState | null): FormattingState {
  const doc = state.doc
  const attrs = docAttrs(doc)
  const opts = viewOptions(state)
  const shared = sharedInputs(state, last?.shared ?? null)
  const active = opts.activeCommentId ?? commentAt(state)
  const numberer = new ListNumberer(attrs.numbering)
  const counters = { footnote: 0, endnote: 0 }
  const labels = new Map<number, ListLabel>()
  const notes = new Map<number, NoteNumber>()
  const base = { sheet: attrs.styles, showMarks: opts.showMarks, mode: opts.mode, pageColor: (attrs.settings as { pageColor?: string | null }).pageColor ?? null, markup: opts.markup ?? 'all' as const }
  const sectionDecorations: Ctx = { ...base, labels, decos: [] }
  const sectionSets: TreeChildren = []
  let index = 0
  doc.forEach((section, secPos) => {
    if (section.type.name !== 'section') return
    sectionDecos(sectionDecorations, section, secPos, index++)
    const local: Decoration[] = [], children: TreeChildren = []
    const count = section.childCount
    let prev: PMNode | null = null, node: PMNode | null = count ? section.child(0) : null
    let offset = 0
    for (let i = 0; i < count; i++) {
      const block: PMNode = node!, pos = secPos + 1 + offset
      const next = i + 1 < count ? section.child(i + 1) : null
      const facts = blockFacts(block)
      let blockLabels = NO_LABELS, blockNotes = NO_NOTES
      if (facts.lists.length) {
        blockLabels = facts.lists.map(l => {
          const label = numberer.next(l.node.attrs.numId as string, l.node.attrs.numLevel as number | null)
          if (label) labels.set(pos + l.off, label)
          return label
        })
      }
      if (facts.notes.length) {
        blockNotes = facts.notes.map(({ off, node: n }) => {
          const kind = n.attrs.kind === 'endnote' ? 'endnote' as const : 'footnote' as const
          const note = { number: ++counters[kind], kind, id: (n.attrs.id as string) ?? `note-${pos + off}` }
          notes.set(pos + off, note)
          return note
        })
      }
      const isParagraph = block.type.name === 'paragraph'
      const prevAttrs = isParagraph ? paragraphAttrs(prev) : null, nextAttrs = isParagraph ? paragraphAttrs(next) : null
      const comment = active && facts.comments?.has(active) ? active : null
      let e = blockCache.get(block)
      if (!e || e.shared !== shared || e.prev !== prevAttrs || e.next !== nextAttrs || e.comment !== comment || !sameLabels(e.labels, blockLabels) || !sameNotes(e.notes, blockNotes)) {
        // Decorate the block as if its content started at position 0.
        const ctx: Ctx = { ...base, labels: new Map(), decos: [] }
        facts.lists.forEach((l, k) => { const label = blockLabels[k]; if (label) ctx.labels.set(l.off - 1, label) })
        if (isParagraph) paragraphDecos(ctx, block, -1, prev, next, null, '')
        else if (block.type.name === 'table') tableDecos(ctx, block, -1)
        facts.notes.forEach(({ off }, k) => ctx.decos.push(noteDeco(off - 1, blockNotes[k])))
        if (comment) commentDecos(ctx, block, 0, comment)
        const outer: Decoration[] = [], inner: Decoration[] = []
        for (const d of ctx.decos) (d.from < 0 ? outer : inner).push(d)
        e = { shared, prev: prevAttrs, next: nextAttrs, labels: blockLabels, notes: blockNotes, comment, outer, inner: buildDecorationTree(block, inner) }
        blockCache.set(block, e)
      }
      const end = offset + block.nodeSize
      for (const d of e.outer) local.push(movedDecoration(d, offset, end))
      if (e.inner !== DecorationSet.empty) children.push(offset, end, e.inner)
      prev = block; node = next; offset = end
    }
    const set = treeSet(local, children)
    if (set !== DecorationSet.empty) sectionSets.push(secPos, secPos + section.nodeSize, set)
  })
  return { decorations: treeSet(sectionDecorations.decos, sectionSets), labels, notes, shared }
}

/** Identifies the current formatting of a block: a new object whenever anything that shapes the block changed. */
export function blockFormattingToken(block: PMNode): object { return blockCache.get(block) ?? block }

const noteDeco = (pos: number, n: { number: number; kind: string }): Decoration => Decoration.node(pos, pos + 1, { 'data-note-number': String(n.number) }, { noteNumber: n.number, noteKind: n.kind })
/** Highlight the active comment's text inside `parent` (`start` = position of its content). */
function commentDecos(ctx: Ctx, parent: PMNode, start: number, id: string): void {
  parent.descendants((n, p) => {
    if (n.isText && n.marks.some(m => m.type.name === 'comment' && m.attrs.id === id)) ctx.decos.push(Decoration.inline(start + p, start + p + n.nodeSize, { class: 'q-comment-active' }))
    return true
  })
}

function commentAt(state: EditorState): string | null {
  const { $from } = state.selection
  const marks = $from.marks().length ? $from.marks() : ($from.nodeAfter?.marks ?? [])
  const m = marks.find(mk => mk.type.name === 'comment')
  return m ? (m.attrs.id as string) : null
}

export function formattingPlugin(): Plugin<FormattingState> {
  return new Plugin<FormattingState>({
    key: formattingKey,
    state: {
      init: (_c, state) => updateFormatting(state, null),
      apply(tr, value, oldState, newState) {
        const optsChanged = !!tr.getMeta(viewOptionsKey)
        if (tr.docChanged || optsChanged) return updateFormatting(newState, value)
        if (tr.selectionSet && viewOptions(newState).activeCommentId === null && commentAt(oldState) !== commentAt(newState)) return updateFormatting(newState, value)
        return value
      }
    },
    props: { decorations: state => formattingKey.getState(state)?.decorations ?? DecorationSet.empty }
  })
}

/** Effective formatting of a paragraph that has been decorated. */
export const effectiveOf = (node: PMNode): EffectiveFormatting | null => effCache.get(node)?.eff ?? null

/** Effective formatting of the paragraph node decorated at `pos` (for the paginator / ruler). */
export function effectiveAt(state: EditorState, pos: number): EffectiveFormatting | null {
  const node = state.doc.nodeAt(pos)
  if (!node || node.type.name !== 'paragraph') return null
  const cached = effCache.get(node)
  if (cached) return cached.eff
  return effectiveParagraph(docAttrs(state.doc).styles, node.attrs, formattingKey.getState(state)?.labels.get(pos) ?? null, null)
}

export { fontStack }
