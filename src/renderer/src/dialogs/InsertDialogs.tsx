/** Insert Table, Convert Text to Table, Link, Bookmark, Symbol, Equation, Date & Time, Field, Caption, Chart, TOC, Table Properties. */
import { useEffect, useMemo, useState, type JSX } from 'react'
import { KATEX_MACROS, loadKatex } from '@renderer/editor/render'
import * as core from '@core/commands'
import { docAttrs, documentOutline } from '@core/model/document'
import { schema } from '@core/model/schema'
import { pxToPt, ptToPx } from '@core/model/units'
import { docState, exec } from '@renderer/commands/focus'
import { markRangeAt, selectRange, selectedObject } from '@renderer/commands/actions/common'
import { removeLink, goToBookmark } from '@renderer/commands/actions/inserting'
import { tableAt, cellAt } from '@renderer/commands/actions/tables'
import { tableStyles } from '@renderer/toolbar/galleries'
import { useSettings } from '@renderer/state/settings'
import { toast } from '@renderer/state/ui'
import { closeDialog, ColorInput, Field, LengthInput, Modal, Tabs } from './Modal'

// ---------------------------------------------------------------------------
export function InsertTableDialog(): JSX.Element {
  const [rows, setRows] = useState(2)
  const [cols, setCols] = useState(5)
  const [header, setHeader] = useState(false)
  const [styleId, setStyleId] = useState('TableGrid')
  const sheet = docAttrs(docState().doc).styles
  const valid = rows >= 1 && rows <= 500 && cols >= 1 && cols <= 63
  return <Modal title="Insert Table" width={320} okDisabled={!valid} onOk={() => exec(core.insertTable(rows, cols, { styleId, header }))}>
    <fieldset className="box"><legend>Table size</legend><div className="grid2">
      <Field label="Number of columns:"><input type="number" min={1} max={63} value={cols} onChange={e => setCols(Number(e.target.value))} /></Field>
      <Field label="Number of rows:"><input type="number" min={1} max={500} value={rows} onChange={e => setRows(Number(e.target.value))} /></Field>
    </div></fieldset>
    <Field label="Table style:"><select value={styleId} onChange={e => setStyleId(e.target.value)}>{tableStyles(sheet).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
    <label className="check"><input type="checkbox" checked={header} onChange={e => setHeader(e.target.checked)} />Repeat first row as header</label>
  </Modal>
}

export function TextToTableDialog(): JSX.Element {
  const [sep, setSep] = useState<'\t' | ',' | ';' | 'other'>('\t')
  const [other, setOther] = useState('-')
  const s = sep === 'other' ? other : sep
  return <Modal title="Convert Text to Table" width={340} okDisabled={!s} onOk={() => exec(core.textToTable(s))}>
    <fieldset className="box"><legend>Separate text at</legend>
      <label className="check block"><input type="radio" name="sep" checked={sep === '\t'} onChange={() => setSep('\t')} />Tabs</label>
      <label className="check block"><input type="radio" name="sep" checked={sep === ','} onChange={() => setSep(',')} />Commas</label>
      <label className="check block"><input type="radio" name="sep" checked={sep === ';'} onChange={() => setSep(';')} />Semicolons</label>
      <label className="check block"><input type="radio" name="sep" checked={sep === 'other'} onChange={() => setSep('other')} />Other: <input value={other} maxLength={3} onChange={e => setOther(e.target.value)} style={{ width: 40 }} /></label>
    </fieldset>
  </Modal>
}

// ---------------------------------------------------------------------------
export function bookmarks(): string[] {
  const out: string[] = []
  docState().doc.descendants(n => { if (n.type === schema.nodes.bookmark && n.attrs.name) out.push(n.attrs.name as string); return true })
  return [...new Set(out)].sort()
}

export function LinkDialog(): JSX.Element {
  const state = docState()
  const existing = useMemo(() => markRangeAt('link', state), [])
  const initialText = existing ? state.doc.textBetween(existing.from, existing.to) : core.selectedText(state)
  const [href, setHref] = useState((existing?.attrs.href as string) ?? '')
  const [text, setText] = useState(initialText)
  const [tab, setTab] = useState<'web' | 'place' | 'email'>(((existing?.attrs.href as string) ?? '').startsWith('#') ? 'place' : ((existing?.attrs.href as string) ?? '').startsWith('mailto:') ? 'email' : 'web')
  const [subject, setSubject] = useState('')
  const headings = documentOutline(state.doc)
  const normalized = (() => {
    const h = href.trim()
    if (!h) return ''
    if (tab === 'email') return h.startsWith('mailto:') ? h : `mailto:${h}${subject ? `?subject=${encodeURIComponent(subject)}` : ''}`
    if (tab === 'place') return h.startsWith('#') ? h : `#${h}`
    if (/^(https?:|mailto:|tel:|#)/i.test(h)) return h
    if (/^[\w.-]+@[\w-]+\.[\w.]+$/.test(h)) return `mailto:${h}`
    return `https://${h}`
  })()
  const ok = () => {
    if (!normalized) return false
    try {
      if (existing) selectRange(existing.from, existing.to, false)
      const sel = docState().selection
      const changedText = text && text !== (existing ? initialText : core.selectedText(docState()))
      return exec(core.insertLink(normalized, sel.empty || changedText ? (text || undefined) : undefined), true, 'text')
    } catch (e) { toast(e instanceof Error ? e.message : String(e)); return false }
  }
  return <Modal title={existing ? 'Edit Hyperlink' : 'Insert Hyperlink'} width={480} okDisabled={!normalized} onOk={ok}
    footer={existing ? <button type="button" className="btn danger" onClick={() => { removeLink(); closeDialog() }}>Remove Link</button> : undefined}>
    <Field label="Text to display:"><input value={text} onChange={e => setText(e.target.value)} /></Field>
    <Tabs tabs={[['web', 'Existing Web Page'], ['place', 'Place in This Document'], ['email', 'E-mail Address']]} value={tab} onChange={t => { setTab(t); setHref('') }} />
    {tab === 'web' && <Field label="Address:"><input value={href} placeholder="https://" onChange={e => setHref(e.target.value)} data-autofocus /></Field>}
    {tab === 'email' && <><Field label="E-mail address:"><input value={href.replace(/^mailto:/, '')} onChange={e => setHref(e.target.value)} /></Field><Field label="Subject:"><input value={subject} onChange={e => setSubject(e.target.value)} /></Field></>}
    {tab === 'place' && <div className="list-box" style={{ height: 180 }} role="listbox">
      <div className="list-heading">Bookmarks</div>
      {bookmarks().map(b => <div key={b} role="option" aria-selected={href === `#${b}`} className={`list-item ${href === `#${b}` ? 'active' : ''}`} onClick={() => setHref(`#${b}`)}>{b}</div>)}
      {!bookmarks().length && <div className="list-item muted">No bookmarks</div>}
      <div className="list-heading">Headings</div>
      {headings.filter(h => h.id && h.text).map(h => <div key={h.pos} role="option" aria-selected={href === `#${h.id}`} className={`list-item ${href === `#${h.id}` ? 'active' : ''}`} style={{ paddingLeft: 8 + (h.level - 1) * 12 }} onClick={() => setHref(`#${h.id}`)}>{h.text}</div>)}
    </div>}
  </Modal>
}

export function BookmarkDialog(): JSX.Element {
  const [name, setName] = useState('')
  const list = bookmarks()
  const valid = /^[A-Za-z][\w]{0,39}$/.test(name)
  return <Modal title="Bookmark" width={340}
    footer={<>
      <button type="button" className="btn" disabled={!list.includes(name)} onClick={() => { closeDialog(); goToBookmark(name) }}>Go To</button>
      <button type="button" className="btn" disabled={!valid} onClick={() => { if (exec(core.insertBookmark(name))) closeDialog() }}>Add</button>
    </>}>
    <Field label="Bookmark name:"><input value={name} onChange={e => setName(e.target.value.replace(/\s/g, '_'))} aria-invalid={Boolean(name) && !valid} data-autofocus /></Field>
    {name && !valid && <div className="error-text small">Names start with a letter and contain only letters, numbers and underscores (max 40).</div>}
    <div className="list-box" style={{ height: 140 }} role="listbox">{list.map(b => <div key={b} role="option" aria-selected={name === b} className={`list-item ${name === b ? 'active' : ''}`} onClick={() => setName(b)} onDoubleClick={() => { closeDialog(); goToBookmark(b) }}>{b}</div>)}</div>
  </Modal>
}

// ---------------------------------------------------------------------------
const SYMBOL_SETS: [string, [number, number][]][] = [
  ['Latin-1 Supplement', [[0xa1, 0xff]]], ['Latin Extended-A', [[0x100, 0x17f]]], ['Greek', [[0x391, 0x3a9], [0x3b1, 0x3c9]]],
  ['General Punctuation', [[0x2010, 0x2027], [0x2030, 0x203a]]], ['Currency', [[0x20a0, 0x20bf]]], ['Letterlike', [[0x2100, 0x214f]]], ['Arrows', [[0x2190, 0x21ff]]],
  ['Math Operators', [[0x2200, 0x22ff]]], ['Box & Shapes', [[0x2500, 0x257f], [0x25a0, 0x25ff]]], ['Misc Symbols', [[0x2600, 0x26ff]]], ['Dingbats', [[0x2700, 0x27bf]]]
]
export function symbolsOf(ranges: [number, number][]): string[] {
  const out: string[] = []
  for (const [a, b] of ranges) for (let c = a; c <= b; c++) { if (c === 0xad) continue; out.push(String.fromCodePoint(c)) }
  return out
}
export function SymbolDialog(): JSX.Element {
  const [set, setSet] = useState(0)
  const [sel, setSel] = useState<string>('')
  const recent = useSettings(s => s.recentSymbols)
  const insert = (ch: string) => {
    if (!ch) return
    exec(core.insertText(ch), true, 'text')
    useSettings.getState().update({ recentSymbols: [ch, ...recent.filter(x => x !== ch)].slice(0, 20) })
  }
  const chars = symbolsOf(SYMBOL_SETS[set][1])
  return <Modal title="Symbol" width={560} footer={<button type="button" className="btn primary" disabled={!sel} onClick={() => insert(sel)}>Insert</button>} cancelLabel="Close">
    <Field label="Subset:" inline><select value={set} onChange={e => setSet(Number(e.target.value))}>{SYMBOL_SETS.map(([n], i) => <option key={n} value={i}>{n}</option>)}</select></Field>
    <div className="symbol-grid no-enter" role="grid" aria-label="Symbols">{chars.map(c => <button type="button" key={c} className={`sym-cell ${sel === c ? 'active' : ''}`} onClick={() => setSel(c)} onDoubleClick={() => insert(c)} title={`U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`}>{c}</button>)}</div>
    <div className="muted small">Recently used symbols:</div>
    <div className="row gap wrap">{recent.map(c => <button type="button" key={c} className="sym-cell" onClick={() => setSel(c)} onDoubleClick={() => insert(c)}>{c}</button>)}</div>
    {sel && <div className="small">Unicode name position: U+{sel.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')} — double-click a symbol to insert it.</div>}
  </Modal>
}

// ---------------------------------------------------------------------------
const EQ_TEMPLATES: [string, string][] = [['Fraction', '\\frac{a}{b}'], ['Square root', '\\sqrt{x}'], ['Power', 'x^{2}'], ['Subscript', 'x_{i}'], ['Sum', '\\sum_{i=1}^{n} x_i'], ['Integral', '\\int_{a}^{b} f(x)\\,dx'],
  ['Quadratic formula', 'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}'], ['Pythagoras', 'a^2 + b^2 = c^2'], ['Matrix', '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}'], ['Limit', '\\lim_{x \\to \\infty} f(x)']]
export function EquationDialog(): JSX.Element {
  const obj = selectedObject()
  const editing = obj?.node.type.name === 'equation' ? obj : null
  const [latex, setLatex] = useState((editing?.node.attrs.latex as string) ?? '')
  const [display, setDisplay] = useState(Boolean(editing?.node.attrs.display))
  const [html, setHtml] = useState('')
  useEffect(() => {
    // KaTeX and its stylesheet are the editor's lazy maths chunk (usually already loaded by now).
    let live = true
    loadKatex().then(katex => {
      if (!live) return
      try { setHtml(katex.renderToString(latex || '\\square', { macros: { ...KATEX_MACROS }, throwOnError: true, displayMode: display })) } catch (e) { setHtml(`<span class="error-text">${String((e as Error).message).replace(/</g, '&lt;')}</span>`) }
    }, () => { if (live) setHtml('<span class="error-text">The equation renderer could not be loaded.</span>') })
    return () => { live = false }
  }, [latex, display])
  return <Modal title={editing ? 'Edit Equation' : 'Insert Equation'} width={520} okDisabled={!latex.trim()} onOk={() => editing ? exec(core.setNodeAttrsAt(editing.pos, { latex, display })) : exec(core.insertEquation(latex, display), true, 'text')}>
    <div className="row gap wrap">{EQ_TEMPLATES.map(([n, t]) => <button type="button" key={n} className="btn small-btn" onClick={() => setLatex(l => l ? `${l} ${t}` : t)}>{n}</button>)}</div>
    <Field label="LaTeX:"><textarea className="dlg-textarea mono" rows={4} value={latex} spellCheck={false} onChange={e => setLatex(e.target.value)} data-autofocus /></Field>
    <label className="check"><input type="checkbox" checked={display} onChange={e => setDisplay(e.target.checked)} />Display (on its own line)</label>
    <fieldset className="box"><legend>Preview</legend><div className="eq-preview" dangerouslySetInnerHTML={{ __html: html }} /></fieldset>
  </Modal>
}

// ---------------------------------------------------------------------------
export const DATE_FORMATS = ['M/d/yyyy', 'dddd, MMMM d, yyyy', 'MMMM d, yyyy', 'M/d/yy', 'yyyy-MM-dd', 'd-MMM-yy', 'M.d.yyyy', 'MMM. d, yy', 'd MMMM yyyy', 'MMMM yy', 'MMM-yy', 'M/d/yyyy h:mm am/pm', 'M/d/yyyy h:mm:ss am/pm', 'h:mm am/pm', 'h:mm:ss am/pm', 'HH:mm', 'HH:mm:ss']
export function DateTimeDialog(): JSX.Element {
  const [fmt, setFmt] = useState(DATE_FORMATS[0])
  const [asField, setAsField] = useState(false)
  const now = new Date()
  return <Modal title="Date and Time" width={360} onOk={() => exec(core.insertDateTime(fmt, asField), true, 'text')}>
    <div className="list-box" style={{ height: 260 }} role="listbox" aria-label="Available formats">{DATE_FORMATS.map(f => <div key={f} role="option" aria-selected={fmt === f} className={`list-item ${fmt === f ? 'active' : ''}`} onClick={() => setFmt(f)} onDoubleClick={() => { exec(core.insertDateTime(f, asField), true, 'text'); closeDialog() }}>{core.formatDate(now, f)}</div>)}</div>
    <label className="check"><input type="checkbox" checked={asField} onChange={e => setAsField(e.target.checked)} />Update automatically</label>
  </Modal>
}

const FIELDS: [string, string][] = [['PAGE', 'Page number'], ['NUMPAGES', 'Number of pages'], ['SECTIONPAGES', 'Pages in section'], ['DATE', 'Current date'], ['TIME', 'Current time'], ['AUTHOR', 'Document author'], ['TITLE', 'Document title'], ['FILENAME', 'File name'], ['NUMWORDS', 'Number of words']]
export function FieldDialog(): JSX.Element {
  const [type, setType] = useState('PAGE')
  const [format, setFormat] = useState(DATE_FORMATS[0])
  return <Modal title="Field" width={380} onOk={() => exec(core.insertField(type, type === 'DATE' || type === 'TIME' ? { format: type === 'TIME' ? 'h:mm am/pm' : format } : {}), true, 'text')}>
    <div className="list-box" style={{ height: 200 }} role="listbox" aria-label="Field names">{FIELDS.map(([t, d]) => <div key={t} role="option" aria-selected={type === t} className={`list-item ${type === t ? 'active' : ''}`} onClick={() => setType(t)}><b className="mono">{t}</b><span className="muted">{d}</span></div>)}</div>
    {type === 'DATE' && <Field label="Date format:"><select value={format} onChange={e => setFormat(e.target.value)}>{DATE_FORMATS.slice(0, 11).map(f => <option key={f} value={f}>{f}</option>)}</select></Field>}
  </Modal>
}

export function CaptionDialog(): JSX.Element {
  const inTable = Boolean(tableAt())
  const [label, setLabel] = useState<'Figure' | 'Table' | 'Equation'>(inTable ? 'Table' : 'Figure')
  const [text, setText] = useState('')
  const [position, setPosition] = useState<'above' | 'below'>(inTable ? 'above' : 'below')
  return <Modal title="Caption" width={360} onOk={() => exec(core.insertCaption(label, text.trim(), position))}>
    <Field label="Caption:"><div className="caption-input"><span>{label} 1</span><input value={text} placeholder=": description" onChange={e => setText(e.target.value)} data-autofocus /></div></Field>
    <div className="grid2">
      <Field label="Label:"><select value={label} onChange={e => setLabel(e.target.value as typeof label)}><option>Figure</option><option>Table</option><option>Equation</option></select></Field>
      <Field label="Position:"><select value={position} onChange={e => setPosition(e.target.value as 'above' | 'below')}><option value="above">Above selected item</option><option value="below">Below selected item</option></select></Field>
    </div>
  </Modal>
}

export function TocDialog(): JSX.Element {
  const [levels, setLevels] = useState(3)
  const [title, setTitle] = useState('Contents')
  return <Modal title="Table of Contents" width={340} onOk={() => exec(core.insertToc({ levels, title }))}>
    <Field label="Title:"><input value={title} onChange={e => setTitle(e.target.value)} /></Field>
    <Field label="Show levels:"><input type="number" min={1} max={9} value={levels} onChange={e => setLevels(Math.max(1, Math.min(9, Number(e.target.value) || 3)))} /></Field>
    <div className="toc-preview">{Array.from({ length: Math.min(levels, 4) }, (_, i) => <div key={i} style={{ paddingLeft: i * 14 }}>Heading {i + 1} <span className="toc-dots" /> {i + 1}</div>)}</div>
  </Modal>
}

// ---------------------------------------------------------------------------
export const CHART_TYPES: [string, string][] = [['column', 'Column'], ['bar', 'Bar'], ['line', 'Line'], ['pie', 'Pie'], ['area', 'Area'], ['scatter', 'Scatter']]
export interface ChartData { chartType: string; title: string; categories: string[]; series: { name: string; values: number[] }[]; legend: boolean }
export function defaultChart(): ChartData {
  return { chartType: 'column', title: 'Chart Title', categories: ['Category 1', 'Category 2', 'Category 3', 'Category 4'], series: [{ name: 'Series 1', values: [4.3, 2.5, 3.5, 4.5] }, { name: 'Series 2', values: [2.4, 4.4, 1.8, 2.8] }, { name: 'Series 3', values: [2, 2, 3, 5] }], legend: true }
}
/** Parse a pasted TSV/CSV block (first row = series names, first column = categories). */
export function parseChartGrid(text: string): Pick<ChartData, 'categories' | 'series'> | null {
  // Keep a leading tab: the header row usually starts with an empty corner cell.
  const rows = text.replace(/^(\r?\n)+/, '').replace(/\s+$/, '').split(/\r?\n/).map(r => r.split(/\t|,/).map(c => c.trim()))
  if (rows.length < 2 || rows[0].length < 2) return null
  const names = rows[0].slice(1)
  const categories = rows.slice(1).map(r => r[0] ?? '')
  const series = names.map((name, i) => ({ name, values: rows.slice(1).map(r => Number(r[i + 1]) || 0) }))
  return { categories, series }
}
export function ChartDialog({ pos }: { pos?: number }): JSX.Element {
  const node = pos !== undefined ? docState().doc.nodeAt(pos) : null
  const [d, setD] = useState<ChartData>(node?.type.name === 'chart' ? { chartType: node.attrs.chartType, title: node.attrs.title, categories: [...node.attrs.categories], series: (node.attrs.series as ChartData['series']).map(s => ({ ...s, values: [...s.values] })), legend: node.attrs.legend } : defaultChart())
  const setCell = (r: number, c: number, v: string) => setD(x => {
    const n = { ...x, categories: [...x.categories], series: x.series.map(s => ({ ...s, values: [...s.values] })) }
    if (r < 0 && c >= 0) n.series[c].name = v
    else if (c < 0 && r >= 0) n.categories[r] = v
    else if (r >= 0 && c >= 0) n.series[c].values[r] = Number(v) || 0
    return n
  })
  const max = Math.max(1, ...d.series.flatMap(s => s.values))
  const colors = ['#156082', '#e97132', '#196b24', '#0f9ed5', '#a02b93', '#4ea72e']
  const ok = () => {
    const opts = { chartType: d.chartType, title: d.title, categories: d.categories, series: d.series, legend: d.legend }
    return node ? exec(core.setNodeAttrsAt(pos!, opts)) : exec(core.insertChart(opts))
  }
  return <Modal title={node ? 'Edit Chart Data' : 'Insert Chart'} width={640} onOk={ok}>
    <div className="row gap">
      <Field label="Chart type:"><select value={d.chartType} onChange={e => setD({ ...d, chartType: e.target.value })}>{CHART_TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
      <Field label="Title:" className="flex"><input value={d.title} onChange={e => setD({ ...d, title: e.target.value })} /></Field>
      <label className="check"><input type="checkbox" checked={d.legend} onChange={e => setD({ ...d, legend: e.target.checked })} />Legend</label>
    </div>
    <div className="row gap" style={{ alignItems: 'flex-start' }}>
      <div className="chart-grid-wrap no-enter">
        <table className="dlg-table chart-grid"><thead><tr><th />{d.series.map((s, c) => <th key={c}><input aria-label={`Series ${c + 1} name`} value={s.name} onChange={e => setCell(-1, c, e.target.value)} /></th>)}</tr></thead>
          <tbody>{d.categories.map((cat, r) => <tr key={r}><th><input aria-label={`Category ${r + 1}`} value={cat} onChange={e => setCell(r, -1, e.target.value)} /></th>{d.series.map((s, c) => <td key={c}><input aria-label={`${s.name} ${cat}`} inputMode="decimal" value={String(s.values[r] ?? 0)} onChange={e => setCell(r, c, e.target.value)}
            onPaste={e => { const g = parseChartGrid(e.clipboardData.getData('text')); if (g && r === 0 && c === 0) { e.preventDefault(); setD({ ...d, ...g }) } }} /></td>)}</tr>)}</tbody></table>
        <div className="row gap">
          <button type="button" className="btn small-btn" onClick={() => setD({ ...d, categories: [...d.categories, `Category ${d.categories.length + 1}`], series: d.series.map(s => ({ ...s, values: [...s.values, 0] })) })}>+ Row</button>
          <button type="button" className="btn small-btn" disabled={d.categories.length <= 1} onClick={() => setD({ ...d, categories: d.categories.slice(0, -1), series: d.series.map(s => ({ ...s, values: s.values.slice(0, -1) })) })}>− Row</button>
          <button type="button" className="btn small-btn" disabled={d.series.length >= 6} onClick={() => setD({ ...d, series: [...d.series, { name: `Series ${d.series.length + 1}`, values: d.categories.map(() => 0) }] })}>+ Series</button>
          <button type="button" className="btn small-btn" disabled={d.series.length <= 1} onClick={() => setD({ ...d, series: d.series.slice(0, -1) })}>− Series</button>
        </div>
        <div className="muted small">Tip: paste a tab- or comma-separated block into the first value cell.</div>
      </div>
      <svg className="chart-mini" viewBox="0 0 200 130" aria-label="Chart preview">
        <text x="100" y="12" textAnchor="middle" fontSize="9">{d.title}</text>
        {d.chartType === 'pie' ? (() => { const vals = d.series[0]?.values ?? []; const tot = vals.reduce((a, b) => a + Math.max(0, b), 0) || 1; let a0 = -Math.PI / 2; return vals.map((v, i) => { const a1 = a0 + (Math.max(0, v) / tot) * Math.PI * 2; const p = `M100 72 L${100 + 48 * Math.cos(a0)} ${72 + 48 * Math.sin(a0)} A48 48 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${100 + 48 * Math.cos(a1)} ${72 + 48 * Math.sin(a1)}Z`; a0 = a1; return <path key={i} d={p} fill={colors[i % colors.length]} /> }) })()
          : d.chartType === 'line' || d.chartType === 'area' || d.chartType === 'scatter' ? d.series.map((s, si) => { const pts = s.values.map((v, i) => `${20 + i * (170 / Math.max(1, s.values.length - 1))},${120 - (v / max) * 95}`); return d.chartType === 'scatter' ? pts.map((p, i) => <circle key={`${si}-${i}`} cx={p.split(',')[0]} cy={p.split(',')[1]} r="2.5" fill={colors[si % colors.length]} />) : <polyline key={si} points={(d.chartType === 'area' ? ['20,120', ...pts, `${20 + 170},120`] : pts).join(' ')} fill={d.chartType === 'area' ? colors[si % colors.length] : 'none'} fillOpacity={0.35} stroke={colors[si % colors.length]} strokeWidth="1.5" /> })
            : d.categories.map((_, ci) => d.series.map((s, si) => { const gw = 170 / d.categories.length, bw = (gw - 6) / d.series.length; const v = (s.values[ci] ?? 0) / max * 95; return d.chartType === 'bar' ? <rect key={`${ci}-${si}`} x={20} y={22 + ci * (98 / d.categories.length) + si * (98 / d.categories.length / d.series.length)} width={(v / 95) * 170} height={98 / d.categories.length / d.series.length - 1} fill={colors[si % colors.length]} /> : <rect key={`${ci}-${si}`} x={20 + ci * gw + 3 + si * bw} y={120 - v} width={bw - 1} height={v} fill={colors[si % colors.length]} /> }))}
        <line x1="20" y1="120" x2="192" y2="120" stroke="#999" strokeWidth=".5" />
      </svg>
    </div>
  </Modal>
}

// ---------------------------------------------------------------------------
export function TablePropertiesDialog(): JSX.Element {
  const unit = useSettings.getState().unit
  const t = tableAt(); const cell = cellAt()
  const row = cell ? docState().doc.resolve(cell.pos).parent : null
  const [tab, setTab] = useState<'table' | 'row' | 'column' | 'cell'>('table')
  const [align, setAlign] = useState((t?.node.attrs.align as string) ?? 'left')
  const [indent, setIndent] = useState((t?.node.attrs.indent as number) ?? 0)
  const [width, setWidth] = useState<number | null>(t?.node.attrs.widthType === 'pt' ? (t?.node.attrs.width as number) : null)
  const [rowH, setRowH] = useState<number | null>((row?.attrs.height as number | null) ?? null)
  const [rule, setRule] = useState((row?.attrs.heightRule as string) ?? 'auto')
  const [cantSplit, setCantSplit] = useState(Boolean(row?.attrs.cantSplit))
  const [header, setHeader] = useState(Boolean(row?.attrs.header))
  const [colW, setColW] = useState<number | null>(cell?.node.attrs.colwidth ? pxToPt((cell.node.attrs.colwidth as number[])[0]) : null)
  const [vAlign, setVAlign] = useState((cell?.node.attrs.vAlign as string) ?? 'top')
  const [bg, setBg] = useState<string | null>((cell?.node.attrs.background as string | null) ?? null)
  const ok = () => {
    const cmds = [core.setTableAttrs({ align, indent, ...(width ? { width, widthType: 'pt' } : { width: null, widthType: 'auto' }) }),
      core.setRowAttrs({ height: rowH, heightRule: rowH ? (rule === 'auto' ? 'atLeast' : rule) : 'auto', cantSplit, header }),
      core.setCellAttrs({ vAlign, background: bg, ...(colW ? { colwidth: [Math.round(ptToPx(colW))] } : {}) })]
    cmds.forEach((c, i) => exec(c, i === cmds.length - 1))
    return true
  }
  return <Modal title="Table Properties" width={440} onOk={ok} okDisabled={!t}>
    <Tabs tabs={[['table', 'Table'], ['row', 'Row'], ['column', 'Column'], ['cell', 'Cell']]} value={tab} onChange={setTab} />
    {tab === 'table' && <>
      <Field label="Preferred width:" inline><LengthInput unit={unit} value={width} allowEmpty placeholder="Auto" min={36} max={1584} onChange={setWidth} /></Field>
      <fieldset className="box"><legend>Alignment</legend><div className="row gap">{['left', 'center', 'right'].map(a => <label key={a} className="check"><input type="radio" name="talign" checked={align === a} onChange={() => setAlign(a)} />{a}</label>)}</div>
        <Field label="Indent from left:" inline><LengthInput unit={unit} value={indent} min={-720} max={720} onChange={v => v !== null && setIndent(v)} /></Field></fieldset>
    </>}
    {tab === 'row' && <>
      <div className="row gap"><Field label="Specify height:" inline><LengthInput unit={unit} value={rowH} allowEmpty placeholder="Auto" min={0} max={1584} onChange={setRowH} /></Field>
        <Field label="Row height is:" inline><select value={rule} onChange={e => setRule(e.target.value)}><option value="auto">At least</option><option value="atLeast">At least</option><option value="exact">Exactly</option></select></Field></div>
      <label className="check block"><input type="checkbox" checked={!cantSplit} onChange={e => setCantSplit(!e.target.checked)} />Allow row to break across pages</label>
      <label className="check block"><input type="checkbox" checked={header} onChange={e => setHeader(e.target.checked)} />Repeat as header row at the top of each page</label>
    </>}
    {tab === 'column' && <Field label="Preferred width:" inline><LengthInput unit={unit} value={colW} allowEmpty placeholder="Auto" min={10} max={1584} onChange={setColW} /></Field>}
    {tab === 'cell' && <>
      <fieldset className="box"><legend>Vertical alignment</legend><div className="row gap">{[['top', 'Top'], ['center', 'Center'], ['bottom', 'Bottom']].map(([a, l]) => <label key={a} className="check"><input type="radio" name="valign" checked={vAlign === a} onChange={() => setVAlign(a)} />{l}</label>)}</div></fieldset>
      <Field label="Shading:" inline><ColorInput value={bg} allowNone noneLabel="No Color" onChange={setBg} /></Field>
    </>}
  </Modal>
}
