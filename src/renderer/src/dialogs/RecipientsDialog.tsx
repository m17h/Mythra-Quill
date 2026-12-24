/** Mailings > Select Recipients > Type a New List, and Edit Recipient List: a grid that stays quick with many thousands of rows. */
import { useEffect, useMemo, useRef, useState, type CSSProperties, type JSX, type KeyboardEvent } from 'react'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { columnOf, FILTER_OPS, findDuplicates, MAX_FIELDS, NEW_LIST_FIELDS, newRecipientList, passesFilter, visibleRows, type FilterRule, type RecipientList, type SortRule } from '@core/mailmerge'
import { useMailings, type ListSource } from '@renderer/mailings/store'
import { readSheet, saveList, setList } from '@renderer/mailings/actions'
import { toast } from '@renderer/state/ui'
import { Field, Modal } from './Modal'

const ROW = 26, OVERSCAN = 6
const emptyRow = (l: Pick<RecipientList, 'fields'>): string[] => l.fields.map(() => '')
const freshList = (): RecipientList => { const fields = NEW_LIST_FIELDS; return newRecipientList({ fields, rows: [fields.map(() => '')] }) }

export function RecipientsDialog({ mode }: { mode: 'new' | 'edit' }): JSX.Element {
  const current = useMailings.getState()
  const editing = mode === 'edit' && current.list !== null
  const [list, setDraft] = useState<RecipientList>(() => editing ? current.list! : freshList())
  const [source, setSource] = useState<ListSource>(() => editing ? current.source! : { name: 'New List', kind: 'typed', sheet: null, sheets: [] })
  // The order on screen follows the filter and sort, but typing in a cell must not move its row away.
  const [order, setOrder] = useState<number[]>(() => visibleRows(list))
  const [active, setActive] = useState<number | null>(null)
  const [panel, setPanel] = useState<'filter' | 'duplicates' | 'columns' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const typed = source.kind === 'typed'
  const update = (next: RecipientList, reorder = true) => { setDraft(next); if (reorder) setOrder(visibleRows(next)) }
  const included = useMemo(() => order.reduce((n, r) => n + (list.excluded.has(r) ? 0 : 1), 0), [order, list.excluded])
  const toggle = (row: number) => { const excluded = new Set(list.excluded); if (!excluded.delete(row)) excluded.add(row); update({ ...list, excluded }, false) }
  const toggleAll = () => { const excluded = new Set(list.excluded), off = included === order.length; for (const r of order) if (off) excluded.add(r); else excluded.delete(r); update({ ...list, excluded }, false) }
  const sortBy = (field: string) => { const was = list.sort[0]; update({ ...list, sort: was?.field !== field ? [{ field, descending: false }] : was.descending ? [] : [{ field, descending: true }] }) }
  const setCell = (row: number, col: number, value: string) => { const rows = list.rows.slice(); rows[row] = rows[row].map((v, i) => i === col ? value : v); setDraft({ ...list, rows }) }
  const addRow = () => { const rows = [...list.rows, emptyRow(list)]; setDraft({ ...list, rows }); setOrder([...order, rows.length - 1]); setActive(rows.length - 1); return order.length }
  const deleteRow = () => {
    if (active === null) return
    const shift = (r: number) => r > active ? r - 1 : r, at = order.indexOf(active)
    const next = order.filter(r => r !== active).map(shift)
    setDraft({ ...list, rows: list.rows.filter((_, i) => i !== active), excluded: new Set([...list.excluded].filter(r => r !== active).map(shift)) })
    setOrder(next); setActive(next[Math.min(at, next.length - 1)] ?? null)
  }
  const chooseSheet = (sheet: string) => { void readSheet(sheet).then(r => { if (r) { setSource(r.source); update(r.list); setActive(null); setError(null) } }, e => setError(e instanceof Error ? e.message : String(e))) }
  /** Empty rows of a typed list are not recipients. */
  const finished = (): RecipientList | null => {
    const keep = list.rows.map((r, i) => r.some(c => c.trim()) ? i : -1).filter(i => i >= 0)
    if (!keep.length) { setError('Type at least one recipient.'); return null }
    if (keep.length === list.rows.length) return list
    const to = new Map(keep.map((r, i) => [r, i]))
    return { ...list, rows: keep.map(i => list.rows[i]), excluded: new Set([...list.excluded].flatMap(r => to.get(r) ?? [])) }
  }
  const save = () => { const l = finished(); if (l) void saveList(l, source.name === 'New List' ? 'Recipients' : source.name).then(name => { if (name) { setSource({ name, kind: 'file', sheet: null, sheets: [] }); update(l); toast(`List saved as ${name}.`) } }, e => setError(e instanceof Error ? e.message : String(e))) }
  return <Modal title={editing ? 'Mail Merge Recipients' : 'New Address List'} width={Math.min(920, window.innerWidth - 40)} className="recipients" onOk={() => { const l = finished(); if (!l) return false; setList(l, source); return true }}
    footer={<><button type="button" className="btn" onClick={save}>Save as CSV…</button><span className="flex" /></>}>
    <div className="row gap wrap">
      <strong>{source.name}</strong>
      {source.sheets.length > 1 && <Field label="Sheet" inline><select value={source.sheet ?? ''} onChange={e => chooseSheet(e.target.value)}>{source.sheets.map(s => <option key={s}>{s}</option>)}</select></Field>}
      <span className="muted small" role="status">{included.toLocaleString()} of {list.rows.length.toLocaleString()} included{list.filter.length ? ` · ${(list.rows.length - order.length).toLocaleString()} hidden by the filter` : ''}</span>
      <span className="flex" />
      <button type="button" className="btn small-btn" onClick={() => setPanel('filter')}>Sort and Filter…</button>
      <button type="button" className="btn small-btn" onClick={() => setPanel('duplicates')}>Find Duplicates…</button>
      <button type="button" className="btn small-btn" onClick={() => setPanel('columns')}>Columns…</button>
      <button type="button" className="btn small-btn" onClick={() => { const at = addRow(); requestAnimationFrame(() => focusCell(at, 0)) }}>New Entry</button>
      <button type="button" className="btn small-btn" disabled={active === null} onClick={deleteRow}>Delete Entry</button>
    </div>
    <Grid list={list} order={order} active={active} onActive={setActive} onCell={setCell} onToggle={toggle} onToggleAll={toggleAll} onSort={sortBy} allOn={included === order.length && order.length > 0} someOn={included > 0} onEnd={typed ? addRow : undefined} />
    {error && <p className="error" role="alert">{error}</p>}
    <p className="muted small">{typed ? 'The list is not stored in the document. Save it as a CSV file to use it again later.' : `Changes here are used for this merge. ${source.name} itself is not changed, and the list is not stored in the document.`}</p>
    {panel === 'filter' && <SortFilter list={list} onDone={(filter, sort) => update({ ...list, filter, sort })} onClose={() => setPanel(null)} />}
    {panel === 'duplicates' && <Duplicates list={list} onDone={excluded => update({ ...list, excluded }, false)} onClose={() => setPanel(null)} />}
    {panel === 'columns' && <Columns list={list} onDone={next => update(next)} onClose={() => setPanel(null)} />}
  </Modal>
}

const focusCell = (line: number, col: number): void => { document.querySelector<HTMLInputElement>(`.rc-grid input[data-line="${line}"][data-col="${col}"]`)?.focus() }

function Grid(p: { list: RecipientList; order: number[]; active: number | null; allOn: boolean; someOn: boolean; onActive: (row: number) => void; onCell: (row: number, col: number, v: string) => void; onToggle: (row: number) => void; onToggleAll: () => void; onSort: (field: string) => void; onEnd?: () => number }): JSX.Element {
  const box = useRef<HTMLDivElement>(null)
  const [top, setTop] = useState(0)
  const height = 340, first = Math.max(0, Math.floor(top / ROW) - OVERSCAN), last = Math.min(p.order.length, Math.ceil((top + height) / ROW) + OVERSCAN)
  // Rows leave the page as they scroll away; the keyboard must stay in the dialog.
  useEffect(() => { if (document.activeElement === document.body) box.current?.focus({ preventScroll: true }) }, [first, p.order])
  const template = `34px repeat(${p.list.fields.length}, minmax(130px, 1fr))`
  const onKey = (e: KeyboardEvent<HTMLInputElement>, line: number, col: number) => {
    const to = e.key === 'Enter' || e.key === 'ArrowDown' ? line + 1 : e.key === 'ArrowUp' ? line - 1 : null
    if (to === null || to < 0) return
    e.preventDefault()
    if (to >= p.order.length) { if (e.key !== 'Enter' || !p.onEnd) return; const at = p.onEnd(); requestAnimationFrame(() => { if (box.current) box.current.scrollTop = box.current.scrollHeight; requestAnimationFrame(() => focusCell(at, 0)) }); return }
    focusCell(to, col)
  }
  return <div ref={box} tabIndex={-1} className="rc-grid no-enter" role="grid" aria-label="Recipients" aria-rowcount={p.order.length + 1} aria-colcount={p.list.fields.length + 1} style={{ height, '--rc-width': `${34 + 130 * p.list.fields.length}px` } as CSSProperties} onScroll={e => setTop(e.currentTarget.scrollTop)}>
    <div className="rc-row rc-head" role="row" aria-rowindex={1} style={{ gridTemplateColumns: template }}>
      <span role="columnheader"><input type="checkbox" aria-label="Include all shown recipients" checked={p.allOn} ref={el => { if (el) el.indeterminate = !p.allOn && p.someOn }} onChange={p.onToggleAll} /></span>
      {p.list.fields.map(f => { const s = p.list.sort.find(x => x.field === f); return <span key={f} role="columnheader" aria-sort={s ? s.descending ? 'descending' : 'ascending' : 'none'}><button type="button" title={`Sort by ${f}`} onClick={() => p.onSort(f)}>{f}{s && (s.descending ? <ArrowDown size={12} /> : <ArrowUp size={12} />)}</button></span> })}
    </div>
    <div style={{ height: first * ROW }} />
    {p.order.slice(first, last).map((row, i) => { const line = first + i, off = p.list.excluded.has(row); return <div key={row} className={`rc-row ${off ? 'off' : ''} ${p.active === row ? 'active' : ''}`} role="row" aria-rowindex={line + 2} style={{ gridTemplateColumns: template }}>
      <span role="gridcell"><input type="checkbox" aria-label={`Include record ${line + 1}`} checked={!off} onFocus={() => p.onActive(row)} onChange={() => p.onToggle(row)} /></span>
      {p.list.rows[row]?.map((v, col) => <span key={col} role="gridcell"><input data-line={line} data-col={col} aria-label={`${p.list.fields[col]}, record ${line + 1}`} value={v} spellCheck={false} onFocus={() => p.onActive(row)} onChange={e => p.onCell(row, col, e.target.value)} onKeyDown={e => onKey(e, line, col)} /></span>)}
    </div> })}
    <div style={{ height: Math.max(0, p.order.length - last) * ROW }} />
    {!p.order.length && <p className="muted rc-empty">{p.list.rows.length ? 'No recipient matches the filter.' : 'The list is empty.'}</p>}
  </div>
}

function SortFilter({ list, onDone, onClose }: { list: RecipientList; onDone: (filter: FilterRule[], sort: SortRule[]) => void; onClose: () => void }): JSX.Element {
  const [filter, setFilter] = useState<FilterRule[]>(() => list.filter.length ? list.filter : [{ join: 'and', field: '', op: 'equals', value: '' }])
  const [sort, setSort] = useState<SortRule[]>(() => [0, 1, 2].map(i => list.sort[i] ?? { field: '', descending: false }))
  const rules = filter.filter(r => r.field)
  const matching = useMemo(() => rules.length ? list.rows.filter(r => passesFilter(list, r, rules)).length : list.rows.length, [filter])
  const patch = (i: number, p: Partial<FilterRule>) => setFilter(f => f.map((r, j) => j === i ? { ...r, ...p } : r))
  const fields = <><option value="">(none)</option>{list.fields.map(f => <option key={f}>{f}</option>)}</>
  return <Modal title="Sort and Filter" width={620} onClose={onClose} onOk={() => onDone(rules, sort.filter(s => s.field))}>
    <fieldset className="box"><legend>Filter</legend>
      {filter.map((r, i) => <div className="row gap" key={i}>
        {i ? <select aria-label="And or Or" value={r.join} onChange={e => patch(i, { join: e.target.value as 'and' | 'or' })}><option value="and">And</option><option value="or">Or</option></select> : <span className="rc-join muted">Where</span>}
        <select className="flex" aria-label={`Filter field ${i + 1}`} value={r.field} onChange={e => patch(i, { field: e.target.value })}>{fields}</select>
        <select aria-label={`Comparison ${i + 1}`} value={r.op} onChange={e => patch(i, { op: e.target.value as FilterRule['op'] })}>{FILTER_OPS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
        <input className="flex" aria-label={`Compare to ${i + 1}`} disabled={r.op === 'blank' || r.op === 'notBlank'} value={r.value} onChange={e => patch(i, { value: e.target.value })} />
        <button type="button" className="btn small-btn" aria-label={`Remove rule ${i + 1}`} onClick={() => setFilter(f => f.length > 1 ? f.filter((_, j) => j !== i) : [{ join: 'and', field: '', op: 'equals', value: '' }])}>Remove</button>
      </div>)}
      <div className="row gap"><button type="button" className="btn small-btn" disabled={filter.length >= 6} onClick={() => setFilter(f => [...f, { join: 'and', field: f.at(-1)!.field, op: 'equals', value: '' }])}>Add Rule</button><span className="muted small" role="status">{matching.toLocaleString()} of {list.rows.length.toLocaleString()} recipients match</span></div>
    </fieldset>
    <fieldset className="box"><legend>Sort</legend>
      {sort.map((s, i) => <div className="row gap" key={i}><span className="rc-join muted">{i ? 'Then by' : 'Sort by'}</span>
        <select className="flex" aria-label={i ? `Then by ${i}` : 'Sort by'} value={s.field} onChange={e => setSort(k => k.map((x, j) => j === i ? { ...x, field: e.target.value } : x))}>{fields}</select>
        <select aria-label={`Order ${i + 1}`} value={s.descending ? 'd' : 'a'} onChange={e => setSort(k => k.map((x, j) => j === i ? { ...x, descending: e.target.value === 'd' } : x))}><option value="a">Ascending</option><option value="d">Descending</option></select></div>)}
    </fieldset>
  </Modal>
}

function Duplicates({ list, onDone, onClose }: { list: RecipientList; onDone: (excluded: Set<number>) => void; onClose: () => void }): JSX.Element {
  const groups = useMemo(() => findDuplicates(list), [])
  const [excluded, setExcluded] = useState(() => new Set(list.excluded))
  const label = (row: number) => list.rows[row].filter(v => v.trim()).slice(0, 6).join(', ')
  if (!groups.length) return <Modal title="Find Duplicates" width={380} onClose={onClose}><p>No duplicates were found.</p></Modal>
  return <Modal title="Find Duplicates" width={560} onClose={onClose} onOk={() => onDone(excluded)} footer={<button type="button" className="btn" onClick={() => setExcluded(e => { const next = new Set(e); for (const g of groups) { next.delete(g[0]); for (const r of g.slice(1)) next.add(r) } return next })}>Keep Only the First of Each</button>}>
    <p>{groups.length.toLocaleString()} recipient{groups.length === 1 ? ' appears' : 's appear'} more than once. Clear the check box of each record you want to leave out.</p>
    <div className="list-box" style={{ maxHeight: 300 }}>{groups.slice(0, 300).map(g => <div key={g[0]} className="rc-group">{g.map(r => <label key={r} className="check block list-item"><input type="checkbox" checked={!excluded.has(r)} onChange={() => setExcluded(e => { const next = new Set(e); if (!next.delete(r)) next.add(r); return next })} />{label(r)}</label>)}</div>)}</div>
    {groups.length > 300 && <p className="muted small">The first 300 are shown. Keep Only the First of Each works on all of them.</p>}
  </Modal>
}

function Columns({ list, onDone, onClose }: { list: RecipientList; onDone: (next: RecipientList) => void; onClose: () => void }): JSX.Element {
  const [cols, setCols] = useState(() => list.fields.map((name, from) => ({ name, from: from as number | null })))
  const names = cols.map(c => c.name.trim()), bad = names.some(n => !n) ? 'Every column needs a name.' : new Set(names.map(n => n.toLowerCase())).size < names.length ? 'Two columns have the same name.' : !cols.length ? 'The list needs at least one column.' : null
  const apply = () => {
    const renamed = new Map(cols.flatMap(c => c.from === null ? [] : [[list.fields[c.from], c.name.trim()] as const]))
    const fresh = newRecipientList({ fields: names, rows: list.rows.map(r => cols.map(c => c.from === null ? '' : r[c.from])) })
    const kept = Object.fromEntries(Object.entries(list.mapping).flatMap(([k, f]) => renamed.has(f) ? [[k, renamed.get(f)!]] : []))
    onDone({ ...fresh, excluded: list.excluded, mapping: { ...fresh.mapping, ...kept }, sort: list.sort.flatMap(s => renamed.has(s.field) ? [{ ...s, field: renamed.get(s.field)! }] : []), filter: list.filter.flatMap(f => renamed.has(f.field) && columnOf(list, f.field) >= 0 ? [{ ...f, field: renamed.get(f.field)! }] : []) })
  }
  const move = (i: number, by: number) => setCols(c => { const n = c.slice(), [x] = n.splice(i, 1); n.splice(i + by, 0, x); return n })
  return <Modal title="Columns" width={420} onClose={onClose} onOk={apply} okDisabled={bad !== null}>
    <div className="list-box rc-columns">{cols.map((c, i) => <div className="row gap" key={c.from ?? `new${i}`}>
      <input className="flex" aria-label={`Column ${i + 1}`} value={c.name} onChange={e => setCols(x => x.map((y, j) => j === i ? { ...y, name: e.target.value } : y))} />
      <button type="button" className="icon-btn" aria-label={`Move ${c.name} up`} disabled={!i} onClick={() => move(i, -1)}><ArrowUp size={14} /></button>
      <button type="button" className="icon-btn" aria-label={`Move ${c.name} down`} disabled={i === cols.length - 1} onClick={() => move(i, 1)}><ArrowDown size={14} /></button>
      <button type="button" className="btn small-btn" onClick={() => setCols(x => x.filter((_, j) => j !== i))}>Delete</button>
    </div>)}</div>
    <div className="row gap"><button type="button" className="btn small-btn" disabled={cols.length >= MAX_FIELDS} onClick={() => setCols(c => [...c, { name: `Column ${c.length + 1}`, from: null }])}>Add Column</button>{bad && <span className="error" role="alert">{bad}</span>}</div>
  </Modal>
}
