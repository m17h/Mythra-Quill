/**
 * Formatting decorations: effective paragraph styling (styles + direct attrs), list labels, table
 * style rendering, character styles, section page geometry, formatting marks (spaces) and footnote
 * numbers. Recomputed on document/option changes with per-node memoisation, so typing stays cheap.
 * DOM-free at module load.
 */
import { Plugin, PluginKey, type EditorState } from 'prosemirror-state'
import { Decoration, DecorationSet } from 'prosemirror-view'
import type { Node as PMNode } from 'prosemirror-model'
import { TableMap } from 'prosemirror-tables'
import { computeListLabels, type ListLabel } from '@core/model/numbering'
import { docAttrs } from '@core/model/document'
import type { StyleSheet } from '@core/model/styles'
import type { SectionAttrs } from '@core/model/schema'
import { cellContext, cellCss, charStyleRun, effectiveParagraph, paragraphRender, runCss, type CellContext, type EffectiveFormatting } from './layout/props'
import { isSymbolFont, listLabelLayout, noteNumbers } from './layout/pure'
import { fontStack } from '@core/model/styles'
import { viewOptions, viewOptionsKey } from './options'

const PX = 96 / 72

export interface FormattingState {
  decorations: DecorationSet
  labels: Map<number, ListLabel>
  notes: Map<number, { number: number; kind: 'footnote' | 'endnote'; id: string }>
}
export const formattingKey = new PluginKey<FormattingState>('quill:formatting')

/** Effective formatting cache: per paragraph node identity + context key. */
const effCache = new WeakMap<PMNode, { key: string; sheet: StyleSheet; eff: EffectiveFormatting; attrs: Record<string, string> }>()

interface Ctx { sheet: StyleSheet; labels: Map<number, ListLabel>; decos: Decoration[]; showMarks: boolean; mode: string; pageColor: string | null }

function paragraphDecos(ctx: Ctx, node: PMNode, pos: number, prev: PMNode | null, next: PMNode | null, cell: CellContext | null, cellKey: string): void {
  const label = ctx.labels.get(pos) ?? null
  const key = `${label?.label ?? ''}|${label?.numId ?? ''}|${label?.numLevel ?? ''}|${prev?.type.name === 'paragraph' ? prev.attrs.styleId + JSON.stringify(prev.attrs.borders ?? '') : ''}|${next?.type.name === 'paragraph' ? next.attrs.styleId + JSON.stringify(next.attrs.borders ?? '') : ''}|${cellKey}`
  let c = effCache.get(node)
  if (!c || c.key !== key || c.sheet !== ctx.sheet) {
    const eff = effectiveParagraph(ctx.sheet, node.attrs, label, cell)
    const prevEff = prev?.type.name === 'paragraph' ? effectiveParagraph(ctx.sheet, prev.attrs, null, cell).para : null
    const nextEff = next?.type.name === 'paragraph' ? effectiveParagraph(ctx.sheet, next.attrs, null, cell).para : null
    const r = paragraphRender(eff, node.attrs.styleId, { prevStyleId: prev?.type.name === 'paragraph' ? prev.attrs.styleId : null, nextStyleId: next?.type.name === 'paragraph' ? next.attrs.styleId : null, prevBorders: prevEff?.borders ?? null, nextBorders: nextEff?.borders ?? null })
    const attrs: Record<string, string> = { class: r.className, style: r.style, 'data-mt': String(r.marginTop), 'data-mb': String(r.marginBottom), 'data-sp': r.spacing }
    if (eff.para.direction) attrs.dir = eff.para.direction
    if (eff.para.keepNext) attrs['data-keep-next'] = '1'
    if (eff.para.keepLines) attrs['data-keep-lines'] = '1'
    if (eff.para.pageBreakBefore) attrs['data-pbb'] = '1'
    if (eff.para.widowControl === false) attrs['data-no-widow'] = '1'
    c = { key, sheet: ctx.sheet, eff, attrs }
    effCache.set(node, c)
  }
  ctx.decos.push(Decoration.node(pos, pos + node.nodeSize, c.attrs, { eff: c.eff }))
  if (label) {
    const lay = listLabelLayout(label.level)
    const run = c.eff.run
    const font = label.level.font && !isSymbolFont(label.level.font) ? label.level.font : run.fontFamily
    const css = [...runCss({ ...run, fontFamily: font, underline: undefined, strike: undefined, highlight: undefined }), `min-width:${lay.minWidth}pt`, `text-align:${lay.textAlign}`, `padding-right:${lay.paddingRight}pt`].join(';')
    const text = label.label
    ctx.decos.push(Decoration.widget(pos + 1, () => {
      const span = document.createElement('span')
      span.className = `q-list-label q-list-suffix-${lay.suffix}`
      span.contentEditable = 'false'
      span.setAttribute('style', css)
      span.textContent = text + (lay.suffix === 'space' ? ' ' : '')
      return span
    }, { side: -1, key: `lbl:${text}:${css}`, ignoreSelection: true, marks: [], label: true }))
  }
  // Inline: char styles and formatting-mark spaces.
  node.forEach((child, offset) => {
    if (!child.isText) return
    const from = pos + 1 + offset
    const cs = child.marks.find(m => m.type.name === 'char_style')
    if (cs?.attrs.styleId) {
      const style = runCss(charStyleRun(ctx.sheet, cs.attrs.styleId)).join(';')
      if (style) ctx.decos.push(Decoration.inline(from, from + child.nodeSize, { style }))
    }
    if (ctx.showMarks) {
      const text = child.text ?? ''
      for (let i = text.indexOf(' '); i >= 0; i = text.indexOf(' ', i + 1)) ctx.decos.push(Decoration.inline(from + i, from + i + 1, { class: 'q-space' }))
    }
  })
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
    if (row.attrs.height) rowAttrs.style = `height:${row.attrs.height}pt`
    if (row.attrs.header) rowAttrs['data-header'] = '1'
    if (row.attrs.heightRule === 'exact') rowAttrs.class = 'q-row-exact'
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
  const attrs: Record<string, string> = { class: `q-section${a.breakType === 'continuous' && index > 0 ? ' q-sec-continuous' : ''}`, 'data-sid': String(a.id ?? ''), 'data-index': String(index), 'data-page-height': String(a.pageHeight * PX) }
  if (ctx.mode === 'print') {
    const m = a.margins
    attrs.style = `width:${a.pageWidth * PX}px;padding-left:${(m.left + (m.gutter || 0)) * PX}px;padding-right:${m.right * PX}px${ctx.pageColor ? `;background-color:${ctx.pageColor}` : ''}`
  }
  ctx.decos.push(Decoration.node(pos, pos + node.nodeSize, attrs))
}

export function buildFormatting(state: EditorState): FormattingState {
  const doc = state.doc
  const { styles } = docAttrs(doc)
  const opts = viewOptions(state)
  const labels = computeListLabels(doc)
  const notes = noteNumbers(doc)
  const pageColor = (docAttrs(doc).settings as { pageColor?: string | null }).pageColor ?? null
  const ctx: Ctx = { sheet: styles, labels, decos: [], showMarks: opts.showMarks, mode: opts.mode, pageColor }
  let index = 0
  doc.forEach((section, offset) => {
    if (section.type.name !== 'section') return
    sectionDecos(ctx, section, offset, index++)
    blockDecos(ctx, section, offset + 1, null, '')
  })
  for (const [pos, n] of notes) ctx.decos.push(Decoration.node(pos, pos + 1, { 'data-note-number': String(n.number) }, { noteNumber: n.number, noteKind: n.kind }))
  // Comment under the cursor / selected in the comments pane.
  const active = opts.activeCommentId ?? commentAt(state)
  if (active) {
    doc.descendants((n, p) => {
      if (n.isText && n.marks.some(m => m.type.name === 'comment' && m.attrs.id === active)) ctx.decos.push(Decoration.inline(p, p + n.nodeSize, { class: 'q-comment-active' }))
      return true
    })
  }
  return { decorations: DecorationSet.create(doc, ctx.decos), labels, notes }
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
      init: (_c, state) => buildFormatting(state),
      apply(tr, value, oldState, newState) {
        const optsChanged = !!tr.getMeta(viewOptionsKey)
        if (tr.docChanged || optsChanged) return buildFormatting(newState)
        if (tr.selectionSet && viewOptions(newState).activeCommentId === null && commentAt(oldState) !== commentAt(newState)) return buildFormatting(newState)
        return value
      }
    },
    props: { decorations: state => formattingKey.getState(state)?.decorations ?? DecorationSet.empty }
  })
}

/** Effective formatting of the paragraph node decorated at `pos` (for the paginator / ruler). */
export function effectiveAt(state: EditorState, pos: number): EffectiveFormatting | null {
  const node = state.doc.nodeAt(pos)
  if (!node || node.type.name !== 'paragraph') return null
  const cached = effCache.get(node)
  if (cached) return cached.eff
  return effectiveParagraph(docAttrs(state.doc).styles, node.attrs, formattingKey.getState(state)?.labels.get(pos) ?? null, null)
}

export { fontStack }
