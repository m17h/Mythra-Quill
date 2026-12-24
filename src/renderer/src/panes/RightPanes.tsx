/** Right task panes: Comments, Styles, Reviewing (tracked changes) and Spelling. */
import { useEffect, useMemo, useRef, useState, type JSX } from 'react'
import { Check, MessageSquarePlus, MoreHorizontal, Pencil, Reply, RotateCcw, Trash2, X } from 'lucide-react'
import type { Node as PMNode } from 'prosemirror-model'
import * as core from '@core/commands'
import { docAttrs } from '@core/model/document'
import type { CommentDef } from '@core/model/schema'
import type { StyleDef } from '@core/model/styles'
import { useDoc } from '@renderer/state/doc'
import { useUi, toast, shortcutLabel, type RightPane } from '@renderer/state/ui'
import { useSettings } from '@renderer/state/settings'
import { changeClass, describeChange, summarize } from './revisions'
import { useEditorView } from '@renderer/editor/viewState'
import { authorInitials, authorName } from '@renderer/state/settings'
import { can, docState, exec, focusEditor } from '@renderer/commands/focus'
import { isEnabled, run } from '@renderer/commands/registry'
import { readOnly, selectRange, wordRangeAt } from '@renderer/commands/actions/common'
import { stylePreviewCss } from '@renderer/toolbar/galleries'
import { Field } from '@renderer/dialogs/Modal'
import { commentThreads, threadAt } from './commentThreads'
import { AccessibilityPane } from '@renderer/accessibility/AccessibilityPane'
import { CompareSummary } from '@renderer/compare/CompareSummary'
import { AskClaudeButton, ClaudeThreadStatus, commentPosted } from '@renderer/claude/quick/comments'
import { stableDocAttrs, useCommandEnabled, useFormatting } from '@renderer/toolbar/commandState'
import { addToDictionary, ignoreAll, misspelled, startSpelling, suggestions as suggestFor, useSpelling } from '@renderer/spelling/client'

const TITLES: Record<Exclude<RightPane, null>, string> = { comments: 'Comments', styles: 'Styles', reviewing: 'Revisions', spelling: 'Editor — Spelling',
  accessibility: 'Accessibility' }

export function RightPaneHost(): JSX.Element | null {
  const pane = useUi(s => s.rightPane)
  const width = useUi(s => s.paneWidth)
  const drag = useRef<{ x: number; w: number } | null>(null)
  if (!pane) return null
  return <>
    <div className="pane-resizer" role="separator" aria-orientation="vertical" aria-label="Resize pane"
      onPointerDown={e => { drag.current = { x: e.clientX, w: width }; (e.target as HTMLElement).setPointerCapture(e.pointerId) }}
      onPointerMove={e => { const d = drag.current; if (d) useUi.getState().set({ paneWidth: Math.round(Math.max(220, Math.min(560, d.w + d.x - e.clientX))) }) }}
      onPointerUp={() => { drag.current = null }} />
    <aside className="pane right-pane" style={{ width }} aria-label={TITLES[pane]}>
      <header className="pane-header"><strong>{TITLES[pane]}</strong><button type="button" className="icon-btn" aria-label={`Close ${TITLES[pane]} pane`} onClick={() => { useUi.getState().set({ rightPane: null, composingComment: false }); focusEditor() }}><X size={14} /></button></header>
      {pane === 'comments' && <CommentsPane />}
      {pane === 'styles' && <StylesPane />}
      {pane === 'reviewing' && <ReviewingPane />}
      {pane === 'spelling' && <SpellingPane />}
      {pane === 'accessibility' && <AccessibilityPane />}
    </aside>
  </>
}

// ---------------------------------------------------------------------------
// Comments
// ---------------------------------------------------------------------------
export function relativeTime(iso: string, now = Date.now()): string {
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return ''
  const s = Math.round((now - t) / 1000)
  if (s < 60) return 'Just now'
  if (s < 3600) return `${Math.floor(s / 60)} minute${s < 120 ? '' : 's'} ago`
  if (s < 86400) return `${Math.floor(s / 3600)} hour${s < 7200 ? '' : 's'} ago`
  return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: new Date(t).getFullYear() === new Date(now).getFullYear() ? undefined : 'numeric' })
}
export const avatarColor = (name: string): string => `hsl(${[...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7)} 45% 42%)`
export function Avatar({ c }: { c: CommentDef }): JSX.Element {
  const ini = c.initials || c.author.split(/\s+/).map(w => w[0] ?? '').join('').slice(0, 2).toUpperCase() || '?'
  return <span className="avatar" style={{ background: avatarColor(c.author) }} aria-hidden="true">{ini}</span>
}

export function Composer({ placeholder, initial = '', onPost, onCancel, autoFocus }: { placeholder: string; initial?: string; onPost: (text: string) => boolean | void; onCancel: () => void; autoFocus?: boolean }): JSX.Element {
  const [text, setText] = useState(initial)
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { if (autoFocus) ref.current?.focus() }, [])
  const post = () => { if (text.trim() && onPost(text.trim()) !== false) setText('') }
  return <div className="comment-composer">
    <textarea ref={ref} rows={2} value={text} placeholder={placeholder} aria-label={placeholder} onChange={e => setText(e.target.value)}
      onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); post() } else if (e.key === 'Escape') { e.preventDefault(); onCancel() } }} />
    <div className="row gap"><span className="flex muted small">Ctrl+Enter to post</span><button type="button" className="btn" onClick={onCancel}>Cancel</button><button type="button" className="btn primary" disabled={!text.trim()} onClick={post}>Post</button></div>
  </div>
}

export function CommentBody({ c, threadId }: { c: CommentDef; threadId: string }): JSX.Element {
  const [editing, setEditing] = useState(false)
  return <div className="comment-entry">
    <div className="comment-head"><Avatar c={c} /><div className="comment-meta"><strong>{c.author}</strong><small title={new Date(c.date).toLocaleString()}>{relativeTime(c.date)}</small></div>
      <button type="button" className="icon-btn" aria-label="Edit comment" title="Edit" onClick={e => { e.stopPropagation(); setEditing(true) }}><Pencil size={12} /></button>
      {c.id !== threadId && <button type="button" className="icon-btn" aria-label="Delete reply" title="Delete reply" onClick={e => { e.stopPropagation(); exec(core.deleteComment(c.id), false) }}><Trash2 size={12} /></button>}
    </div>
    {editing ? <Composer placeholder="Edit comment" initial={c.text} autoFocus onPost={t => { exec(core.editComment(c.id, t), false); setEditing(false) }} onCancel={() => setEditing(false)} /> : <p className="comment-text">{c.text}</p>}
  </div>
}

export function CommentsPane(): JSX.Element {
  const all = useDoc(s => commentThreads(s.state.doc))
  // First thread in document order (the list is sorted by position) under the cursor.
  const cursorThread = useDoc(s => threadAt([...commentThreads(s.state.doc)].sort((a, b) => a.from - b.from), s.state.selection.from))
  const canComment = useCommandEnabled('insert.comment')
  const composing = useUi(s => s.composingComment)
  const activeId = useUi(s => s.activeComment)
  const [replyTo, setReplyTo] = useState<string | null>(null)
  const [showResolved, setShowResolved] = useState(true)
  const threads = useMemo(() => [...all].sort((a, b) => a.from - b.from), [all])
  const active = activeId ?? cursorThread
  const post = (text: string) => {
    if (docState().selection.empty) { const w = wordRangeAt(); if (w) selectRange(w.from, w.to, false) }
    const ok = exec(core.addComment(text, authorName()), false)
    if (!ok) { toast('Select some text to comment on.'); return false }
    useUi.getState().set({ composingComment: false })
    commentPosted(null, text)
    return true
  }
  const select = (id: string, from: number, to: number) => { useUi.getState().set({ activeComment: id }); useEditorView.getState().set({ activeCommentId: id }); selectRange(from, to, false) }
  const visible = threads.filter(t => showResolved || !t.def.resolved)
  return <div className="pane-body comments-pane">
    <div className="row gap pane-toolbar">
      <button type="button" className="btn" disabled={!canComment} onClick={() => useUi.getState().set({ composingComment: true })}><MessageSquarePlus size={13} /> New</button>
      <span className="flex" />
      <label className="check small"><input type="checkbox" checked={showResolved} onChange={e => setShowResolved(e.target.checked)} />Show resolved</label>
    </div>
    {composing && <div className="comment-card active"><div className="comment-head"><span className="avatar" style={{ background: avatarColor(authorName()) }}>{authorInitials()}</span><div className="comment-meta"><strong>{authorName()}</strong></div></div>
      <Composer placeholder="Start a conversation, or mention @Claude" autoFocus onPost={post} onCancel={() => { useUi.getState().set({ composingComment: false }); focusEditor() }} /></div>}
    {!visible.length && !composing && <p className="pane-empty">There are no comments{threads.length ? ' to show' : ' in this document'}.<br /><br />Select text and choose New Comment (Ctrl+Alt+M) to start a conversation.</p>}
    {visible.map(t => <article key={t.def.id} className={`comment-card ${t.def.id === active ? 'active' : ''} ${t.def.resolved ? 'resolved' : ''}`} onClick={() => select(t.def.id, t.from, t.to)} aria-label={`Comment by ${t.def.author}`}>
      {t.quote && <blockquote className="comment-quote">{t.quote.length > 120 ? `${t.quote.slice(0, 120)}…` : t.quote}</blockquote>}
      <CommentBody c={t.def} threadId={t.def.id} />
      {t.replies.map(r => <div key={r.id} className="comment-reply"><CommentBody c={r} threadId={t.def.id} /></div>)}
      {t.def.resolved && <div className="small muted">Resolved</div>}
      <ClaudeThreadStatus id={t.def.id} />
      <div className="comment-actions" onClick={e => e.stopPropagation()}>
        {replyTo === t.def.id
          ? <Composer placeholder="Reply, or mention @Claude" autoFocus onPost={text => { exec(core.replyToComment(t.def.id, text, authorName()), false); commentPosted(t.def.id, text); setReplyTo(null) }} onCancel={() => setReplyTo(null)} />
          : <>
            <button type="button" className="btn small-btn" onClick={() => setReplyTo(t.def.id)}><Reply size={12} /> Reply</button>
            <button type="button" className="btn small-btn" onClick={() => exec(core.resolveComment(t.def.id, !t.def.resolved), false)}>{t.def.resolved ? <><RotateCcw size={12} /> Reopen</> : <><Check size={12} /> Resolve</>}</button>
            {!t.def.resolved && <AskClaudeButton id={t.def.id} />}
            <button type="button" className="btn small-btn" aria-label="Delete thread" onClick={() => { exec(core.deleteComment(t.def.id), false); if (activeId === t.def.id) useUi.getState().set({ activeComment: null }) }}><Trash2 size={12} /></button>
          </>}
      </div>
    </article>)}
  </div>
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------
export function StylesPane(): JSX.Element {
  const sheet = useDoc(s => stableDocAttrs(s.state.doc).styles)
  const styleId = useFormatting(f => f.styleId, 'document')
  const charStyleId = useFormatting(f => f.charStyleId, 'document')
  const f = { styleId, charStyleId }
  const [preview, setPreview] = useState(true)
  const [showAll, setShowAll] = useState(false)
  const list = sheet.styles.filter(s => s.type !== 'table' && (showAll || ((s.quick || s.id === f.styleId || s.id === f.charStyleId) && !s.hidden))).sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99) || a.name.localeCompare(b.name))
  const menu = (e: React.MouseEvent, s: StyleDef) => {
    e.preventDefault(); e.stopPropagation()
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    useUi.getState().set({ menu: { x: e.type === 'contextmenu' ? e.clientX : r.right - 160, y: e.type === 'contextmenu' ? e.clientY : r.bottom, items: [
      { label: `Update ${s.name} to Match Selection`, command: 'format.updateStyleFromSelection', arg: s.id },
      { label: 'Modify…', command: 'format.modifyStyle', arg: s.id },
      { separator: true },
      { label: `Select All ${countUses(docState().doc, s.id)} Instance(s)`, disabled: true },
      { label: s.builtin ? 'Built-in styles cannot be deleted' : `Delete ${s.name}…`, command: 'format.deleteStyle', arg: s.id, disabled: s.builtin }
    ] } })
  }
  return <div className="pane-body styles-pane">
    <button type="button" className="style-row" onClick={() => run('format.clear')}><span className="style-row-name">Clear All</span></button>
    <div role="listbox" aria-label="Styles">
      {list.map(s => <div key={s.id} role="option" aria-selected={s.id === f.styleId || s.id === f.charStyleId} tabIndex={0} className={`style-row ${s.id === f.styleId || s.id === f.charStyleId ? 'active' : ''}`}
        onClick={() => run('format.style', s.id)} onKeyDown={e => { if (e.key === 'Enter') run('format.style', s.id) }} onContextMenu={e => menu(e, s)} title={describeStyle(s)}>
        <span className="style-row-name" style={preview ? { ...stylePreviewCss(sheet, s), fontSize: Math.min(14, parseFloat(String(stylePreviewCss(sheet, s).fontSize))) + 'pt' } : undefined}>{s.name}</span>
        <span className="style-kind" aria-label={s.type}>{s.type === 'paragraph' ? '¶' : 'a'}</span>
        <button type="button" className="icon-btn style-more" aria-label={`${s.name} options`} onClick={e => menu(e, s)}><MoreHorizontal size={13} /></button>
      </div>)}
    </div>
    <div className="pane-footer">
      <label className="check small"><input type="checkbox" checked={preview} onChange={e => setPreview(e.target.checked)} />Show Preview</label>
      <label className="check small"><input type="checkbox" checked={showAll} onChange={e => setShowAll(e.target.checked)} />Show all styles</label>
      <div className="row gap"><button type="button" className="btn" onClick={() => run('format.newStyle')}>New Style…</button><button type="button" className="btn" onClick={() => run('format.modifyStyle', f.styleId)}>Modify…</button></div>
    </div>
  </div>
}
function countUses(doc: PMNode, id: string): number { let n = 0; doc.descendants(node => { if (node.type.name === 'paragraph') { if (node.attrs.styleId === id) n++; return false } return true }); return n }
export function describeStyle(s: StyleDef): string {
  const parts: string[] = [s.name, s.type === 'paragraph' ? 'Paragraph style' : 'Character style']
  if (s.run?.fontFamily) parts.push(`Font: ${s.run.fontFamily}`)
  if (s.run?.fontSize) parts.push(`${s.run.fontSize} pt`)
  if (s.run?.bold) parts.push('Bold')
  if (s.run?.italic) parts.push('Italic')
  if (s.basedOn) parts.push(`Based on: ${s.basedOn}`)
  return parts.join('\n')
}

// ---------------------------------------------------------------------------
// Reviewing (revisions)
// ---------------------------------------------------------------------------
export function ReviewingPane(): JSX.Element {
  const doc = useDoc(s => s.state.doc)
  const unit = useSettings(s => s.unit)
  const sel = useDoc(s => s.state.selection)
  const changes = useMemo(() => core.listChanges(doc), [doc])
  const threads = useMemo(() => core.listComments(doc), [doc])
  const sum = summarize(changes)
  const ro = readOnly()
  const current = changes.find(c => sel.from <= c.to && sel.to >= c.from)
  // A comparison of long documents can have thousands of changes.
  const [shown, setShown] = useState(300)
  return <div className="pane-body reviewing-pane">
    <CompareSummary left={changes.length} />
    <div className="review-summary">{changes.length + threads.length} revisions · {sum.insertions} insertions · {sum.deletions} deletions · {sum.formatting} formatting{sum.other ? ` · ${sum.other} paragraph/row` : ''} · {threads.length} comments</div>
    <div className="row gap pane-toolbar">
      <button type="button" className="btn" disabled={ro || !changes.length || !can(core.acceptAllChanges)} onClick={() => exec(core.acceptAllChanges)}>Accept All</button>
      <button type="button" className="btn" disabled={ro || !changes.length || !can(core.rejectAllChanges)} onClick={() => exec(core.rejectAllChanges)}>Reject All</button>
    </div>
    {!changes.length && !threads.length && <p className="pane-empty">No revisions. Turn on Track Changes ({shortcutLabel('Mod+Shift+E')}) to record edits.</p>}
    {changes.slice(0, shown).map(c => {
      const text = c.text.length > 160 ? `${c.text.slice(0, 160)}…` : c.text
      return <div key={`${c.id}-${c.kind}-${c.from}`} className={`review-item ${changeClass(c.kind)} ${current === c ? 'current' : ''}`} role="button" tabIndex={0} aria-label={`${describeChange(doc, c, unit)} by ${c.author || 'Unknown'}`}
        onClick={() => selectRange(c.from, c.to, false)} onKeyDown={e => { if (e.key === 'Enter') selectRange(c.from, c.to, false) }}>
        <div className="review-head"><strong>{c.author || 'Unknown'}</strong><span className="flex" /><small className="muted" title={c.date ? new Date(c.date).toLocaleString() : undefined}>{relativeTime(c.date)}</small></div>
        <div className="review-desc">{describeChange(doc, c, unit)}</div>
        {text && <div className="review-text">{text}</div>}
        <div className="row gap" onClick={e => e.stopPropagation()}>
          <button type="button" className="btn small-btn" disabled={ro} onClick={() => exec(core.acceptChange(c.id), false)}><Check size={12} /> Accept</button>
          <button type="button" className="btn small-btn" disabled={ro} onClick={() => exec(core.rejectChange(c.id), false)}><X size={12} /> Reject</button>
        </div>
      </div>
    })}
    {changes.length > shown && <button type="button" className="btn" onClick={() => setShown(n => n + 300)}>Show more ({(changes.length - shown).toLocaleString()} left)</button>}
    {threads.map(t => <div key={t.def.id} className="review-item comment" role="button" tabIndex={0} onClick={() => selectRange(t.from, t.to, false)}>
      <div className="review-head"><strong>{t.def.author}</strong> <span className="muted">Commented</span></div><div className="review-text">{t.def.text}</div>
    </div>)}
  </div>
}

// ---------------------------------------------------------------------------
// Spelling (F7) — bundled Hunspell engine (spelling/client.ts).
// ---------------------------------------------------------------------------
export interface WordHit { word: string; from: number; to: number }
/** Words in a document after `from` (letters with inner apostrophes/hyphens), in order. */
export function wordsFrom(doc: PMNode, from = 0, limit = 20000): WordHit[] {
  const out: WordHit[] = []
  const re = /\p{L}[\p{L}\p{M}'’]*/gu
  doc.descendants((node, pos) => {
    if (out.length >= limit) return false
    if (!node.isText) return true
    if (node.marks.some(m => m.type.name === 'deletion' || m.type.name === 'link')) return false
    if (pos + node.nodeSize <= from) return false
    for (const m of node.text!.matchAll(re)) {
      const start = pos + m.index!
      if (start < from) continue
      const w = m[0].replace(/['’]+$/, '')
      if (w.length > 1 && !/\d/.test(w)) out.push({ word: w, from: start, to: start + w.length })
    }
    return false
  })
  return out
}
/** Electron reports every word as correct when no dictionary is loaded; probe with nonsense. */
export function spellcheckerWorks(spell: { isMisspelled(word: string): boolean }): boolean {
  try { return spell.isMisspelled('qzxjvwq') || spell.isMisspelled('xqzvjwpk') } catch { return false }
}

/** First misspelled word at or after `from` (checked in batches through the Hunspell worker). */
export async function nextMisspelling(doc: PMNode, from: number, check: (words: string[]) => Promise<Set<string>>, skip: (w: WordHit) => boolean = () => false, batch = 1500): Promise<WordHit | null> {
  const words = wordsFrom(doc, from).filter(w => !skip(w))
  for (let k = 0; k < words.length; k += batch) {
    const chunk = words.slice(k, k + batch)
    const bad = await check(chunk.map(w => w.word))
    const hit = chunk.find(w => bad.has(w.word))
    if (hit) return hit
  }
  return null
}

/**
 * Editor pane, Spelling (F7). Uses the bundled Hunspell engine (spelling/) in a Web Worker — Electron's
 * native spellchecker is unreliable on Windows (it reported every word correct), but native underlines
 * and the right-click menu keep working alongside.
 */
export function SpellingPane(): JSX.Element {
  const status = useSpelling(s => s.status)
  const message = useSpelling(s => s.message)
  const [hit, setHit] = useState<WordHit | null>(null)
  const [suggestions, setSuggestions] = useState<string[]>([])
  const [choice, setChoice] = useState('')
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)
  const onceRef = useRef(new Set<string>())
  const token = useRef(0)
  const findNext = async (from = docState().selection.from, wrapped = false): Promise<void> => {
    const t = ++token.current
    setBusy(true)
    try {
      const skip = (w: WordHit) => onceRef.current.has(`${w.word}@${w.from}`)
      const next = await nextMisspelling(docState().doc, from, misspelled, skip)
      if (t !== token.current) return
      if (next) {
        setHit(next); setDone(false); setSuggestions([]); setChoice('')
        selectRange(next.from, next.to, false)
        const s = await suggestFor(next.word)
        if (t !== token.current) return
        setSuggestions(s); setChoice(s[0] ?? '')
        return
      }
      if (!wrapped && from > 0) { setBusy(false); return findNext(0, true) }
      setHit(null); setSuggestions([]); setDone(true)
    } finally { if (t === token.current) setBusy(false) }
  }
  useEffect(() => { void startSpelling().then(ok => { if (ok) void findNext(0) }) }, [])
  // Edits that change the flagged word move on to the next misspelling. A store subscription, not a
  // render-time one: typing elsewhere must not re-render the pane.
  const hitRef = useRef(hit)
  hitRef.current = hit
  useEffect(() => useDoc.subscribe((s, prev) => {
    const h = hitRef.current
    if (!h || s.version === prev.version) return
    const d = s.state.doc
    const t = h.to <= d.content.size ? d.textBetween(h.from, h.to) : ''
    if (t !== h.word) void findNext(h.from)
  }), [])
  if (status === 'error') return <div className="pane-body"><p className="pane-empty">The spelling dictionary could not be loaded{message ? `: ${message}` : ''}.<br /><br />Misspelled words are still underlined as you type; right-click one for suggestions.</p></div>
  if (status !== 'ready') return <div className="pane-body"><p className="pane-empty"><RotateCcw size={20} className="spin" />Loading the English (United States) dictionary…</p></div>
  const change = (all: boolean) => {
    if (!hit || !choice) return
    if (all) {
      const ranges = wordsFrom(docState().doc).filter(w => w.word === hit.word).reverse()
      for (const r of ranges) exec(core.replaceMatch(r, choice), false)
    } else exec(core.replaceMatch(hit, choice), false)
    void findNext(hit.from + choice.length)
  }
  return <div className="pane-body spelling-pane">
    {done || !hit ? <div className="pane-empty">{busy ? <p>Checking…</p> : <><Check size={28} color="var(--accent)" /><p>The spelling check is complete. You're good to go!</p></>}<button type="button" className="btn" disabled={busy} onClick={() => { onceRef.current.clear(); void findNext(0) }}>Check again</button></div> : <>
      <div className="spell-word"><span className="muted small">Not in Dictionary</span><strong>{hit.word}</strong></div>
      <div className="row gap wrap">
        <button type="button" className="btn small-btn" onClick={() => { onceRef.current.add(`${hit.word}@${hit.from}`); void findNext(hit.to) }}>Ignore Once</button>
        <button type="button" className="btn small-btn" onClick={() => { ignoreAll(hit.word); void findNext(hit.to) }}>Ignore All</button>
        <button type="button" className="btn small-btn" onClick={() => { addToDictionary(hit.word); void findNext(hit.to) }}>Add to Dictionary</button>
      </div>
      <div className="muted small">Suggestions</div>
      <div className="list-box" role="listbox" aria-label="Suggestions" style={{ minHeight: 120 }}>{suggestions.length ? suggestions.map(s => <div key={s} role="option" aria-selected={choice === s} className={`list-item ${choice === s ? 'active' : ''}`} onClick={() => setChoice(s)} onDoubleClick={() => { setChoice(s); exec(core.replaceMatch(hit, s), false); void findNext(hit.from + s.length) }}>{s}</div>) : <div className="list-item muted">{busy ? 'Looking for suggestions…' : '(no suggestions)'}</div>}</div>
      <Field label="Change to:"><input value={choice} onChange={e => setChoice(e.target.value)} aria-label="Change to" spellCheck={false} /></Field>
      <div className="row gap"><button type="button" className="btn primary" disabled={!choice} onClick={() => change(false)}>Change</button><button type="button" className="btn" disabled={!choice} onClick={() => change(true)}>Change All</button></div>
      <div className="muted small">English (United States) · Hunspell</div>
    </>}
  </div>
}
