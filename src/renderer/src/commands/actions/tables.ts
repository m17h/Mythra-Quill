/** Table Design / Table Layout / Picture Format contextual tab commands. */
import * as core from '@core/commands'
import type { Command } from 'prosemirror-state'
import type { CommandDef } from '../registry'
import { docState, exec } from '../focus'
import { dialogCmd, docCmd, readOnly, selectedObject } from './common'
import { useUi } from '@renderer/state/ui'
import { ptToPx } from '@core/model/units'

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
    docCmd('picture.wrap', 'Wrap Text', arg => (s, d) => { const o = selectedObject(s); return o ? core.setNodeAttrsAt(o.pos, { wrap: String(arg ?? 'inline') })(s, d) : false }),
    docCmd('picture.size', 'Size', arg => (s, d) => { const o = selectedObject(s); const a = arg as { width?: number; height?: number }; return o ? core.setNodeAttrsAt(o.pos, { ...(a?.width ? { width: a.width } : {}), ...(a?.height ? { height: a.height } : {}) })(s, d) : false }),
    docCmd('picture.rotate', 'Rotate', arg => (s, d) => { const o = selectedObject(s); return o ? core.setNodeAttrsAt(o.pos, { rotation: (((o.node.attrs.rotation as number) ?? 0) + Number(arg ?? 90) + 360) % 360 })(s, d) : false }),
    docCmd('picture.align', 'Position', arg => (s, d) => { const o = selectedObject(s); return o ? core.setNodeAttrsAt(o.pos, { align: arg ?? null })(s, d) : false }),
    docCmd('picture.border', 'Picture Border', arg => (s, d) => { const o = selectedObject(s); return o ? core.setNodeAttrsAt(o.pos, o.node.type.name === 'image' ? { border: typeof arg === 'string' ? { color: arg, width: 1 } : null } : { stroke: typeof arg === 'string' ? arg : null })(s, d) : false }),
    docCmd('picture.fill', 'Shape Fill', arg => (s, d) => { const o = selectedObject(s); return o && o.node.type.name === 'shape' ? core.setNodeAttrsAt(o.pos, { fill: typeof arg === 'string' ? arg : 'transparent' })(s, d) : false }),
    { id: 'picture.altText', label: 'Alt Text…', doc: true, run: () => {
      const o = selectedObject()
      if (!o) return
      useUi.getState().openDialog({ type: 'prompt', title: 'Alt Text', label: 'Describe this object for people who use screen readers:', value: String(o.node.attrs.alt ?? o.node.attrs.title ?? ''), onOk: v => { exec(core.setNodeAttrsAt(o.pos, o.node.type.name === 'image' ? { alt: v } : { title: v })) } })
    }, enabled: () => !readOnly() && selectedObject() !== null },
    docCmd('picture.reset', 'Reset Picture', () => (s, d) => { const o = selectedObject(s); return o && o.node.type.name === 'image' ? core.setNodeAttrsAt(o.pos, { rotation: 0, crop: null, border: null, wrap: 'inline' })(s, d) : false }),
    dialogCmd('picture.editChart', 'Edit Data…', () => ({ type: 'chart', pos: selectedObject()?.pos }), { enabled: () => selectedObject()?.node.type.name === 'chart' })
  ]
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
