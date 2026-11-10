/** Right task panes: Comments, Styles, Reviewing (tracked changes) and Spelling. */
import { useEffect, useMemo, useRef, useState, type JSX } from 'react'
import { Check, MessageSquarePlus, MoreHorizontal, Pencil, Reply, RotateCcw, Trash2, X } from 'lucide-react'
import type { Node as PMNode } from 'prosemirror-model'
import * as core from '@core/commands'
import { docAttrs } from '@core/model/document'
import type { CommentDef } from '@core/model/schema'
import type { StyleDef } from '@core/model/styles'
import { useDoc } from '@renderer/state/doc'
import { useUi, toast, type RightPane } from '@renderer/state/ui'
import { useEditorView } from '@renderer/editor/viewState'
import { authorInitials, authorName } from '@renderer/state/settings'
import { can, docState, exec, focusEditor } from '@renderer/commands/focus'
import { isEnabled, run } from '@renderer/commands/registry'
import { selectRange, wordRangeAt } from '@renderer/commands/actions/common'
import { stylePreviewCss } from '@renderer/toolbar/galleries'
import { appExtras } from '@renderer/util/native'

const TITLES: Record<Exclude<RightPane, null>, string> = { comments: 'Comments', styles: 'Styles', reviewing: 'Revisions', spelling: 'Editor — Spelling' }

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
const avatarColor = (name: string) => `hsl(${[...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7)} 45% 42%)`
function Avatar({ c }: { c: CommentDef }): JSX.Element {
  const ini = c.initials || c.author.split(/\s+/).map(w => w[0] ?? '').join('').slice(0, 2).toUpperCase() || '?'
  return <span className="avatar" style={{ background: avatarColor(c.author) }} aria-hidden="true">{ini}</span>
}

function Composer({ placeholder, initial = '', onPost, onCancel, autoFocus }: { placeholder: string; initial?: string; onPost: (text: string) => boolean | void; onCancel: () => void; autoFocus?: boolean }): JSX.Element {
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

function CommentBody({ c, threadId }: { c: CommentDef; threadId: string }): JSX.Element {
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
  const doc = useDoc(s => s.state.doc)
  const sel = useDoc(s => s.state.selection)
  const composing = useUi(s => s.composingComment)
  const activeId = useUi(s => s.activeComment)
  const [replyTo, setReplyTo] = useState<string | null>(null)
  const [showResolved, setShowResolved] = useState(true)
  const threads = useMemo(() => core.listComments(doc).sort((a, b) => a.from - b.from), [doc])
  const cursorThread = threads.find(t => sel.from >= t.from && sel.from <= t.to)?.def.id ?? null
  const active = activeId ?? cursorThread
  const post = (text: string) => {
    if (docState().selection.empty) { const w = wordRangeAt(); if (w) selectRange(w.from, w.to, false) }
    const ok = exec(core.addComment(text, authorName()), false)
    if (!ok) { toast('Select some text to comment on.'); return false }
    useUi.getState().set({ composingComment: false })
    return true
  }
  const select = (id: string, from: number, to: number) => { useUi.getState().set({ activeComment: id }); useEditorView.getState().set({ activeCommentId: id }); selectRange(from, to, false) }
  const visible = threads.filter(t => showResolved || !t.def.resolved)
  return <div className="pane-body comments-pane">
    <div className="row gap pane-toolbar">
      <button type="button" className="btn" disabled={!isEnabled('insert.comment')} onClick={() => useUi.getState().set({ composingComment: true })}><MessageSquarePlus size={13} /> New</button>
      <span className="flex" />
      <label className="check small"><input type="checkbox" checked={showResolved} onChange={e => setShowResolved(e.target.checked)} />Show resolved</label>
    </div>
    {composing && <div className="comment-card active"><div className="comment-head"><span className="avatar" style={{ background: avatarColor(authorName()) }}>{authorInitials()}</span><div className="comment-meta"><strong>{authorName()}</strong></div></div>
      <Composer placeholder="Start a conversation" autoFocus onPost={post} onCancel={() => { useUi.getState().set({ composingComment: false }); focusEditor() }} /></div>}
    {!visible.length && !composing && <p className="pane-empty">There are no comments{threads.length ? ' to show' : ' in this document'}.<br /><br />Select text and choose New Comment (Ctrl+Alt+M) to start a conversation.</p>}
    {visible.map(t => <article key={t.def.id} className={`comment-card ${t.def.id === active ? 'active' : ''} ${t.def.resolved ? 'resolved' : ''}`} onClick={() => select(t.def.id, t.from, t.to)} aria-label={`Comment by ${t.def.author}`}>
      {t.quote && <blockquote className="comment-quote">{t.quote.length > 120 ? `${t.quote.slice(0, 120)}…` : t.quote}</blockquote>}
      <CommentBody c={t.def} threadId={t.def.id} />
      {t.replies.map(r => <div key={r.id} className="comment-reply"><CommentBody c={r} threadId={t.def.id} /></div>)}
      {t.def.resolved && <div className="small muted">Resolved</div>}
      <div className="comment-actions" onClick={e => e.stopPropagation()}>
        {replyTo === t.def.id
          ? <Composer placeholder="Reply" autoFocus onPost={text => { exec(core.replyToComment(t.def.id, text, authorName()), false); setReplyTo(null) }} onCancel={() => setReplyTo(null)} />
          : <>
            <button type="button" className="btn small-btn" onClick={() => setReplyTo(t.def.id)}><Reply size={12} /> Reply</button>
            <button type="button" className="btn small-btn" onClick={() => exec(core.resolveComment(t.def.id, !t.def.resolved), false)}>{t.def.resolved ? <><RotateCcw size={12} /> Reopen</> : <><Check size={12} /> Resolve</>}</button>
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
  useDoc(s => s.tick)
  const state = docState()
  const sheet = docAttrs(state.doc).styles
  const f = core.formattingAt(state)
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
      { label: `Select All ${countUses(state.doc, s.id)} Instance(s)`, disabled: true },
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
  const changes = useMemo(() => core.listChanges(doc), [doc])
  const threads = useMemo(() => core.listComments(doc), [doc])
  const ins = changes.filter(c => c.kind === 'insertion').length, del = changes.length - ins
  return <div className="pane-body reviewing-pane">
    <div className="review-summary">{changes.length + threads.length} revisions · {ins} insertions · {del} deletions · {threads.length} comments</div>
    <div className="row gap pane-toolbar">
      <button type="button" className="btn" disabled={!changes.length || !can(core.acceptAllChanges)} onClick={() => exec(core.acceptAllChanges)}>Accept All</button>
      <button type="button" className="btn" disabled={!changes.length || !can(core.rejectAllChanges)} onClick={() => exec(core.rejectAllChanges)}>Reject All</button>
    </div>
    {!changes.length && !threads.length && <p className="pane-empty">No revisions. Turn on Track Changes (Ctrl+Shift+E) to record edits.</p>}
    {changes.map(c => <div key={`${c.id}-${c.from}`} className={`review-item ${c.kind}`} role="button" tabIndex={0} onClick={() => selectRange(c.from, c.to, false)} onKeyDown={e => { if (e.key === 'Enter') selectRange(c.from, c.to, false) }}>
      <div className="review-head"><strong>{c.author || 'Unknown'}</strong> <span className="muted">{c.kind === 'insertion' ? 'Inserted' : 'Deleted'}</span><span className="flex" /><small className="muted">{relativeTime(c.date)}</small></div>
      <div className="review-text">{c.text.length > 160 ? `${c.text.slice(0, 160)}…` : c.text || '(formatting)'}</div>
      <div className="row gap" onClick={e => e.stopPropagation()}>
        <button type="button" className="btn small-btn" onClick={() => exec(core.acceptChange(c.id), false)}><Check size={12} /> Accept</button>
        <button type="button" className="btn small-btn" onClick={() => exec(core.rejectChange(c.id), false)}><X size={12} /> Reject</button>
      </div>
    </div>)}
    {threads.map(t => <div key={t.def.id} className="review-item comment" role="button" tabIndex={0} onClick={() => selectRange(t.from, t.to, false)}>
      <div className="review-head"><strong>{t.def.author}</strong> <span className="muted">Commented</span></div><div className="review-text">{t.def.text}</div>
    </div>)}
  </div>
}

// ---------------------------------------------------------------------------
// Spelling (F7) — uses the Electron spellchecker through the optional preload spell API.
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
const ignored = new Set<string>()
/** Electron reports every word as correct when no dictionary is loaded; probe with nonsense. */
export function spellcheckerWorks(spell: { isMisspelled(word: string): boolean }): boolean {
  try { return spell.isMisspelled('qzxjvwq') || spell.isMisspelled('xqzvjwpk') } catch { return false }
}

export function SpellingPane(): JSX.Element {
  const spell = appExtras().spell
  const version = useDoc(s => s.version)
  const [hit, setHit] = useState<WordHit | null>(null)
  const [suggestions, setSuggestions] = useState<string[]>([])
  const [choice, setChoice] = useState('')
  const [done, setDone] = useState(false)
  const findNextMisspelling = (from = docState().selection.from, wrapped = false): void => {
    if (!spell || !spellcheckerWorks(spell)) return
    const words = wordsFrom(docState().doc, from)
    const next = words.find(w => !ignored.has(w.word) && spell.isMisspelled(w.word))
    if (next) { setHit(next); const s = spell.suggestions(next.word).slice(0, 8); setSuggestions(s); setChoice(s[0] ?? ''); setDone(false); selectRange(next.from, next.to, false); return }
    if (!wrapped && from > 0) return findNextMisspelling(0, true)
    setHit(null); setSuggestions([]); setDone(true)
  }
  useEffect(() => { findNextMisspelling(0) }, [])
  useEffect(() => { if (hit) { const t = docState().doc.textBetween(hit.from, Math.min(hit.to, docState().doc.content.size)); if (t !== hit.word) findNextMisspelling(hit.from) } }, [version])
  if (!spell || !spellcheckerWorks(spell)) return <div className="pane-body"><p className="pane-empty">{spell ? 'The spelling dictionary is not loaded for this language yet, so a full spelling pass is not available.' : 'The spelling checker is not available in this build.'}<br /><br />Misspelled words are still underlined as you type; right-click one for suggestions.</p></div>
  const change = (all: boolean) => {
    if (!hit || !choice) return
    if (all) {
      const ranges = wordsFrom(docState().doc).filter(w => w.word === hit.word).reverse()
      for (const r of ranges) exec(core.replaceMatch(r, choice), false)
    } else exec(core.replaceMatch(hit, choice), false)
    findNextMisspelling(hit.from + choice.length)
  }
  return <div className="pane-body spelling-pane">
    {done || !hit ? <div className="pane-empty"><Check size={28} color="var(--accent)" /><p>The spelling check is complete. You're good to go!</p><button type="button" className="btn" onClick={() => findNextMisspelling(0)}>Check again</button></div> : <>
      <div className="spell-word"><span className="muted small">Not in Dictionary</span><strong>{hit.word}</strong></div>
      <div className="row gap wrap">
        <button type="button" className="btn small-btn" onClick={() => findNextMisspelling(hit.to)}>Ignore Once</button>
        <button type="button" className="btn small-btn" onClick={() => { ignored.add(hit.word); findNextMisspelling(hit.to) }}>Ignore All</button>
        <button type="button" className="btn small-btn" disabled={!appExtras().addToDictionary} onClick={() => { appExtras().addToDictionary?.(hit.word); ignored.add(hit.word); findNextMisspelling(hit.to) }}>Add to Dictionary</button>
      </div>
      <div className="muted small">Suggestions</div>
      <div className="list-box" role="listbox" style={{ minHeight: 120 }}>{suggestions.length ? suggestions.map(s => <div key={s} role="option" aria-selected={choice === s} className={`list-item ${choice === s ? 'active' : ''}`} onClick={() => setChoice(s)} onDoubleClick={() => { setChoice(s); setTimeout(() => change(false)) }}>{s}</div>) : <div className="list-item muted">(no suggestions)</div>}</div>
      <div className="row gap"><button type="button" className="btn primary" disabled={!choice} onClick={() => change(false)}>Change</button><button type="button" className="btn" disabled={!choice} onClick={() => change(true)}>Change All</button></div>
    </>}
  </div>
}
