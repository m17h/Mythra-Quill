/** Table Design / Table Layout / Picture Format contextual tab commands. */
import * as core from '@core/commands'
import type { Command } from 'prosemirror-state'
import type { CommandDef } from '../registry'
import { docState, exec } from '../focus'
import { dialogCmd, docCmd, readOnly, selectedObject } from './common'
import { useUi } from '@renderer/state/ui'
import { ptToPx } from '@core/model/units'
import { NodeSelection } from 'prosemirror-state'
import type { ObjectEffects, ObjectPosition } from '@core/model/schema'
import { anchoredPosition } from './visual'

export type TableLook = { firstRow: boolean; lastRow: boolean; firstCol: boolean; lastCol: boolean; bandedRows: boolean; bandedCols: boolean }
export const DEFAULT_LOOK: TableLook = { firstRow: true, lastRow: false, firstCol: true, lastCol: false, bandedRows: true, bandedCols: false }

export function tableAt(state = docState()): { node: import('prosemirror-model').Node; pos: number } | null {
  return core.ancestorOfType(state, 'table')
}
export function tableLook(state = docState()): TableLook {
  return { ...DEFAULT_LOOK, ...((tableAt(state)?.node.attrs.look as Partial<TableLook> | undefined) ?? {}) }
}
export function cellAt(state = docState()) { return core.ancestorOfType(state, 'table_cell') }

function lookToggle(key: keyof TableLook): Command {
  return (state, dispatch) => {
    if (!tableAt(state)) return false
    const look = tableLook(state)
    return core.setTableAttrs({ look: { ...look, [key]: !look[key] } })(state, dispatch)
  }
}

export function tableCommands(): CommandDef[] {
  const inTable = () => !readOnly() && core.isInTable(docState())
  const t = (id: string, label: string, make: (arg?: unknown) => Command, extra: Partial<CommandDef> = {}) => docCmd(id, label, make, { ...extra, enabled: arg => inTable() && (extra.enabled ? extra.enabled(arg) : (() => { try { return make(arg)(docState()) } catch { return false } })()) })
  return [
    t('table.insertRowAbove', 'Insert Above', () => core.addRowBefore),
    t('table.insertRowBelow', 'Insert Below', () => core.addRowAfter),
    t('table.insertColLeft', 'Insert Left', () => core.addColumnBefore),
    t('table.insertColRight', 'Insert Right', () => core.addColumnAfter),
    t('table.deleteRow', 'Delete Rows', () => core.deleteRow),
    t('table.deleteCol', 'Delete Columns', () => core.deleteColumn),
    t('table.delete', 'Delete Table', () => core.deleteTable),
    t('table.merge', 'Merge Cells', () => core.mergeCells),
    t('table.split', 'Split Cells', () => core.splitCell),
    t('table.select', 'Select Table', () => core.selectCurrentTable),
    t('table.headerRow', 'Header Row', () => lookToggle('firstRow'), { checked: () => tableLook().firstRow }),
    t('table.repeatHeader', 'Repeat Header Rows', () => core.toggleHeaderRow, { checked: () => Boolean(tableAt()?.node.firstChild?.attrs.header) }),
    t('table.totalRow', 'Total Row', () => lookToggle('lastRow'), { checked: () => tableLook().lastRow }),
    t('table.bandedRows', 'Banded Rows', () => lookToggle('bandedRows'), { checked: () => tableLook().bandedRows }),
    t('table.firstColumn', 'First Column', () => lookToggle('firstCol'), { checked: () => tableLook().firstCol }),
    t('table.lastColumn', 'Last Column', () => lookToggle('lastCol'), { checked: () => tableLook().lastCol }),
    t('table.bandedColumns', 'Banded Columns', () => lookToggle('bandedCols'), { checked: () => tableLook().bandedCols }),
    t('table.style', 'Table Style', arg => core.setTableAttrs({ styleId: String(arg) }), { enabled: arg => typeof arg === 'string' }),
    t('table.shading', 'Shading', arg => core.setCellAttrs({ background: typeof arg === 'string' ? arg : null })),
    t('table.borders', 'Borders', arg => core.setTableAttrs({ borders: tableBorderPreset(String(arg ?? 'all')) })),
    t('table.rowHeight', 'Height', arg => core.setRowAttrs({ height: Number(arg) > 0 ? Number(arg) : null, heightRule: Number(arg) > 0 ? 'atLeast' : 'auto' })),
    t('table.colWidth', 'Width', arg => core.setCellAttrs({ colwidth: Number(arg) > 0 ? [Math.round(ptToPx(Number(arg)))] : null })),
    t('table.distributeCols', 'Distribute Columns', () => core.distributeColumns),
    t('table.autofit', 'AutoFit', arg => core.setTableAttrs({ layout: arg === 'fixed' ? 'fixed' : 'autofit', ...(arg === 'window' ? { width: 100, widthType: 'pct' } : {}) })),
    t('table.cellAlign', 'Cell Alignment', arg => {
      const [v, h] = String(arg ?? 'top-left').split('-')
      return (state, dispatch) => {
        const ok = core.setCellAttrs({ vAlign: v === 'middle' ? 'center' : v })(state, dispatch ? tr => dispatch(tr) : undefined)
        if (!ok || !dispatch) return ok
        exec(core.setAlignment((h === 'center' ? 'center' : h === 'right' ? 'right' : 'left')), false)
        return true
      }
    }),
    t('table.toText', 'Convert to Text', arg => core.tableToText(typeof arg === 'string' ? arg : '\t')),
    dialogCmd('table.properties', 'Table Properties…', { type: 'tableProperties' }, { enabled: inTable }),
    // Picture / object format
    docCmd('picture.wrap', 'Wrap Text', arg => (s, d) => {
      const o = selectedObject(s)
      if (!o) return false
      const wrap = String(arg ?? 'inline')
      const pos = o.node.attrs.position as ObjectPosition | null | undefined
      return setObjectAttrs(o.pos, objectPatch(o.node, { wrap, ...(wrap === 'inline' ? { position: null } : pos ? { position: { ...pos, behindText: wrap === 'behind' } } : wrap === 'behind' || wrap === 'front' ? { position: anchoredPosition(o.pos, wrap === 'behind') } : {}) }))(s, d)
    }),
    docCmd('picture.positionPreset', 'Position', arg => (s, d) => {
      const o = selectedObject(s)
      if (!o || !('position' in o.node.attrs)) return false
      const preset = String(arg ?? 'inline')
      if (preset === 'inline') return setObjectAttrs(o.pos, { wrap: 'inline', position: null })(s, d)
      const [v, h] = preset.split('-') as ['top' | 'middle' | 'bottom', 'left' | 'center' | 'right']
      const wrap = o.node.attrs.wrap === 'inline' ? 'square' : String(o.node.attrs.wrap)
      return setObjectAttrs(o.pos, { wrap, position: presetPosition(v, h, wrap === 'behind') })(s, d)
    }),
    docCmd('picture.moveWithText', 'Move with Text', () => (s, d) => {
      const o = selectedObject(s)
      const pos = o?.node.attrs.position as ObjectPosition | null | undefined
      if (!o || !pos) return false
      const moving = pos.v.relative === 'paragraph' || pos.v.relative === 'line'
      return setObjectAttrs(o.pos, { position: { ...pos, v: { ...pos.v, relative: moving ? 'page' : 'paragraph', align: moving ? pos.v.align : null } } })(s, d)
    }, { checked: () => { const p = selectedObject()?.node.attrs.position as ObjectPosition | null | undefined; return Boolean(p && (p.v.relative === 'paragraph' || p.v.relative === 'line')) } }),
    docCmd('picture.order', 'Arrange', arg => (s, d) => {
      const o = selectedObject(s)
      if (!o || o.node.attrs.wrap === 'inline') return false
      const behind = arg === 'back'
      const pos = o.node.attrs.position as ObjectPosition | null | undefined
      return setObjectAttrs(o.pos, objectPatch(o.node, { wrap: behind ? 'behind' : 'front', position: pos ? { ...pos, behindText: behind } : anchoredPosition(o.pos, behind) }))(s, d)
    }),
    dialogCmd('picture.layout', 'More Layout Options…', { type: 'pictureLayout' }, { enabled: () => !readOnly() && Boolean(selectedObject() && 'wrap' in selectedObject()!.node.attrs) }),
    docCmd('picture.size', 'Size', arg => (s, d) => { const o = selectedObject(s); const a = arg as { width?: number; height?: number }; return o ? setObjectAttrs(o.pos, { ...(a?.width ? { width: a.width } : {}), ...(a?.height ? { height: a.height } : {}) })(s, d) : false }),
    docCmd('picture.rotate', 'Rotate', arg => (s, d) => { const o = selectedObject(s); return o ? setObjectAttrs(o.pos, { rotation: (((o.node.attrs.rotation as number) ?? 0) + Number(arg ?? 90) + 360) % 360 })(s, d) : false }),
    docCmd('picture.align', 'Position', arg => (s, d) => { const o = selectedObject(s); return o ? setObjectAttrs(o.pos, { align: arg ?? null })(s, d) : false }),
    docCmd('picture.border', 'Picture Border', arg => (s, d) => { const o = selectedObject(s); return o ? setObjectAttrs(o.pos, o.node.type.name === 'image' ? { border: typeof arg === 'string' ? { width: 1, ...(o.node.attrs.border as object | null), color: arg.toLowerCase() } : null } : { stroke: typeof arg === 'string' ? arg.toLowerCase() : 'none', ...(typeof arg === 'string' && !o.node.attrs.strokeWidth ? { strokeWidth: 1 } : {}) })(s, d) : false }),
    docCmd('picture.fill', 'Shape Fill', arg => (s, d) => { const o = selectedObject(s); return o && o.node.type.name === 'shape' ? setObjectAttrs(o.pos, { fill: typeof arg === 'string' ? arg.toLowerCase() : 'none', effects: core.mergeEffects(o.node.attrs.effects as ObjectEffects | null, { gradient: null }) })(s, d) : false }),
    { id: 'picture.altText', label: 'Alt Text…', doc: true, run: () => {
      const o = selectedObject()
      if (!o) return
      useUi.getState().openDialog({ type: 'prompt', title: 'Alt Text', label: 'Describe this object for people who use screen readers:', value: String(o.node.attrs.alt ?? o.node.attrs.title ?? ''), onOk: v => { exec(setObjectAttrs(o.pos, o.node.type.name === 'image' ? { alt: v } : { title: v })) } })
    }, enabled: () => !readOnly() && selectedObject() !== null },
    docCmd('picture.reset', 'Reset Picture', () => (s, d) => { const o = selectedObject(s); return o && o.node.type.name === 'image' ? setObjectAttrs(o.pos, { rotation: 0, crop: null, border: null, effects: null, wrap: 'inline', position: null })(s, d) : false }),
    dialogCmd('picture.editChart', 'Edit Data…', () => ({ type: 'chart', pos: selectedObject()?.pos }), { enabled: () => selectedObject()?.node.type.name === 'chart' })
  ]
}

/**
 * Change an object's attributes and keep it selected. setNodeMarkup replaces a leaf node, which would turn
 * the NodeSelection into a text selection (and drop the Picture Format tab) after every Position/Wrap/Size change.
 */
export function setObjectAttrs(pos: number, patch: Record<string, unknown>): Command {
  return (state, dispatch) => core.setNodeAttrsAt(pos, patch)(state, dispatch && (tr => {
    const wasSelected = state.selection instanceof NodeSelection && state.selection.from === pos
    if (wasSelected) { const at = tr.mapping.map(pos, -1); try { if (tr.doc.nodeAt(at)) tr.setSelection(NodeSelection.create(tr.doc, at)) } catch { /* keep mapped selection */ } }
    dispatch(tr)
  }))
}

/** Keep only attributes the node type has (charts have no position/distance). */
export function objectPatch(node: import('prosemirror-model').Node, patch: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(patch).filter(([k]) => k in node.attrs))
}
/** Word's Position gallery: fixed on the page, aligned within the margins. */
export function presetPosition(v: 'top' | 'middle' | 'bottom', h: 'left' | 'center' | 'right', behindText = false): ObjectPosition {
  return { h: { relative: 'margin', offset: 0, align: h }, v: { relative: 'margin', offset: 0, align: v === 'middle' ? 'center' : v }, behindText }
}

export function tableBorderPreset(kind: string): Record<string, unknown> | null {
  const e = { style: 'single', width: 0.5, color: '#000000' }
  switch (kind) {
    case 'none': return { top: { ...e, style: 'none' }, bottom: { ...e, style: 'none' }, left: { ...e, style: 'none' }, right: { ...e, style: 'none' }, insideH: { ...e, style: 'none' }, insideV: { ...e, style: 'none' } }
    case 'outside': return { top: e, bottom: e, left: e, right: e }
    case 'inside': return { insideH: e, insideV: e }
    default: return { top: e, bottom: e, left: e, right: e, insideH: e, insideV: e }
  }
}
