/** Contextual tabs: Table Design, Table Layout (cursor in a table), Picture Format (object selected). */
import type { JSX } from 'react'
import {
  PaintBucket, Grid3x3, TableProperties, MousePointerSquareDashed, Trash2, BetweenHorizontalStart, BetweenHorizontalEnd, BetweenVerticalStart, BetweenVerticalEnd,
  TableCellsMerge, TableCellsSplit, Columns3, Maximize2, Rows2, FileText, ArrowDownAZ, Paintbrush, TextAlignCenter
} from 'lucide-react'
import { run, isEnabled } from '@renderer/commands/registry'
import { RButton, RCheck, RColor, RDropdown, RSpin, RStack } from '../controls'
import { AdaptiveGroup as RGroup } from '../AdaptiveRibbon'
import { TableStylesGallery } from '../galleries'
import * as menus from '../menus'
import { Sigma } from 'lucide-react'
import { cellAt } from '@renderer/commands/actions/tables'
import { formatLength, parseLength } from '@renderer/util/units'
import { useSettings } from '@renderer/state/settings'
import { pxToPt } from '@core/model/units'
import { useDoc } from '@renderer/state/doc'
import { useCommandEnabled, useLive } from '../commandState'

export function TableDesignTab(): JSX.Element {
  return <>
    <RGroup label="Table Style Options" icon={TableProperties} priority={-1}>
      <RStack><RCheck label="Header Row" command="table.headerRow" /><RCheck label="Total Row" command="table.totalRow" /><RCheck label="Banded Rows" command="table.bandedRows" /></RStack>
      <RStack><RCheck label="First Column" command="table.firstColumn" /><RCheck label="Last Column" command="table.lastColumn" /><RCheck label="Banded Columns" command="table.bandedColumns" /></RStack>
    </RGroup>
    <RGroup label="Table Styles" icon={Paintbrush} priority={-1} gallery className="rb-group-styles"><TableStylesGallery /></RGroup>
    <RGroup label="Borders" icon={Grid3x3} compact launcher="table.properties">
      <RColor icon={PaintBucket} label="Shading" command="table.shading" initial="#DDEBF7" noneLabel="No Color" />
      <RDropdown icon={Grid3x3} label="Borders" large items={menus.tableBordersMenu} />
    </RGroup>
  </>
}

const ALIGN = ['top-left', 'top-center', 'top-right', 'middle-left', 'middle-center', 'middle-right', 'bottom-left', 'bottom-center', 'bottom-right']

/** Row height / column width of the cell at the selection (points; 0 = auto). */
function CellSizeSpins(): JSX.Element {
  const unit = useSettings(s => s.unit)
  const u = unit === 'pt' ? 'pt' : unit
  const height = useDoc(s => {
    const cell = cellAt(s.state)
    return ((cell ? s.state.doc.resolve(cell.pos).parent : null)?.attrs.height as number | null) ?? 0
  })
  const width = useDoc(s => pxToPt(((cellAt(s.state)?.node.attrs.colwidth as number[] | null) ?? [0])[0] ?? 0))
  const canHeight = useCommandEnabled('table.rowHeight', 12)
  const canWidth = useCommandEnabled('table.colWidth', 72)
  return <RStack className="rb-spin-stack">
    <RSpin icon={Rows2} label="Height" value={height} step={u === 'cm' ? 2.835 : 3.6} format={pt => pt ? formatLength(pt, u) : 'Auto'} parse={s => /^auto$/i.test(s.trim()) ? 0 : parseLength(s, u)} min={0} max={1584} disabled={!canHeight} onCommit={v => run('table.rowHeight', v)} />
    <RSpin icon={Columns3} label="Width" value={width} step={u === 'cm' ? 2.835 : 3.6} format={pt => pt ? formatLength(pt, u) : 'Auto'} parse={s => parseLength(s, u)} min={10} max={1584} disabled={!canWidth} onCommit={v => run('table.colWidth', v)} />
  </RStack>
}

function CellAlignGrid(): JSX.Element {
  const enabled = useLive(() => ALIGN.map(a => isEnabled('table.cellAlign', a) ? '1' : '0').join(''))
  return <div className="align-grid" role="group" aria-label="Cell alignment">
    {ALIGN.map((a, i) => <button key={a} type="button" className="rb-btn align-cell" aria-label={`Align ${a.replace('-', ' ')}`} title={`Align ${a.replace('-', ' ')}`} disabled={enabled[i] !== '1'} onMouseDown={e => e.preventDefault()} onClick={() => run('table.cellAlign', a)}>
      <AlignGlyph where={a} /></button>)}
  </div>
}

export function TableLayoutTab(): JSX.Element {
  return <>
    <RGroup label="Table" icon={TableProperties}>
      <RStack>
        <RButton icon={MousePointerSquareDashed} label="Select Table" command="table.select" showLabel />
        <RButton icon={TableProperties} label="Properties" command="table.properties" showLabel />
      </RStack>
    </RGroup>
    <RGroup label="Rows & Columns" icon={BetweenHorizontalStart} priority={-1} compact>
      <RDropdown icon={Trash2} label="Delete" large items={menus.tableDeleteMenu} />
      <RButton icon={BetweenHorizontalStart} label="Insert Above" command="table.insertRowAbove" large />
      <RStack>
        <RButton icon={BetweenHorizontalEnd} label="Insert Below" command="table.insertRowBelow" showLabel />
        <RButton icon={BetweenVerticalStart} label="Insert Left" command="table.insertColLeft" showLabel />
        <RButton icon={BetweenVerticalEnd} label="Insert Right" command="table.insertColRight" showLabel />
      </RStack>
    </RGroup>
    <RGroup label="Merge" icon={TableCellsMerge} priority={-1} compact>
      <RButton icon={TableCellsMerge} label="Merge Cells" command="table.merge" large />
      <RButton icon={TableCellsSplit} label="Split Cells" command="table.split" large />
    </RGroup>
    <RGroup label="Cell Size" icon={Maximize2} launcher="table.properties">
      <CellSizeSpins />
      <RStack>
        <RButton icon={Columns3} label="Distribute Columns" command="table.distributeCols" showLabel />
        <RDropdown icon={Maximize2} label="AutoFit" showLabel items={menus.autofitMenu} />
      </RStack>
    </RGroup>
    <RGroup label="Alignment" icon={TextAlignCenter} priority={-1}>
      <CellAlignGrid />
    </RGroup>
    <RGroup label="Data" icon={ArrowDownAZ}>
      <RStack>
        <RButton icon={Rows2} label="Repeat Header Rows" command="table.repeatHeader" showLabel />
        <RButton icon={FileText} label="Convert to Text" command="table.toText" showLabel />
        <RButton icon={ArrowDownAZ} label="Sort" command="format.sort" showLabel />
      </RStack>
      <RStack><RButton icon={Sigma} label="Formula" command="table.formula" showLabel /></RStack>
    </RGroup>
  </>
}

function AlignGlyph({ where }: { where: string }): JSX.Element {
  const [v, h] = where.split('-')
  const y = v === 'top' ? 3 : v === 'middle' ? 6.5 : 10
  const x1 = h === 'right' ? 6 : h === 'center' ? 4 : 2
  return <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.2"><rect x="0.5" y="0.5" width="15" height="15" opacity=".35" /><path d={`M${x1} ${y}h8M${x1} ${y + 2.5}h8`} /></svg>
}
