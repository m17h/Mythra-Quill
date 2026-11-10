/** Home > Paragraph > Sort (A→Z): Word's Sort Text dialog for selected paragraphs or table rows. */
import { useMemo, useState, type JSX } from 'react'
import type { Node as PMNode } from 'prosemirror-model'
import type { EditorState } from 'prosemirror-state'
import * as core from '@core/commands'
import { docState, exec } from '@renderer/commands/focus'
import { Field, Modal } from './Modal'

export type SortKind = 'text' | 'number' | 'date'
export interface SortKey { column: number; type: SortKind; order: 'asc' | 'desc' }

/** What the Sort dialog acts on: the table around the cursor, else the selected paragraphs. */
export function sortTarget(state: EditorState): { kind: 'table'; columns: string[]; headerColumns: string[]; rows: number } | { kind: 'paragraphs'; count: number } {
  const table = core.ancestorOfType(state, 'table')
  if (table) {
    const first = table.node.firstChild as PMNode | null
    const n = first?.childCount ?? 0
    const headerColumns = Array.from({ length: n }, (_, i) => (first?.child(i).textContent.trim() || `Column ${i + 1}`).slice(0, 40))
    return { kind: 'table', columns: Array.from({ length: n }, (_, i) => `Column ${i + 1}`), headerColumns, rows: table.node.childCount }
  }
  return { kind: 'paragraphs', count: core.selectedParagraphs(state).length }
}

/** Guess Text / Number / Date for a column (or the paragraphs) the way Word pre-selects the Type. */
export function guessType(values: string[]): SortKind {
  const v = values.map(s => s.trim()).filter(Boolean)
  if (!v.length) return 'text'
  if (v.every(s => /^[-+]?[$€£]?\s?[\d,]*\.?\d+%?$/.test(s))) return 'number'
  if (v.every(s => /\d/.test(s) && !Number.isNaN(Date.parse(s)))) return 'date'
  return 'text'
}

function columnValues(state: EditorState, col: number, skipHeader: boolean): string[] {
  const table = core.ancestorOfType(state, 'table')
  if (!table) return core.selectedParagraphs(state).map(p => p.node.textContent)
  const out: string[] = []
  table.node.forEach((row, _o, i) => { if (!(skipHeader && i === 0) && col < row.childCount) out.push(row.child(col).textContent) })
  return out
}

export function SortDialog(): JSX.Element {
  const state = docState()
  const target = useMemo(() => sortTarget(state), [])
  const isTable = target.kind === 'table'
  const initialHeader = isTable && Boolean(core.ancestorOfType(state, 'table')?.node.firstChild?.attrs.header)
  const [header, setHeader] = useState(initialHeader)
  const [caseSensitive, setCaseSensitive] = useState(false)
  const [keys, setKeys] = useState<(SortKey | null)[]>(() => [{ column: 0, type: guessType(columnValues(state, 0, initialHeader)), order: 'asc' }, null, null])
  const [error, setError] = useState<string | null>(null)
  const names = isTable ? (header ? target.headerColumns : target.columns) : ['Paragraphs']
  const setKey = (i: number, patch: Partial<SortKey> | null) => setKeys(ks => ks.map((k, j) => j !== i ? k : patch === null ? null : { ...(k ?? { column: 0, type: 'text', order: 'asc' }), ...patch }))
  const tooFew = isTable ? target.rows - (header ? 1 : 0) < 2 : target.count < 2
  const ok = () => {
    setError(null)
    try {
      if (isTable) {
        const used = keys.filter((k): k is SortKey => k !== null)
        return exec(core.sortTable({ keys: used.map(k => ({ column: k.column, type: k.type, order: k.order })), hasHeader: header, caseSensitive }))
      }
      const k = keys[0]!
      const ok = exec(core.sortParagraphs({ by: k.type, order: k.order, caseSensitive, ignoreHeaderRow: header }))
      if (!ok) { setError('Select two or more adjacent paragraphs to sort.'); return false }
      return true
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); return false }
  }
  const keyRow = (i: number, label: string) => {
    const k = keys[i]
    const optional = i > 0
    const disabled = optional && (!isTable || keys[i - 1] === null)
    return <fieldset className="box sort-key" key={i} disabled={disabled}><legend>{label}</legend>
      <div className="sort-row">
        <select aria-label={`${label} column`} value={k ? String(k.column) : ''} onChange={e => {
          if (e.target.value === '') { setKeys(ks => ks.map((x, j) => (j >= i ? null : x))); return }
          const c = Number(e.target.value); setKey(i, { column: c, type: guessType(columnValues(state, c, header)) })
        }}>
          {optional && <option value="">(none)</option>}
          {names.map((n, c) => <option key={c} value={c}>{n}</option>)}
        </select>
        <Field label="Type:" inline><select aria-label={`${label} type`} value={k?.type ?? 'text'} disabled={!k} onChange={e => setKey(i, { type: e.target.value as SortKind })}><option value="text">Text</option><option value="number">Number</option><option value="date">Date</option></select></Field>
        <div className="sort-order" role="radiogroup" aria-label={`${label} order`}>
          <label className="check block"><input type="radio" name={`order-${i}`} disabled={!k} checked={(k?.order ?? 'asc') === 'asc'} onChange={() => setKey(i, { order: 'asc' })} />Ascending</label>
          <label className="check block"><input type="radio" name={`order-${i}`} disabled={!k} checked={k?.order === 'desc'} onChange={() => setKey(i, { order: 'desc' })} />Descending</label>
        </div>
      </div>
      <div className="muted small">Using: {isTable ? 'Paragraphs in the column' : 'Paragraphs'}</div>
    </fieldset>
  }
  return <Modal title="Sort Text" width={460} onOk={ok} okDisabled={tooFew}>
    {tooFew && <div className="muted small" role="status">{isTable ? 'The table needs at least two rows to sort (not counting the header row).' : 'Select the paragraphs (or a list) to sort — at least two.'}</div>}
    {keyRow(0, 'Sort by')}
    {keyRow(1, 'Then by')}
    {keyRow(2, 'Then by')}
    <div className="row gap wrap">
      <span className="field-label">My list has:</span>
      <label className="check"><input type="radio" name="sort-header" checked={header} onChange={() => setHeader(true)} />Header row</label>
      <label className="check"><input type="radio" name="sort-header" checked={!header} onChange={() => setHeader(false)} />No header row</label>
      <span className="flex" />
      <label className="check"><input type="checkbox" checked={caseSensitive} onChange={e => setCaseSensitive(e.target.checked)} />Case sensitive</label>
    </div>
    {error && <div className="error-text small" role="alert">{error}</div>}
  </Modal>
}
