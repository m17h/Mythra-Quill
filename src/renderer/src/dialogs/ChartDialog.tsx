/** Insert Chart / Edit Data: chart types, a spreadsheet for the data (pastes from Excel) and chart elements. */
import { useEffect, useMemo, useRef, useState, type JSX } from 'react'
import * as core from '@core/commands'
import type { ChartOptions } from '@core/model/schema'
import { canStack, isRound, parseNumber, seriesColor } from '@core/model/chartData'
import { accentsOf, shadeColor, tintColor } from '@core/model/themes'
import { exec, target } from '@renderer/commands/focus'
import { currentTheme, selectInserted } from '@renderer/commands/actions/visual'
import { chartSvg } from '@renderer/editor/layout/chartDraw'
import { applyVariant, cellsOf, CHART_VARIANTS, colName, copyCells, dataOf, deleteCols, deleteRows, extent, insertCol, insertRow, pasteCells, setCells, transpose, variantOf, type Cells } from './chartSheet'
import { ColorField } from './ColorField'
import { tryExec } from './LayoutDialogs'
import { Field, Modal } from './Modal'

const START: Cells = [['', 'Series 1', 'Series 2', 'Series 3'], ['Category 1', '4.3', '2.4', '2'], ['Category 2', '2.5', '4.4', '2'], ['Category 3', '3.5', '1.8', '3'], ['Category 4', '4.5', '2.8', '5']]
interface Sel { r: number; c: number; r2: number; c2: number }

/** A small spreadsheet. A hidden text box owns the focus, so typing, copy and paste work like in Excel on every system. */
function Sheet({ cells, onChange }: { cells: Cells; onChange: (c: Cells) => void }): JSX.Element {
  const [sel, setSel] = useState<Sel>({ r: 1, c: 1, r2: 1, c2: 1 }), [edit, setEdit] = useState<string | null>(null), box = useRef<HTMLTextAreaElement>(null), wrap = useRef<HTMLDivElement>(null), dragging = useRef(false), past = useRef<Cells[]>([]), future = useRef<Cells[]>([])
  const used = extent(cells), rows = Math.min(5001, Math.max(14, used.rows + 4)), cols = Math.min(101, Math.max(8, used.cols + 3)), a = { r1: Math.min(sel.r, sel.r2), r2: Math.max(sel.r, sel.r2), c1: Math.min(sel.c, sel.c2), c2: Math.max(sel.c, sel.c2) }
  // Long sheets only draw the rows near the viewport.
  const [top, setTop] = useState(0), H = 24, from = Math.max(0, Math.floor(top / H) - 6), to = Math.min(rows, from + 32)
  const focus = () => { const b = box.current; if (b) { b.value = ' '; b.focus({ preventScroll: true }); b.select() } }
  const change = (next: Cells) => { past.current = [...past.current.slice(-60), cells]; future.current = []; onChange(next) }
  const goto = (r: number, c: number, extend = false) => { r = Math.max(0, Math.min(rows - 1, r)); c = Math.max(0, Math.min(cols - 1, c)); setSel(s => extend ? { ...s, r2: r, c2: c } : { r, c, r2: r, c2: c }); const w = wrap.current; if (w) { const y = r * H, x = 32 + c * 84; if (y < w.scrollTop) w.scrollTop = y; else if (y + 48 > w.scrollTop + w.clientHeight) w.scrollTop = y + 50 - w.clientHeight; if (x - 32 < w.scrollLeft) w.scrollLeft = x - 32; else if (x + 84 > w.scrollLeft + w.clientWidth) w.scrollLeft = x + 86 - w.clientWidth } }
  const commit = (dr = 0, dc = 0) => { if (edit !== null) { if (edit !== (cells[sel.r]?.[sel.c] ?? '')) change(setCells(cells, sel.r, sel.c, [[edit]])); setEdit(null) } if (dr || dc) goto(sel.r + dr, sel.c + dc) }
  useEffect(() => { if (edit === null && wrap.current?.contains(document.activeElement)) focus() }, [edit, sel])
  const clear = () => change(setCells(cells, a.r1, a.c1, Array.from({ length: a.r2 - a.r1 + 1 }, () => Array.from({ length: a.c2 - a.c1 + 1 }, () => ''))))
  const undo = (redo: boolean) => { const src = redo ? future : past, dst = redo ? past : future, last = src.current.at(-1); if (last) { src.current = src.current.slice(0, -1); dst.current = [...dst.current, cells]; onChange(last) } }
  const key = (e: React.KeyboardEvent) => {
    const mod = e.ctrlKey || e.metaKey, d = ({ ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] } as Record<string, [number, number]>)[e.key]
    if (e.nativeEvent.isComposing) return
    if (d) { e.preventDefault(); const r = e.shiftKey ? sel.r2 : sel.r, c = e.shiftKey ? sel.c2 : sel.c; goto(mod ? d[0] < 0 ? 0 : d[0] > 0 ? Math.max(0, used.rows - 1) : r : r + d[0], mod ? d[1] < 0 ? 0 : d[1] > 0 ? Math.max(0, used.cols - 1) : c : c + d[1], e.shiftKey) }
    else if (e.key === 'Enter') { e.preventDefault(); goto(sel.r + (e.shiftKey ? -1 : 1), sel.c) }
    else if (e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); goto(sel.r, sel.c + (e.shiftKey ? -1 : 1)) }
    else if (e.key === 'F2') { e.preventDefault(); setEdit(cells[sel.r]?.[sel.c] ?? '') }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); clear() }
    else if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); setSel({ r: 0, c: 0, r2: Math.max(0, used.rows - 1), c2: Math.max(0, used.cols - 1) }) }
    else if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(e.shiftKey) }
    else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); undo(true) }
  }
  const copy = (e: React.ClipboardEvent, cut: boolean) => { e.preventDefault(); e.clipboardData.setData('text/plain', copyCells(cells, a.r1, a.c1, a.r2, a.c2)); if (cut) clear() }
  const paste = (e: React.ClipboardEvent) => { e.preventDefault(); const text = e.clipboardData.getData('text/plain'); if (!text) return; let r = pasteCells(cells, a.r1, a.c1, text); if (cells === START && !a.r1 && !a.c1 && r.rows > 1 && r.cols > 1) r = pasteCells([], 0, 0, text) /* a whole table replaces the sample data */; change(r.cells); setSel({ r: a.r1, c: a.c1, r2: a.r1 + r.rows - 1, c2: a.c1 + r.cols - 1 }) }
  const btn = (label: string, run: () => void, disabled = false) => <button type="button" className="btn small-btn" disabled={disabled} onMouseDown={e => e.preventDefault()} onClick={() => { commit(); run(); focus() }}>{label}</button>
  return <div className="col gap no-enter">
    <div className="sheet" ref={wrap} onScroll={e => { const y = e.currentTarget.scrollTop; if (Math.abs(y - top) > H * 2) setTop(y) }} onMouseUp={() => { dragging.current = false }} onMouseLeave={() => { dragging.current = false }}>
      <textarea ref={box} aria-label={`Cell ${colName(sel.c)}${sel.r + 1}: ${cells[sel.r]?.[sel.c] || 'empty'}`} data-autofocus defaultValue=" " onFocus={e => e.currentTarget.select()} onKeyDown={key} onCopy={e => copy(e, false)} onCut={e => copy(e, true)} onPaste={paste} onChange={e => { const v = e.target.value; e.target.value = ' '; if (v.trim()) setEdit(v.trim()) }} style={{ position: 'sticky', left: 0, top: 0, width: 1, height: 1, opacity: 0, padding: 0, border: 0, float: 'left' }} />
      <table><thead><tr><th />{Array.from({ length: cols }, (_, c) => <th key={c}>{colName(c)}</th>)}</tr></thead><tbody>
        {from > 0 && <tr style={{ height: from * H }} />}
        {Array.from({ length: to - from }, (_, i) => from + i).map(r => <tr key={r}><th>{r + 1}</th>{Array.from({ length: cols }, (_, c) => {
          const v = cells[r]?.[c] ?? '', cur = sel.r === r && sel.c === c, data = r < used.rows && c < used.cols, value = r > 0 && c > 0, bad = value && v.trim() !== '' && !Number.isFinite(parseNumber(v))
          return <td key={c} title={bad ? 'This is not a number and counts as 0.' : v || undefined} className={`${value ? 'num' : ''} ${data ? r === 0 || c === 0 ? 'head' : 'data' : ''} ${bad ? 'bad' : ''} ${r >= a.r1 && r <= a.r2 && c >= a.c1 && c <= a.c2 && !cur ? 'sel' : ''} ${cur ? 'cur' : ''} ${cur && edit !== null ? 'edit' : ''}`}
            onMouseDown={e => { if (cur && edit !== null) return; e.preventDefault(); commit(); if (e.shiftKey) setSel(s => ({ ...s, r2: r, c2: c })); else { setSel({ r, c, r2: r, c2: c }); dragging.current = true } focus() }} onMouseEnter={() => { if (dragging.current) setSel(s => ({ ...s, r2: r, c2: c })) }} onDoubleClick={() => setEdit(v)}>
            {cur && edit !== null ? <input autoFocus aria-label={`Edit ${colName(c)}${r + 1}`} value={edit} onChange={e => setEdit(e.target.value)} onBlur={() => commit()} onKeyDown={e => { if (e.nativeEvent.isComposing) return; if (e.key === 'Enter') { e.preventDefault(); commit(e.shiftKey ? -1 : 1) } else if (e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); commit(0, e.shiftKey ? -1 : 1) } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setEdit(null) } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); commit(e.key === 'ArrowUp' ? -1 : 1) } }} /> : v}</td>
        })}</tr>)}
        {to < rows && <tr style={{ height: (rows - to) * H }} />}
      </tbody></table>
    </div>
    <div className="row gap" style={{ flexWrap: 'wrap' }}>{btn('Insert Row', () => change(insertRow(cells, a.r1)))}{btn('Insert Column', () => change(insertCol(cells, a.c1)))}{btn('Delete Rows', () => change(deleteRows(cells, a.r1, a.r2)), a.r1 >= used.rows)}{btn('Delete Columns', () => change(deleteCols(cells, a.c1, a.c2)), a.c1 >= used.cols)}{btn('Switch Row/Column', () => change(transpose(cells)), !used.rows)}</div>
  </div>
}

const FORMATS: [string, string][] = [['General', 'General'], ['0', '0'], ['0.0', '0.0'], ['#,##0', '1,000'], ['#,##0.00', '1,000.00'], ['0%', '0%'], ['0.0%', '0.0%'], ['$#,##0', '$1,000'], ['€#,##0', '€1,000'], ['£#,##0', '£1,000']]
export function ChartDialog({ pos }: { pos?: number }): JSX.Element {
  const node = pos !== undefined ? target('text').state.doc.nodeAt(pos) : null, chart = node?.type.name === 'chart' ? node.attrs : null, theme = useMemo(currentTheme, [])
  const [cells, setSheet] = useState<Cells>(() => chart ? cellsOf(chart as never) : START), [type, setType] = useState<string>(chart?.chartType ?? 'column'), [title, setTitle] = useState<string>(chart?.title ?? 'Chart Title'), [legend, setLegend] = useState<boolean>(chart?.legend ?? true), [o, setO] = useState<ChartOptions>((chart?.options as ChartOptions | null) ?? {})
  const data = useMemo(() => dataOf(cells), [cells]), variant = variantOf(type, o), accents = accentsOf(theme), set = (p: ChartOptions) => setO(x => Object.fromEntries(Object.entries({ ...x, ...p }).filter(([, v]) => v !== undefined && v !== '')) as ChartOptions)
  const round = isRound(type), count = data?.series.length ?? 0, combo = ['column', 'line', 'area'].includes(type) && !round
  const W = Number(chart?.width) || 360, H = Number(chart?.height) || 216
  const attrs = data && { chartType: type, title, categories: data.categories, series: data.series, legend, options: Object.keys(o).length ? o : null }
  const svg = useMemo(() => attrs ? chartSvg({ ...attrs, options: { ...o, colors: o.colors ?? accents } }, W * 4 / 3, H * 4 / 3) : '', [data, type, title, legend, o])
  const seriesOpt = (i: number, p: NonNullable<ChartOptions['seriesOptions']>[number]) => { const list = Array.from({ length: Math.max(count, o.seriesOptions?.length ?? 0) }, (_, k) => ({ ...o.seriesOptions?.[k], ...(k === i ? p : {}) })).map(s => Object.fromEntries(Object.entries(s).filter(([, v]) => v !== undefined && v !== null && v !== false))); set({ seriesOptions: list.some(s => Object.keys(s).length) ? list : undefined }) }
  const schemes: [string, string[] | undefined][] = [['Theme colors', undefined], ...accents.map((c, i): [string, string[]] => [`Accent ${i + 1}, light to dark`, [tintColor(c, 0.45), tintColor(c, 0.7), c, shadeColor(c, 0.78), shadeColor(c, 0.58), shadeColor(c, 0.4)]])], scheme = schemes.findIndex(s => JSON.stringify(s[1]) === JSON.stringify(o.colors) || (!s[1] && JSON.stringify(o.colors) === JSON.stringify(accents)))
  const ok = () => {
    if (!attrs) return false
    return chart ? tryExec(core.patchObject(pos!, () => attrs)) : exec(selectInserted(core.insertChart(attrs)), true, 'text')
  }
  const text = (label: string, k: 'xTitle' | 'yTitle' | 'y2Title') => <Field label={label}><input value={o[k] ?? ''} placeholder="None" onChange={e => set({ [k]: e.target.value })} /></Field>
  const limit = (label: string, k: 'yMin' | 'yMax') => <Field label={label}><input type="number" step="any" value={o[k] ?? ''} placeholder="Auto" onChange={e => set({ [k]: e.target.value === '' ? undefined : Number(e.target.value) })} /></Field>
  return <Modal title={chart ? 'Edit Chart' : 'Insert Chart'} width={1010} okLabel={chart ? 'Update' : 'Insert'} okDisabled={!data} onOk={ok}>
    <div className="chart-editor">
      <div className="list-box chart-kinds" role="listbox" aria-label="Chart type">{CHART_VARIANTS.map(v => <div key={v.id} role="option" tabIndex={0} aria-selected={variant === v.id} className={`list-item ${variant === v.id ? 'active' : ''}`} title={v.label} style={{ whiteSpace: 'normal' }} onKeyDown={e => { if (e.key === ' ') { e.preventDefault(); e.currentTarget.click() } }} onClick={() => { const n = applyVariant(v.id, o, count); setType(n.type); setO(n.options) }}>{v.label}</div>)}</div>
      <div className="col gap"><span className="field-label">Series names go in row 1 and categories in column A. You can paste from Excel.</span>
        <Sheet cells={cells} onChange={setSheet} />
        {data && data.bad > 0 && <span className="small" role="status" style={{ color: 'var(--danger)' }}>{data.bad === 1 ? '1 cell is' : `${data.bad} cells are`} not a number and count as 0.</span>}{round && count > 1 && type === 'pie' && <span className="muted small">A pie chart shows the first series only.</span>}</div>
      <div className="col gap">
        <div className="dlg-paper chart-preview" style={{ height: 196 }} aria-label="Chart preview" dangerouslySetInnerHTML={{ __html: svg.replace(/^<svg([^>]*?) width="[^"]*" height="[^"]*"/, '<svg$1 width="100%" height="184"') || '<span style="color:#666">Enter data to see the chart.</span>' }} />
        <div className="chart-opts">
          <Field label="Chart title:"><input value={title} placeholder="None" onChange={e => setTitle(e.target.value)} /></Field>
          <div className="grid2">
            <Field label="Legend:"><select value={legend ? o.legendPosition ?? 'bottom' : 'none'} onChange={e => { const v = e.target.value; setLegend(v !== 'none'); if (v !== 'none') set({ legendPosition: v as 'bottom' }) }}><option value="none">None</option><option value="bottom">Bottom</option><option value="right">Right</option><option value="top">Top</option><option value="left">Left</option></select></Field>
            <Field label="Data labels:"><select value={o.dataLabels ?? 'none'} onChange={e => set({ dataLabels: e.target.value === 'none' ? undefined : e.target.value as 'value' })}><option value="none">None</option><option value="value">Values</option>{round && <option value="percent">Percentages</option>}<option value="category">Categories</option></select></Field>
            {!round && <>{text('Horizontal axis title:', type === 'bar' ? 'yTitle' : 'xTitle')}{text('Vertical axis title:', type === 'bar' ? 'xTitle' : 'yTitle')}</>}
            {combo && o.seriesOptions?.some(s => s?.secondary) && text('Secondary axis title:', 'y2Title')}
            <Field label="Number format:"><select value={o.numberFormat ?? 'General'} onChange={e => set({ numberFormat: e.target.value === 'General' ? undefined : e.target.value })}>{[...FORMATS, ...(o.numberFormat && !FORMATS.some(f => f[0] === o.numberFormat) ? [[o.numberFormat, o.numberFormat]] : [])].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
            <Field label="Colors:"><select value={scheme < 0 ? 'own' : scheme} onChange={e => { if (e.target.value !== 'own') set({ colors: schemes[Number(e.target.value)][1] ?? (theme.name === 'Office' ? undefined : accents) }) }}>{scheme < 0 && <option value="own">Custom</option>}{schemes.map(([l], i) => <option key={l} value={i}>{l}</option>)}</select></Field>
            {!round && <>{limit('Axis minimum:', 'yMin')}{limit('Axis maximum:', 'yMax')}</>}
            {type === 'doughnut' && <Field label="Hole size (%):"><input type="number" min={10} max={90} value={o.holeSize ?? 50} onChange={e => set({ holeSize: Math.min(90, Math.max(10, Number(e.target.value) || 50)) })} /></Field>}
          </div>
          {!round && <div className="row gap"><label className="check"><input type="checkbox" checked={o.gridlines?.major !== false} onChange={e => set({ gridlines: { ...o.gridlines, major: e.target.checked } })} />Gridlines</label><label className="check"><input type="checkbox" checked={!!o.gridlines?.vertical} onChange={e => set({ gridlines: { ...o.gridlines, vertical: e.target.checked } })} />Category gridlines</label></div>}
          {data && !round && <fieldset className="box"><legend>Series</legend>{data.series.slice(0, 30).map((s, i) => { const so = o.seriesOptions?.[i]; return <div key={i} className="row gap" style={{ flexWrap: 'wrap' }}><ColorField label={`Color of ${s.name}`} noneLabel="Automatic" value={seriesColor(o, i, accents)} onChange={c => seriesOpt(i, { color: c })} /><span style={{ flex: 1, minWidth: 60, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.name}</span>
            {combo && <select aria-label={`Chart type of ${s.name}`} value={so?.type ?? type} onChange={e => seriesOpt(i, { type: e.target.value === type ? null : e.target.value as 'line' })}><option value="column">Column</option><option value="line">Line</option><option value="area">Area</option></select>}
            {combo && <label className="check" title="Secondary axis"><input type="checkbox" checked={!!so?.secondary} onChange={e => seriesOpt(i, { secondary: e.target.checked })} />2nd axis</label>}
            {!canStack(type) || !o.grouping || o.grouping === 'clustered' ? <label className="check"><input type="checkbox" checked={!!so?.trendline} onChange={e => seriesOpt(i, { trendline: e.target.checked })} />Trendline</label> : null}</div> })}</fieldset>}
        </div>
      </div>
    </div>
  </Modal>
}
