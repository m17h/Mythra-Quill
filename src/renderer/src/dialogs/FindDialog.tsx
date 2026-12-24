/** Find and Replace (modeless) with Find / Replace / Go To tabs. */
import { useEffect, useRef, useState, type JSX } from 'react'
import { documentOutline } from '@core/model/document'
import { useDoc } from '@renderer/state/doc'
import { acquireFind, findNext, hasSearch, refreshFind, replaceAllMatches, replaceCurrent, setFindScope, useFind } from '@renderer/state/find'
import { listComments, listNotes, type FindFormat } from '@core/commands'
import { FindOptions, formatText } from './FindOptions'
import { docState } from '@renderer/commands/focus'
import { selectRange, selectNodeAt } from '@renderer/commands/actions/common'
import { goToBookmark } from '@renderer/commands/actions/inserting'
import { bookmarks } from './InsertDialogs'
import { toast } from '@renderer/state/ui'
import { Field, Modal, Tabs } from './Modal'
import './find.css'

type GoTarget = 'page' | 'section' | 'line' | 'bookmark' | 'comment' | 'footnote' | 'table' | 'heading'

/** Position of the first top-level block on 1-based page `n` (uses the paginator's pageOfPos). */
export function posOfPage(n: number): number | null {
  const layout = useDoc.getState().layout
  if (!layout) return n === 1 ? 1 : null
  let found: number | null = null
  docState().doc.descendants((node, pos) => {
    if (found !== null) return false
    if (node.type.name === 'section') return true
    const p = layout.pageOfPos(pos + 1)
    if (p !== null && p >= n) found = pos + 1
    return false
  })
  return found
}

export function goTo(target: GoTarget, value: string): boolean {
  const state = docState()
  const raw = value.trim()
  const rel = /^[+-]/.test(raw)
  const n = Number(raw)
  const pick = <T,>(list: T[], current: (t: T) => boolean): T | undefined => {
    if (!list.length) return undefined
    if (!raw) return list.find(x => !current(x)) ?? list[0]
    if (rel) { const cur = Math.max(0, list.findIndex(current)); return list[Math.max(0, Math.min(list.length - 1, cur + n))] }
    return list[Math.max(0, Math.min(list.length - 1, n - 1))]
  }
  const pos = state.selection.from
  switch (target) {
    case 'page': {
      const layout = useDoc.getState().layout
      const cur = layout?.currentPage ?? 1
      const page = raw ? (rel ? cur + n : n) : cur + 1
      if (!Number.isFinite(page) || page < 1) return false
      const p = posOfPage(Math.min(page, layout?.pageCount ?? 1))
      if (p === null) return false
      selectRange(p); return true
    }
    case 'section': {
      const secs: number[] = []; state.doc.forEach((_, off) => secs.push(off + 2))
      const t = pick(secs, s => s <= pos); if (t === undefined) return false; selectRange(t); return true
    }
    case 'line': case 'heading': {
      const items = target === 'heading' ? documentOutline(state.doc).map(h => h.pos + 1) : (() => { const o: number[] = []; state.doc.descendants((nd, p) => { if (nd.type.name === 'paragraph') { o.push(p + 1); return false } return true }); return o })()
      const t = pick(items, x => x === pos); if (t === undefined) return false; selectRange(t); return true
    }
    case 'bookmark': return raw ? goToBookmark(raw) : false
    case 'comment': { const t = pick(listComments(state.doc).sort((a, b) => a.from - b.from), c => c.from <= pos && c.to >= pos); if (!t) return false; selectRange(t.from, t.to); return true }
    case 'footnote': { const t = pick(listNotes(state.doc), x => x.pos === pos); if (!t) return false; selectRange(t.pos + 1); return true }
    case 'table': {
      const tables: number[] = []; state.doc.descendants((nd, p) => { if (nd.type.name === 'table') { tables.push(p); return false } return true })
      const t = pick(tables, x => x <= pos && pos <= x + (state.doc.nodeAt(x)?.nodeSize ?? 0)); if (t === undefined) return false; selectNodeAt(t); selectRange(t + 3); return true
    }
  }
}

export function FindDialog({ tab: initialTab }: { tab: 'find' | 'replace' | 'goTo' }): JSX.Element {
  const [tab, setTab] = useState(initialTab)
  const { query, opts, format, scope, matches, index, error } = useFind()
  const [replacement, setReplacement] = useState('')
  const [replaceFormat, setReplaceFormat] = useState<FindFormat | null>(null)
  const [more, setMore] = useState(Object.values(opts).some(Boolean))
  // Format and Special act on the box used last.
  const [field, setField] = useState<'find' | 'replace'>('find')
  const findBox = useRef<HTMLInputElement>(null), replaceBox = useRef<HTMLInputElement>(null)
  const active = tab === 'find' ? 'find' : field
  const [target, setTarget] = useState<GoTarget>('page')
  const [goValue, setGoValue] = useState('')
  const version = useDoc(s => s.version)
  useEffect(() => { if (tab !== 'goTo') refreshFind() }, [query, opts, format, scope, version, tab])
  useEffect(() => { const release = acquireFind(); return () => { useFind.getState().set({ format: null }); setFindScope('main'); release() } }, [])
  useEffect(() => { if (!query) { const t = docState(); const sel = t.doc.textBetween(t.selection.from, t.selection.to, ' '); if (sel && sel.length < 200 && !sel.includes('\n')) useFind.getState().set({ query: sel }) } }, [])
  const ready = hasSearch() && !error
  const insertCode = (code: string) => {
    const box = active === 'find' ? findBox.current : replaceBox.current
    if (!box) return
    const a = box.selectionStart ?? box.value.length, b = box.selectionEnd ?? a, next = box.value.slice(0, a) + code + box.value.slice(b)
    if (active === 'find') useFind.getState().set({ query: next }); else setReplacement(next)
    setTimeout(() => { box.focus(); box.setSelectionRange(a + code.length, a + code.length) }, 0)
  }
  const goToRun = () => { if (!goTo(target, goValue)) toast('Nothing to go to.') }
  return <Modal title="Find and Replace" width={500} modeless className="find-dialog"
    footer={tab === 'goTo'
      ? <button type="button" className="btn primary" onClick={goToRun}>{goValue.trim() ? 'Go To' : 'Next'}</button>
      : <>
        {tab === 'replace' && <><button type="button" className="btn" disabled={!ready} onClick={() => replaceCurrent(replacement, replaceFormat)}>Replace</button><button type="button" className="btn" disabled={!ready} onClick={() => replaceAllMatches(replacement, replaceFormat)}>Replace All</button></>}
        <button type="button" className="btn" disabled={!ready} onClick={() => findNext(-1)}>Previous</button>
        <button type="button" className="btn primary" disabled={!ready} onClick={() => findNext(1)}>Find Next</button>
      </>}>
    <Tabs tabs={[['find', 'Find'], ['replace', 'Replace'], ['goTo', 'Go To']]} value={tab} onChange={setTab} />
    {tab !== 'goTo' ? <>
      <Field label="Find what:"><input ref={findBox} value={query} data-autofocus onFocus={() => setField('find')} aria-invalid={Boolean(error)} onChange={e => useFind.getState().set({ query: e.target.value })} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); findNext(e.shiftKey ? -1 : 1) } }} /></Field>
      {format && <div className="small muted">Format: {formatText(format)}</div>}
      <div className="small muted" aria-live="polite">{error ? <span className="error-text">{error}</span> : hasSearch() ? matches.length ? `Result ${index + 1} of ${matches.length}` : 'No results' : ' '}</div>
      {tab === 'replace' && <Field label="Replace with:"><input ref={replaceBox} value={replacement} onFocus={() => setField('replace')} onChange={e => setReplacement(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); replaceCurrent(replacement, replaceFormat) } }} /></Field>}
      {tab === 'replace' && replaceFormat && <div className="small muted">Format: {formatText(replaceFormat)}</div>}
      <button type="button" className="btn link-btn" onClick={() => setMore(!more)}>{more ? '<< Less' : 'More >>'}</button>
      {more && <FindOptions field={active} replaceFormat={replaceFormat} setReplaceFormat={setReplaceFormat} insert={insertCode} />}
      {more && tab === 'replace' && (opts.wildcards || opts.regex) && <div className="muted small">Use {opts.wildcards ? '\\1, \\2' : '$1, $2'}… in “Replace with” for what each ( ) group found.</div>}
    </> : <div className="row gap" style={{ alignItems: 'flex-start' }}>
      <Field label="Go to what:"><div className="list-box" style={{ height: 160, width: 150 }} role="listbox">{([['page', 'Page'], ['section', 'Section'], ['line', 'Paragraph'], ['bookmark', 'Bookmark'], ['comment', 'Comment'], ['footnote', 'Footnote'], ['table', 'Table'], ['heading', 'Heading']] as [GoTarget, string][]).map(([k, l]) =>
        <div key={k} role="option" aria-selected={target === k} className={`list-item ${target === k ? 'active' : ''}`} onClick={() => setTarget(k)}>{l}</div>)}</div></Field>
      <div className="flex">
        {target === 'bookmark'
          ? <Field label="Enter bookmark name:"><select value={goValue} onChange={e => setGoValue(e.target.value)}><option value="" />{bookmarks().map(b => <option key={b}>{b}</option>)}</select></Field>
          : <Field label={`Enter ${target === 'line' ? 'paragraph' : target} number:`}><input value={goValue} data-autofocus onChange={e => setGoValue(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); goToRun() } }} /></Field>}
        <div className="muted small">Enter + and − to move relative to the current location. Example: +4 moves forward four items.</div>
      </div>
    </div>}
  </Modal>
}
