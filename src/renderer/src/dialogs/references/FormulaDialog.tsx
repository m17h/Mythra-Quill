/** Table Layout > Formula. */
import { useMemo, useRef, useState, type JSX } from 'react'
import * as core from '@core/commands'
import { editingState, exec } from '@renderer/commands/focus'
import { bookmarks } from '../InsertDialogs'
import { Field, Modal } from '../Modal'

const CONSTANTS = new Set(['TRUE', 'FALSE'])
export function FormulaDialog(): JSX.Element {
  const [state] = useState(editingState)
  const existing = useMemo(() => core.formulaAt(state), [state])
  const [text, setText] = useState(() => existing ? `=${existing.expression}` : core.suggestFormula(state))
  const [format, setFormat] = useState(existing?.format ?? '')
  const input = useRef<HTMLInputElement>(null)
  const cell = core.cellReference(state)
  const names = useMemo(bookmarks, [])
  const expression = text.trim().replace(/^=/, '').trim()
  const result = useMemo((): { value?: string; error?: string } => {
    if (!expression) return {}
    try { return { value: core.previewFormula(state, expression, format || null) } } catch (e) { return { error: e instanceof Error ? e.message.replace(/^!/, '') : String(e) } }
  }, [expression, format, state])
  const paste = (snippet: string, caret: number) => {
    const el = input.current, from = el?.selectionStart ?? text.length, to = el?.selectionEnd ?? from
    const base = text.startsWith('=') ? text : `=${text}`, shift = base.length - text.length
    const next = base.slice(0, from + shift) + snippet + base.slice(to + shift), at = from + shift + caret
    setText(next)
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(at, at) })
  }
  const [error, setError] = useState<string | null>(null)
  const ok = (): boolean => { try { return exec(core.insertFormula(expression, format || null), true, 'text') } catch (e) { setError(e instanceof Error ? e.message.replace(/^!/, '') : String(e)); return false } }
  return <Modal title="Formula" width={400} onOk={ok} okDisabled={!expression}>
    <Field label={`Formula${cell ? ` for cell ${cell}` : ''}:`}><input ref={input} className="mono" value={text} spellCheck={false} data-autofocus onChange={e => { setText(e.target.value); setError(null) }} /></Field>
    <Field label="Number format:"><input list="formula-formats" value={format} placeholder="(general)" onChange={e => setFormat(e.target.value)} /><datalist id="formula-formats">{core.NUMBER_FORMATS.map(f => <option key={f} value={f} />)}</datalist></Field>
    <div className="grid2">
      <Field label="Paste function:"><select value="" onChange={e => { const f = e.target.value; if (f) paste(CONSTANTS.has(f) ? f : `${f}()`, CONSTANTS.has(f) ? f.length : f.length + 1) }}><option value="" />{[...core.FORMULA_FUNCTIONS].sort().map(f => <option key={f}>{f}</option>)}</select></Field>
      <Field label="Paste bookmark:"><select value="" disabled={!names.length} onChange={e => { if (e.target.value) paste(e.target.value, e.target.value.length) }}><option value="" />{names.map(n => <option key={n}>{n}</option>)}</select></Field>
    </div>
    <div className="small" role="status">{error ?? result.error ? <span className="error-text">{error ?? result.error}</span> : <>Result: <b>{result.value ?? ''}</b></>}</div>
    <div className="small muted">Use ABOVE, BELOW, LEFT and RIGHT, or cells such as A1 and B2:B5. Press F9 after changing the numbers.</div>
  </Modal>
}
