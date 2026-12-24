/**
 * Static (non-editable) rendering of block JSON with full Quill formatting: used for headers, footers,
 * footnote areas and endnotes inside page-break widgets, and for measuring their heights.
 */
import { DOMSerializer, type Node as PMNode } from 'prosemirror-model'
import { TableMap } from 'prosemirror-tables'
import { schema, type BlockJSON } from '@core/model/schema'
import { blocksFromJSON } from '@core/model/document'
import type { StyleSheet } from '@core/model/styles'
import { computeListLabels, type ListLabel } from '@core/model/numbering'
import { fieldResult, type FieldContext } from '@core/commands/fields'
import { tocLine } from '@core/io/generated'
import { cellContext, cellCss, effectiveParagraph, paragraphRender, tableCss, type CellContext } from './layout/props'
import { listLabelLayout, noteLabel } from './layout/pure'
import { applyWrap, renderPicture, renderChart, renderEquation, renderShape } from './render'
import { layoutParagraphTabs } from './layout/tabs'
import { renderControl } from './nodeviews/controlView'
import { isMergeField } from '@core/mailmerge/fields'
import { renderField } from './fieldText'
import { renderGeneratedList } from './generatedList'

export interface StaticContext extends FieldContext {
  sheet: StyleSheet
  defaultTab: number
  /** Formatted page number (roman etc.) for PAGE fields. */
  pageLabel?: string
  /** Footnote numbers for references inside the content (rare). */
  noteNumber?: (id: string) => number | undefined
}

let serializer: DOMSerializer | null = null
function getSerializer(ctx: () => StaticContext): DOMSerializer {
  const base = DOMSerializer.fromSchema(schema)
  return new DOMSerializer({
    ...base.nodes,
    tab: () => { const s = document.createElement('span'); s.className = 'q-tab'; s.style.width = '48px'; return s },
    field: node => { const s = document.createElement('span'); s.className = 'q-field'; const c = ctx(); renderField(s, node, (String(node.attrs.fieldType).toUpperCase() === 'PAGE' && c.pageLabel) ? c.pageLabel : fieldResult(node, c) || ''); if (isMergeField(node.attrs.fieldType)) s.dataset.merge = String(node.attrs.instruction || node.attrs.fieldType); return s },
    content_control: node => renderControl(node),
    image: node => { const wrap = document.createElement('span'); wrap.className = 'q-object q-image'; const frame = document.createElement('span'); renderPicture(frame, node.attrs); applyWrap(wrap, node.attrs.wrap, node.attrs.align, { width: node.attrs.width, height: node.attrs.height, rotation: node.attrs.rotation }); wrap.appendChild(frame); return wrap },
    shape: node => { const s = document.createElement('span'); s.className = 'q-object'; const inner = document.createElement('span'); renderShape(inner, node.attrs); s.appendChild(inner); applyWrap(s, node.attrs.wrap, node.attrs.align, { width: node.attrs.width, height: node.attrs.height, rotation: node.attrs.rotation }); return s },
    chart: node => { const s = document.createElement('span'); s.className = 'q-object'; const inner = document.createElement('span'); renderChart(inner, node.attrs); s.appendChild(inner); return s },
    equation: node => { const s = document.createElement('span'); renderEquation(s, node.attrs.latex, !!node.attrs.display); return s },
    footnote: node => { const s = document.createElement('sup'); s.className = 'q-note-ref'; const n = ctx().noteNumber?.(node.attrs.id); s.textContent = n ? noteLabel(n, node.attrs.kind) : '*'; return s },
    bookmark: () => document.createElement('span'),
    page_break: () => document.createElement('span'),
    toc: node => { const d = document.createElement('div'); d.className = 'q-toc'; renderGeneratedList(d, node, ctx().sheet); for (const e of node.attrs.entries ?? []) d.appendChild(tocEntry(node.attrs, e)); return d }
  }, base.marks)
}

/** One line of a contents list, index or bibliography, with its page number at the right. */
function tocEntry(attrs: Record<string, any>, entry: Record<string, any>): HTMLElement {
  const { text, page } = tocLine(attrs, entry), row = document.createElement('div'), left = document.createElement('span')
  row.style.cssText = `display:flex;justify-content:space-between;gap:1em;margin:0 0 4pt ${((entry.level ?? 1) - 1) * 12}pt`
  left.textContent = text; row.appendChild(left)
  if (page) { const right = document.createElement('span'); right.textContent = page; row.appendChild(right) }
  return row
}

let currentCtx: StaticContext | null = null

/** Render block nodes into `container` (cleared first). Tab widths need `layoutStaticTabs` after attach. */
export function renderBlocks(container: HTMLElement, blocks: BlockJSON[] | PMNode[] | null | undefined, ctx: StaticContext): void {
  currentCtx = ctx
  if (!serializer) serializer = getSerializer(() => currentCtx!)
  container.textContent = ''
  const nodes: PMNode[] = !blocks ? [] : (blocks.length && typeof (blocks[0] as PMNode).nodeSize === 'number') ? blocks as PMNode[] : blocksFromJSON(blocks as BlockJSON[])
  if (!nodes.length) return
  // List labels need a doc around the blocks.
  let labels = new Map<number, ListLabel>()
  try { labels = computeListLabels(schema.nodes.doc.create({ numbering: (ctx.doc?.attrs.numbering ?? null) }, [schema.nodes.section.create(null, nodes)])) } catch { /* ignore */ }
  let pos = 1
  nodes.forEach((node, i) => {
    container.appendChild(renderBlock(node, pos + 1 - 1, nodes[i - 1] ?? null, nodes[i + 1] ?? null, null, labels, ctx))
    pos += node.nodeSize
  })
  currentCtx = null
}

function renderBlock(node: PMNode, pos: number, prev: PMNode | null, next: PMNode | null, cell: CellContext | null, labels: Map<number, ListLabel>, ctx: StaticContext): HTMLElement {
  if (node.type.name === 'paragraph') {
    const label = labels.get(pos) ?? null
    const eff = effectiveParagraph(ctx.sheet, node.attrs, label, cell)
    const r = paragraphRender(eff, node.attrs.styleId, { prevStyleId: prev?.type.name === 'paragraph' ? prev.attrs.styleId : null, nextStyleId: next?.type.name === 'paragraph' ? next.attrs.styleId : null })
    const p = document.createElement('p')
    p.className = r.className
    p.setAttribute('style', r.style)
    p.dataset.tabs = JSON.stringify({ stops: eff.para.tabs, indentLeft: eff.para.indentLeft ?? 0, indentFirstLine: eff.para.indentFirstLine ?? 0 })
    if (label) {
      const lay = listLabelLayout(label.level)
      const s = document.createElement('span')
      s.className = 'q-list-label'
      s.style.minWidth = `${lay.minWidth}pt`
      s.style.textAlign = lay.textAlign
      s.textContent = label.label
      p.appendChild(s)
    }
    p.appendChild(serializer!.serializeFragment(node.content))
    if (!node.content.size) p.appendChild(document.createElement('br'))
    return p
  }
  if (node.type.name === 'table') {
    const wrap = document.createElement('div')
    wrap.className = 'q-table-wrap tableWrapper'
    const table = document.createElement('table')
    table.setAttribute('style', tableCss(node.attrs, 468))
    const colgroup = document.createElement('colgroup')
    const first = node.firstChild
    first?.forEach(c => { for (let k = 0; k < c.attrs.colspan; k++) { const col = document.createElement('col'); const w = (c.attrs.colwidth as number[] | null)?.[k]; if (w) col.style.width = `${w}px`; colgroup.appendChild(col) } })
    table.appendChild(colgroup)
    const tbody = document.createElement('tbody')
    let map: TableMap | null = null
    try { map = TableMap.get(node) } catch { /* malformed */ }
    let rowOffset = 0
    node.forEach((row, _o, ri) => {
      const tr = document.createElement('tr')
      if (row.attrs.height) tr.style.height = `${row.attrs.height}pt`
      let cellOffset = rowOffset + 1
      row.forEach(cellNode => {
        const td = document.createElement('td')
        if (cellNode.attrs.colspan > 1) td.colSpan = cellNode.attrs.colspan
        if (cellNode.attrs.rowspan > 1) td.rowSpan = cellNode.attrs.rowspan
        let rect = { left: 0, top: ri, right: 1, bottom: ri + 1 }
        try { if (map) rect = map.findCell(cellOffset) } catch { /* ignore */ }
        const cctx = cellContext(ctx.sheet, node.attrs, rect.top, rect.left, map?.height ?? 1, map?.width ?? 1)
        td.setAttribute('style', cellCss(cctx, cellNode.attrs, { top: rect.top === 0, bottom: rect.bottom >= (map?.height ?? 1), left: rect.left === 0, right: rect.right >= (map?.width ?? 1) }))
        cellNode.forEach((child, _x, ci) => td.appendChild(renderBlock(child, -1, cellNode.maybeChild(ci - 1), cellNode.maybeChild(ci + 1), cctx, labels, ctx)))
        tr.appendChild(td)
        cellOffset += cellNode.nodeSize
      })
      tbody.appendChild(tr)
      rowOffset += row.nodeSize
    })
    table.appendChild(tbody)
    wrap.appendChild(table)
    return wrap
  }
  const out = serializer!.serializeNode(node)
  return out instanceof HTMLElement ? out : Object.assign(document.createElement('div'), { textContent: node.textContent })
}

/**
 * Apply tab layout to every statically rendered paragraph in `root` (must be attached & laid out).
 * `root`'s left edge is the text-area origin; `scale` = client px per CSS px (zoom).
 */
export function layoutStaticTabs(root: HTMLElement, defaultTab: number, scale = 1): void {
  const origin = root.getBoundingClientRect().left
  for (const p of Array.from(root.querySelectorAll<HTMLElement>('p[data-tabs]'))) {
    if (!p.querySelector('.q-tab')) continue
    let params = { stops: [], indentLeft: 0, indentFirstLine: 0 }
    try { params = JSON.parse(p.dataset.tabs!) } catch { /* default */ }
    layoutParagraphTabs(p, { stops: params.stops, defaultTab, indentLeft: params.indentLeft, indentFirstLine: params.indentFirstLine }, origin, scale)
  }
}
