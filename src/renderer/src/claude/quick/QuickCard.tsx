/** The card next to the text: ask, watch Claude write, compare, then replace, insert, refine or discard. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type JSX, type ReactNode } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { ArrowUp, Check, Copy, CornerDownLeft, Languages, List, ListPlus, LoaderCircle, MessageCircleQuestion, Minimize2, Maximize2, Mic2, RotateCcw, Square, Sparkles, SpellCheck2, Table2, TextQuote, X } from 'lucide-react'
import { readPassage, rewriteDiff, wholeParagraphs } from '@core/commands'
import { docAttrs } from '@core/model/document'
import { claudeTarget } from '@renderer/editor/claudeTarget'
import { useEditorView } from '@renderer/editor/viewState'
import { useDoc } from '@renderer/state/doc'
import { openMenuAt, toast, type MenuItem } from '@renderer/state/ui'
import { copyOut } from '@renderer/util/copyOut'
import { run as runUi } from '@renderer/commands/registry'
import { ClaudeLogo } from '../ClaudeLogo'
import { askLabel, languageItems, toneItems } from './actions'
import { applyQuick, canReplace, closeQuick, quickAction, refine, stopQuick, tryAgain, uiBusy, useQuick, type QuickAsk, type QuickCardState } from './session'
import './quick.css'

const WIDTH = 500
/** Keep the card beside its text while the page scrolls, zooms or reflows, inside the document area. */
function usePlacement(card: React.RefObject<HTMLDivElement | null>): void {
  useLayoutEffect(() => {
    let frame = 0
    const place = (): void => {
      frame = 0
      const el = card.current, { state, view } = useDoc.getState(), target = claudeTarget(state)
      if (!el || !view || view.isDestroyed || !target) return
      const scroller = view.dom.closest('.editor-scroll')?.getBoundingClientRect() ?? new DOMRect(0, 0, innerWidth, innerHeight)
      let start, end
      try { start = view.coordsAtPos(target.from, 1); end = view.coordsAtPos(target.to, -1) } catch { return }
      const w = el.offsetWidth, h = el.offsetHeight, gap = 8, top = scroller.top + 6, bottom = Math.min(innerHeight, scroller.bottom) - 6
      const below = end.bottom + gap, above = start.top - gap - h
      const y = below + h <= bottom ? below : above >= top ? above : Math.max(top, Math.min(below, bottom - h))
      const x = Math.max(scroller.left + 6, Math.min(start.left - 12, Math.min(innerWidth, scroller.right) - w - 18))
      el.style.left = `${Math.round(x)}px`; el.style.top = `${Math.round(Math.max(top, y))}px`; el.style.maxHeight = `${Math.max(160, bottom - top)}px`; el.style.visibility = 'visible'
    }
    const soon = (): void => { frame ||= requestAnimationFrame(place) }
    place()
    const sizes = new ResizeObserver(soon); if (card.current) sizes.observe(card.current)
    const offDoc = useDoc.subscribe(soon), offView = useEditorView.subscribe(soon)
    addEventListener('scroll', soon, true); addEventListener('resize', soon)
    return () => { if (frame) cancelAnimationFrame(frame); sizes.disconnect(); offDoc(); offView(); removeEventListener('scroll', soon, true); removeEventListener('resize', soon) }
  }, [])
}

export function QuickCard(): JSX.Element | null {
  const card = useQuick(s => s.card)
  return card ? <Card key={card.key} card={card} /> : null
}
function Card({ card }: { card: QuickCardState }): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  usePlacement(ref)
  // While asking, a click elsewhere closes the card, like a menu. Afterwards the document can be used meanwhile.
  useEffect(() => {
    if (card.phase !== 'ask') return
    const down = (e: MouseEvent) => { const t = e.target as Element; if (!ref.current?.contains(t) && !t.closest?.('.menu, .popup, .modal-backdrop')) closeQuick(false) }
    addEventListener('mousedown', down, true)
    return () => removeEventListener('mousedown', down, true)
  }, [card.phase])
  useEffect(() => {
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape' && !uiBusy() && (e.target as Element).closest?.('.ProseMirror')) closeQuick() }
    addEventListener('keydown', escape)
    return () => removeEventListener('keydown', escape)
  }, [])
  // Focus follows the card only while the user hasn't gone back to the document.
  useEffect(() => {
    const active = document.activeElement
    if (card.phase !== 'ask' && (active === document.body || !active || ref.current?.contains(active))) (ref.current?.querySelector<HTMLElement>('[data-primary]:not(:disabled)') ?? ref.current)?.focus({ preventScroll: true })
  }, [card.phase])
  return <div ref={ref} className="q-claude-card" role="dialog" aria-label="Write with Claude" tabIndex={-1} style={{ width: WIDTH, visibility: 'hidden' }}
    onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); closeQuick() } }}>
    {card.phase === 'ask' ? <Ask card={card} /> : <Result card={card} />}
  </div>
}

function AskBox(props: { placeholder: string; label: string; autoFocus?: boolean; onSend: (text: string) => void; value: string; onChange: (v: string) => void }): JSX.Element {
  const box = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { if (props.autoFocus) box.current?.focus({ preventScroll: true }) }, [])
  useLayoutEffect(() => { const el = box.current; if (el) { el.style.height = 'auto'; el.style.height = `${Math.min(140, el.scrollHeight)}px` } }, [props.value])
  const send = (): void => { if (props.value.trim()) props.onSend(props.value.trim()) }
  return <div className="q-claude-ask"><textarea ref={box} rows={1} maxLength={4000} aria-label={props.label} placeholder={props.placeholder} value={props.value} onChange={e => props.onChange(e.target.value)}
    onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() } }} />
    <button type="button" className="q-claude-send" aria-label="Send" disabled={!props.value.trim()} onClick={send}><ArrowUp size={15} /></button></div>
}

function Ask({ card }: { card: QuickCardState }): JSX.Element {
  const [text, setText] = useState('')
  const selection = card.scope === 'selection'
  const { state } = useDoc.getState()
  const here = useMemo(() => {
    const at = state.selection.to, range = selection ? null : wholeParagraphs(state.doc, at, at)
    return { paragraph: Boolean(range && readPassage(state.doc, range.from, range.to).text.trim()), before: state.doc.textBetween(Math.max(0, at - 3000), at, ' ').trim().length > 60 }
  }, [])
  const send = (instruction: string): void => { quickAction({ action: selection ? 'custom' : 'draft', instruction }) }
  const starters = here.before ? ['Continue from here', 'Write a conclusion to the text above', 'Write a short transition to the next part'] : ['A polite email that asks for…', 'A one-page project proposal about…', 'Meeting notes with decisions and actions']
  return <>
    <div className="q-claude-head"><ClaudeLogo size={16} /><AskBox autoFocus value={text} onChange={setText} onSend={send} label={selection ? 'What should Claude do with the selected text?' : 'What should Claude write here?'} placeholder={selection ? 'Tell Claude what to do with the selected text…' : 'What should Claude write here?'} /></div>
    {!text && !selection && !here.paragraph && <div className="q-claude-starters">{starters.map(s => <button type="button" key={s} onClick={() => { if (s.endsWith('…')) { setText(s.slice(0, -1) + ' '); document.querySelector<HTMLElement>('.q-claude-ask textarea')?.focus() } else send(s) }}>{s}</button>)}</div>}
    {!text && (selection || here.paragraph) && <>{!selection && <div className="q-claude-caption">Or work on this paragraph</div>}<Actions /></>}
  </>
}
function Actions(): JSX.Element {
  const item = (icon: ReactNode, ask: QuickAsk): JSX.Element => <button type="button" onClick={() => quickAction(ask)}>{icon}{askLabel(ask)}</button>
  const menu = (icon: ReactNode, label: string, items: () => MenuItem[]): JSX.Element => <button type="button" aria-haspopup="menu" onClick={e => openMenuAt(e.currentTarget, items())}>{icon}{label}<span className="q-claude-more">›</span></button>
  return <div className="q-claude-actions">
    {item(<Sparkles size={14} />, { action: 'improve' })}{item(<SpellCheck2 size={14} />, { action: 'proofread' })}
    {item(<Minimize2 size={14} />, { action: 'shorten' })}{item(<Maximize2 size={14} />, { action: 'lengthen' })}
    {menu(<Mic2 size={14} />, 'Change tone', toneItems)}{menu(<Languages size={14} />, 'Translate to', languageItems)}
    {item(<TextQuote size={14} />, { action: 'summarise' })}{item(<MessageCircleQuestion size={14} />, { action: 'explain' })}
    {item(<List size={14} />, { action: 'list' })}{item(<Table2 size={14} />, { action: 'table' })}
  </div>
}

/** Text with ⟦n⟧ shown as what it stands for and ↵ as a line break. */
function Plain({ text, objects }: { text: string; objects: string[] }): JSX.Element {
  return <>{text.split(/(⟦\d+⟧|↵)/).map((part, i) => { const n = /^⟦(\d+)⟧$/.exec(part); return part === '↵' ? <br key={i} /> : n ? <span key={i} className="q-claude-object">{objects[Number(n[1]) - 1]?.split(':')[0] ?? 'object'}</span> : part })}</>
}
const safeLinks = { a: ({ children }: { children?: ReactNode }) => <span className="q-claude-link">{children}</span>, img: ({ alt }: { alt?: string }) => <span>[{alt || 'picture'}]</span> }

function Result({ card }: { card: QuickCardState }): JSX.Element {
  const [more, setMore] = useState('')
  const body = useRef<HTMLDivElement>(null)
  const tracking = useDoc(s => Boolean(docAttrs(s.state.doc).settings.trackChanges))
  const working = card.phase === 'working', done = card.phase === 'done', rewrite = card.kind === 'rewrite'
  const diff = useMemo(() => done && rewrite ? rewriteDiff(card.original, card.text) : [], [done, rewrite, card.original, card.text])
  const same = done && rewrite && diff.every(d => d.type === 'same')
  const kept = diff.filter(d => d.type === 'same').reduce((n, d) => n + d.text.length, 0) / Math.max(1, card.original.length)
  const [show, setShow] = useState<boolean | null>(null)
  const changes = show ?? (kept > 0.3 && card.ask?.action !== 'translate')
  useEffect(() => { setMore(''); setShow(null) }, [card.phase])
  useEffect(() => { if (working && body.current) body.current.scrollTop = body.current.scrollHeight }, [card.text])
  const replaceable = canReplace(card) && !same
  const copy = (): void => {
    const plain = card.text.replace(/⟦\d+⟧/g, '').replace(/↵/g, '\n')
    const html = card.kind === 'rewrite' ? undefined : body.current?.querySelector('.q-claude-md')?.innerHTML
    toast(copyOut(plain, html) ? 'Copied.' : 'Could not copy the text.')
  }
  const signIn = (): void => { void window.api.claude.login().catch(err => toast(err instanceof Error ? err.message : String(err), 6000)) }
  const insertLabel = card.scope === 'cursor' ? 'Insert' : 'Replace'
  return <>
    <div className="q-claude-head"><ClaudeLogo size={16} /><strong title={card.ask ? askLabel(card.ask) : ''}>{card.ask ? card.ask.action === 'draft' ? card.ask.instruction : askLabel(card.ask) : ''}</strong>
      {done && rewrite && !same && <label className="q-claude-toggle"><input type="checkbox" checked={changes} onChange={e => setShow(e.target.checked)} />Show changes</label>}
      <button type="button" className="icon-btn" aria-label="Discard" title="Discard (Esc)" onClick={() => closeQuick()}><X size={14} /></button></div>
    {(card.text || done) && !same && <div className="q-claude-body" ref={body} aria-live={done ? 'polite' : undefined} tabIndex={0} role="group" aria-label="Claude’s text">
      {!rewrite ? <div className="q-claude-md"><Markdown remarkPlugins={[remarkGfm]} components={safeLinks}>{card.text}</Markdown></div>
        : done && changes ? <div className="q-claude-text">{diff.map((d, i) => d.type === 'same' ? <span key={i}><Plain text={d.text} objects={card.objects} /></span> : d.type === 'add' ? <ins key={i}><Plain text={d.text} objects={card.objects} /></ins> : <del key={i}><Plain text={d.text} objects={card.objects} /></del>)}</div>
        : <div className="q-claude-text"><Plain text={card.text} objects={card.objects} /></div>}
    </div>}
    {working && <div className="q-claude-status" role="status"><LoaderCircle size={13} className="claude-spin" />{card.retrying ? 'Having trouble reaching Claude. Trying again…' : card.text ? 'Writing…' : card.refining ? 'Changing it…' : 'Claude is thinking…'}<span /><button type="button" className="btn small-btn" data-primary onClick={stopQuick}><Square size={10} fill="currentColor" /> {card.text && !rewrite ? 'Stop' : 'Cancel'}</button></div>}
    {same && <div className="q-claude-status" role="status"><Check size={14} />{card.ask?.action === 'proofread' ? 'No mistakes found.' : 'Claude would leave this as it is.'}</div>}
    {card.error && <div className="q-claude-note error" role="alert">{card.error.message}</div>}
    {done && card.stale && !same && <div className="q-claude-note" role="status">You edited this text while Claude was working, so replacing it is off to keep your edits. Insert the new text below, copy it, or try again with the current text.</div>}
    {done && tracking && !same && !card.stale && <div className="q-claude-hint">Track Changes is on: this is recorded as Claude’s change.</div>}
    {card.phase === 'error' ? <div className="q-claude-buttons">
      {card.error?.kind === 'signed-out' && <button type="button" className="btn primary" data-primary onClick={signIn}>Sign in with Claude Code</button>}
      {card.error?.kind === 'not-installed' && <button type="button" className="btn primary" data-primary onClick={() => { closeQuick(false); runUi('claude.focus') }}>Open Claude panel</button>}
      <button type="button" className="btn" data-primary={card.error?.kind === 'signed-out' || card.error?.kind === 'not-installed' ? undefined : true} onClick={tryAgain}><RotateCcw size={13} /> Try again</button>
      {card.text && <button type="button" className="btn" onClick={copy}><Copy size={13} /> Copy</button>}
      <button type="button" className="btn" onClick={() => closeQuick()}>Close</button>
    </div> : done && <>
      <div className="q-claude-buttons">
        {!same && <>{(replaceable || card.kind !== 'answer' || card.stale) && <button type="button" className="btn primary" data-primary disabled={!replaceable} title={replaceable || card.stale ? undefined : 'Select whole paragraphs to replace them with this'} onClick={() => applyQuick('replace')}><Check size={13} /> {insertLabel}</button>}
          {card.scope === 'selection' && <button type="button" className={`btn${replaceable ? '' : ' primary'}`} data-primary={replaceable ? undefined : true} onClick={() => applyQuick('below')}><ListPlus size={13} /> Insert below</button>}
          <button type="button" className="btn" onClick={copy}><Copy size={13} /> Copy</button></>}
        <button type="button" className="btn" data-primary={same ? true : undefined} onClick={tryAgain}><RotateCcw size={13} /> Try again</button>
        <button type="button" className="btn" onClick={() => closeQuick()}>{same ? 'Close' : 'Discard'}</button>
      </div>
      {!same && <div className="q-claude-refine"><CornerDownLeft size={13} /><AskBox value={more} onChange={setMore} onSend={refine} label="Refine Claude’s text" placeholder="Refine: “warmer”, “mention the deadline”…" /></div>}
    </>}
  </>
}
