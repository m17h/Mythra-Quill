/** Layout > Columns (More Columns…) and Layout > Line Numbers (Line Numbering Options…) dialogs. */
import { useMemo, useState, type JSX } from 'react'
import type { Command } from 'prosemirror-state'
import * as core from '@core/commands'
import type { ColumnsDef, LineNumbering, SectionAttrs } from '@core/model/schema'
import { docState, exec } from '@renderer/commands/focus'
import { useSettings } from '@renderer/state/settings'
import { toast } from '@renderer/state/ui'
import { Field, LengthInput, Modal } from './Modal'
import { MIN_COL, colsOf, columnsDef, columnsProblem, equalCols, lineNumberMode, presetColumns, presetOf, resizeCol, textWidthOf, type Col, type ColumnPreset } from './columnsModel'

export type ApplyTo = 'section' | 'from_here' | 'all'

/** Run a command that may throw a validation error; report it instead of crashing. */
export function tryExec(cmd: Command, focus = true): boolean {
  try { return exec(cmd, focus) } catch (e) { toast(e instanceof Error ? e.message : String(e), 6000); return false }
}

/** Apply section columns with Word's Apply to: This section / This point forward / Whole document. */
export function applyColumns(def: ColumnsDef, applyTo: ApplyTo): boolean {
  if (applyTo === 'all') { try { core.validateColumns(def) } catch (e) { toast((e as Error).message); return false } return tryExec(core.setAllSectionAttrs({ columns: def })) }
  return tryExec(core.setColumns(def, applyTo))
}

const PRESETS: [ColumnPreset, string][] = [['one', 'One'], ['two', 'Two'], ['three', 'Three'], ['left', 'Left'], ['right', 'Right']]

/** Small icon for a column preset (also used by the ribbon menu). */
export function ColumnPresetIcon({ preset, size = 28 }: { preset: ColumnPreset; size?: number }): JSX.Element {
  const parts = preset === 'one' ? [1] : preset === 'two' ? [1, 1] : preset === 'three' ? [1, 1, 1] : preset === 'left' ? [1, 2] : [2, 1]
  const total = parts.reduce((a, b) => a + b, 0)
  let x = 3
  const avail = 22 - (parts.length - 1) * 2
  return <svg width={size} height={size} viewBox="0 0 28 28" fill="none" stroke="currentColor" strokeWidth="1" aria-hidden="true">
    <rect x="1.5" y="1.5" width="25" height="25" rx="1" opacity=".45" />
    {parts.map((p, i) => { const w = (avail * p) / total; const el = <g key={i}>{[6, 9, 12, 15, 18, 21].map(y => <path key={y} d={`M${x} ${y}h${w}`} />)}</g>; x += w + 2; return el })}
  </svg>
}

export function ColumnsDialog(): JSX.Element {
  const unit = useSettings.getState().unit
  const sec = useMemo(() => core.sectionAt(docState())?.node.attrs as SectionAttrs | undefined, [])
  const textWidth = sec ? textWidthOf(sec) : 468
  const initial = sec?.columns ?? { count: 1, space: 36, separator: false }
  const [count, setCountRaw] = useState(initial.count)
  const [equal, setEqual] = useState(initial.equalWidth !== false)
  const [space, setSpace] = useState(initial.space || 36)
  const [cols, setCols] = useState<Col[]>(() => colsOf(initial, textWidth))
  const [separator, setSeparator] = useState(initial.separator)
  const [applyTo, setApplyTo] = useState<ApplyTo>('section')
  const shown = equal ? equalCols(count, space, textWidth) : cols
  const setCount = (n: number) => {
    const c = Math.max(1, Math.min(12, Math.round(n) || 1))
    setCountRaw(c)
    setCols(equalCols(c, space, textWidth))
  }
  const choosePreset = (p: ColumnPreset) => {
    const d = presetColumns(p, textWidth)
    setCountRaw(d.count); setSpace(d.space); setEqual(d.equalWidth !== false); setCols(colsOf(d, textWidth))
  }
  const preset = presetOf(columnsDef(count, equal, shown, space, separator), textWidth)
  const problem = columnsProblem(count, shown, textWidth)
  const edit = (i: number, field: 'width' | 'space', v: number) => {
    if (equal) {
      if (field === 'space') setSpace(Math.max(0, v))
      else { const n = shown.length; setSpace(Math.max(0, (textWidth - Math.max(MIN_COL, v) * n) / Math.max(1, n - 1))) }
      return
    }
    setCols(resizeCol(cols, i, field, v, textWidth))
  }
  const rows = count > 1 ? shown : []
  return <Modal title="Columns" width={470} okDisabled={Boolean(problem)} onOk={() => {
    if (problem) { toast(problem); return false }
    return applyColumns(columnsDef(count, equal, shown, space, separator), applyTo)
  }}>
    <fieldset className="box"><legend>Presets</legend>
      <div className="row gap col-presets" role="radiogroup" aria-label="Presets">{PRESETS.map(([p, label]) => <button type="button" key={p} role="radio" aria-checked={preset === p} className={`col-preset-btn ${preset === p ? 'active' : ''}`} onClick={() => choosePreset(p)}><ColumnPresetIcon preset={p} /><span>{label}</span></button>)}</div>
    </fieldset>
    <div className="row gap" style={{ alignItems: 'flex-end' }}>
      <Field label="Number of columns:"><input type="number" min={1} max={12} value={count} onChange={e => setCount(Number(e.target.value))} style={{ width: 80 }} /></Field>
      <span className="flex" />
      <label className="check"><input type="checkbox" checked={separator} disabled={count < 2} onChange={e => setSeparator(e.target.checked)} />Line between</label>
    </div>
    <fieldset className="box"><legend>Width and spacing</legend>
      {count < 2 ? <p className="muted small" style={{ margin: 0 }}>One column: the text uses the full width between the margins ({formatPt(textWidth, unit)}).</p> : <>
        <div className="cols-table" role="table" aria-label="Column widths">
          <div className="cols-row cols-head" role="row"><span role="columnheader">Col #:</span><span role="columnheader">Width:</span><span role="columnheader">Spacing:</span></div>
          <div className="cols-body">{rows.map((c, i) => <div className="cols-row" role="row" key={i}>
            <span role="cell">{i + 1}:</span>
            <span role="cell"><LengthInput unit={unit} value={c.width} min={MIN_COL} max={textWidth} ariaLabel={`Column ${i + 1} width`} onChange={v => v !== null && edit(i, 'width', v)} /></span>
            <span role="cell">{i < rows.length - 1 ? <LengthInput unit={unit} value={c.space} min={0} max={textWidth} ariaLabel={`Column ${i + 1} spacing`} onChange={v => v !== null && edit(i, 'space', v)} /> : <span className="muted small">—</span>}</span>
          </div>)}</div>
        </div>
        <label className="check"><input type="checkbox" checked={equal} onChange={e => { const on = e.target.checked; setEqual(on); if (!on) setCols(equalCols(count, space, textWidth)) }} />Equal column width</label>
      </>}
    </fieldset>
    <div className="row gap" style={{ alignItems: 'flex-end' }}>
      <Field label="Apply to:"><select value={applyTo} onChange={e => setApplyTo(e.target.value as ApplyTo)}><option value="section">This section</option><option value="from_here">This point forward</option><option value="all">Whole document</option></select></Field>
      <span className="flex" />
      <div className="columns-preview" aria-label="Preview" style={{ width: 150 }}>
        {(count > 1 ? shown : [{ width: textWidth, space: 0 }]).map((c, i, arr) => <div key={i} style={{ flex: `${c.width} 0 0`, marginRight: i < arr.length - 1 ? `${(c.space / textWidth) * 134}px` : 0, borderRight: separator && i < arr.length - 1 ? '1px solid #999' : undefined, paddingRight: separator && i < arr.length - 1 ? 3 : 0 }}>{[0, 1, 2, 3, 4, 5].map(k => <i key={k} />)}</div>)}
      </div>
    </div>
    {problem && <div className="error-text small" role="alert">{problem}</div>}
  </Modal>
}
function formatPt(pt: number, unit: string): string { return unit === 'pt' ? `${Math.round(pt)} pt` : unit === 'cm' ? `${(pt / 72 * 2.54).toFixed(2)} cm` : unit === 'mm' ? `${(pt / 72 * 25.4).toFixed(1)} mm` : `${(pt / 72).toFixed(2)}"` }

// ---------------------------------------------------------------------------
// Line numbers
// ---------------------------------------------------------------------------
/**
 * Word's Line Numbers dialog. Standalone (Dialogs host) it applies to the current section; nested in Page
 * Setup it returns the value through `onDone` (applied with Page Setup's OK).
 */
export function LineNumbersDialog(props: { initial?: LineNumbering | null; onDone?: (v: LineNumbering | null) => void; onClose?: () => void }): JSX.Element {
  const unit = useSettings.getState().unit
  const cur = useMemo(() => props.initial !== undefined ? props.initial : ((core.sectionAt(docState())?.node.attrs as SectionAttrs | undefined)?.lineNumbers ?? null), [])
  const [on, setOn] = useState(Boolean(cur))
  const [start, setStart] = useState(Math.max(1, cur?.start ?? 1))
  const [distance, setDistance] = useState<number | null>(cur?.distance ? cur.distance : null)
  const [countBy, setCountBy] = useState(Math.max(1, cur?.countBy ?? 1))
  const mode = lineNumberMode(cur)
  const [restart, setRestart] = useState<LineNumbering['restart']>(mode === 'none' ? 'newPage' : mode)
  const value = (): LineNumbering | null => on ? { start: Math.max(1, Math.round(start)), countBy: Math.max(1, Math.round(countBy)), distance: distance ?? 0, restart } : null
  return <Modal title="Line Numbers" width={340} onClose={props.onClose} onOk={() => {
    const v = value()
    if (props.onDone) { props.onDone(v); return true }
    return tryExec(core.setLineNumbers(v, 'section'))
  }}>
    <label className="check"><input type="checkbox" checked={on} onChange={e => setOn(e.target.checked)} data-autofocus />Add line numbering</label>
    <div className="grid2" aria-disabled={!on}>
      <Field label="Start at:"><input type="number" min={1} max={32767} disabled={!on} value={start} onChange={e => setStart(Math.max(1, Number(e.target.value) || 1))} /></Field>
      <Field label="From text:"><LengthInput unit={unit} value={distance} allowEmpty placeholder="Auto" min={0} max={1584} ariaLabel="Distance from text" onChange={v => setDistance(v && v > 0 ? v : null)} /></Field>
      <Field label="Count by:"><input type="number" min={1} max={100} disabled={!on} value={countBy} onChange={e => setCountBy(Math.max(1, Number(e.target.value) || 1))} /></Field>
    </div>
    <fieldset className="box" disabled={!on}><legend>Numbering</legend>
      <label className="check block"><input type="radio" name="ln-restart" checked={restart === 'newPage'} onChange={() => setRestart('newPage')} />Restart each page</label>
      <label className="check block"><input type="radio" name="ln-restart" checked={restart === 'newSection'} onChange={() => setRestart('newSection')} />Restart each section</label>
      <label className="check block"><input type="radio" name="ln-restart" checked={restart === 'continuous'} onChange={() => setRestart('continuous')} />Continuous</label>
    </fieldset>
  </Modal>
}
