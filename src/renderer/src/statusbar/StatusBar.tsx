/**
 * Status bar: page, words (selection-aware), language, track changes, view buttons, zoom slider.
 * Every item subscribes to the primitive it shows. Only the word count follows document revisions, and it
 * does so off the keystroke path: counts are cached per paragraph node (immutable, shared between
 * revisions) and refreshed at most every WORDS_REFRESH_MS while typing.
 */
import { useEffect, useState, type JSX } from 'react'
import { BookOpen, FileType, Focus, Monitor, Minus, Plus, SpellCheck2 } from 'lucide-react'
import type { Node as PMNode } from 'prosemirror-model'
import { paragraphText } from '@core/model/document'
import { languageName } from '@core/proofing/languages'
import { useDoc } from '@renderer/state/doc'
import { stableDocAttrs } from '@renderer/toolbar/commandState'
import { useEditorView } from '@renderer/editor/viewState'
import { useUi } from '@renderer/state/ui'
import { run } from '@renderer/commands/registry'
import { useOutlineView } from '@renderer/editor/outlineView'
import { stopExtend, useExtend } from '@renderer/commands/extend'
import { stepZoom } from '@renderer/commands/actions/view'
import { AccessibilityStatus } from '@renderer/accessibility/StatusItem'

/** Zoom slider mapping like Word: 10%–100% on the left half, 100%–500% on the right half. */
export function sliderToZoom(v: number): number { return v <= 50 ? 0.1 + (v / 50) * 0.9 : 1 + ((v - 50) / 50) * 4 }
export function zoomToSlider(z: number): number { return z <= 1 ? ((z - 0.1) / 0.9) * 50 : 50 + ((z - 1) / 4) * 50 }

/** "12 of 345 words" when there is a selection, else "345 words". */
export function wordLabel(total: number, selected: number | null): string {
  const w = (n: number) => `${n.toLocaleString()} ${n === 1 ? 'word' : 'words'}`
  return selected !== null ? `${selected.toLocaleString()} of ${w(total)}` : w(total)
}

const paragraphWords = new WeakMap<PMNode, number>()
/** documentStats(node).words, re-counting only paragraphs that changed since the last call. */
export function wordCount(node: PMNode): number {
  let words = 0
  node.descendants(n => {
    if (n.type.name !== 'paragraph') return true
    let w = paragraphWords.get(n)
    if (w === undefined) { w = (paragraphText(n).match(/[^\s—–]+/g) ?? []).length; paragraphWords.set(n, w) }
    words += w
    return false
  })
  return words
}
function currentWordLabel(): string {
  const { doc, selection } = useDoc.getState().state
  return wordLabel(wordCount(doc), selection.empty ? null : wordCount(doc.cut(selection.from, selection.to)))
}
export const WORDS_REFRESH_MS = 250

/** The word count, refreshed after edits/selection changes settle (throttled), never during a keystroke. */
function WordCount(): JSX.Element {
  const [label, setLabel] = useState(currentWordLabel)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const flush = () => { timer = undefined; setLabel(currentWordLabel()) }
    flush() // anything that happened between render and subscription
    const unsubscribe = useDoc.subscribe((s, prev) => {
      if (s.state.doc === prev.state.doc && s.state.selection.eq(prev.state.selection)) return
      timer ??= setTimeout(flush, WORDS_REFRESH_MS)
    })
    return () => { unsubscribe(); if (timer) clearTimeout(timer) }
  }, [])
  return <button type="button" className="sb-item" title="Word count — click for details" onClick={() => run('review.wordCount')}>{label}</button>
}

export function StatusBar(): JSX.Element {
  const currentPage = useDoc(s => s.layout?.currentPage ?? 1)
  const pageCount = useDoc(s => s.layout?.pageCount ?? 1)
  const language = useDoc(s => stableDocAttrs(s.state.doc).settings.language)
  const trackChanges = useDoc(s => Boolean(stableDocAttrs(s.state.doc).settings.trackChanges))
  const zoom = useEditorView(s => s.zoom)
  const mode = useEditorView(s => s.mode)
  const outline = useOutlineView(s => s.on)
  const toastMsg = useUi(s => s.toast)
  const extending = useExtend(s => s.on)
  const painter = useUi(s => Boolean(s.painter))
  const pct = Math.round(zoom * 100)
  return <footer className="statusbar" role="status">
    <button type="button" className="sb-item" title="Page number in document — click to Go To" onClick={() => run('edit.goTo')}>Page {currentPage} of {pageCount}</button>
    <WordCount />
    <button type="button" className="sb-item sb-icon" title="Spelling and grammar check" aria-label="Proofing" onClick={() => run('review.spelling')}><SpellCheck2 size={13} /></button>
    <button type="button" className="sb-item" title="Proofing language — click to change" onClick={() => run('review.language')}>{languageName(language)}</button>
    <button type="button" className={`sb-item ${trackChanges ? 'sb-on' : ''}`} title="Track Changes — click to toggle" onClick={() => run('review.trackChanges')}>Track Changes: {trackChanges ? 'On' : 'Off'}</button>
    {extending && <button type="button" className="sb-item sb-on" title="F8 is on: moving the insertion point extends the selection. Click or press Esc to turn it off." onClick={stopExtend}>Extend Selection</button>}
    <AccessibilityStatus />
    {painter && <span className="sb-item sb-static">Format Painter</span>}
    <span className="sb-toast" aria-live="polite">{toastMsg ?? ''}</span>
    <span className="sb-spacer" />
    <div className="sb-views" role="group" aria-label="Views">
      <button type="button" className={`icon-btn ${mode === 'read' ? 'active' : ''}`} aria-pressed={mode === 'read'} aria-label="Read Mode" title="Read Mode" onClick={() => run('view.readMode')}><BookOpen size={14} /></button>
      <button type="button" className={`icon-btn ${mode === 'print' ? 'active' : ''}`} aria-pressed={mode === 'print'} aria-label="Print Layout" title="Print Layout" onClick={() => run('view.printLayout')}><FileType size={14} /></button>
      <button type="button" className={`icon-btn ${mode === 'web' && !outline ? 'active' : ''}`} aria-pressed={mode === 'web' && !outline} aria-label="Web Layout" title="Web Layout" onClick={() => run('view.webLayout')}><Monitor size={14} /></button>
      <button type="button" className="icon-btn" aria-label="Focus Mode" title="Focus Mode: full screen, just the page (Esc to leave)" onClick={() => run('view.focusMode')}><Focus size={14} /></button>
    </div>
    <div className="zoom-control">
      <button type="button" className="icon-btn" aria-label="Zoom out" title="Zoom Out" onClick={() => useEditorView.getState().set({ zoom: stepZoom(zoom, -1) })}><Minus size={12} /></button>
      <input type="range" min={0} max={100} step={0.5} value={zoomToSlider(zoom)} aria-label="Zoom" aria-valuetext={`${pct}%`}
        onChange={e => { let z = sliderToZoom(Number(e.target.value)); if (Math.abs(z - 1) < 0.04) z = 1; useEditorView.getState().set({ zoom: Math.round(z * 100) / 100 }) }} />
      <button type="button" className="icon-btn" aria-label="Zoom in" title="Zoom In" onClick={() => useEditorView.getState().set({ zoom: stepZoom(zoom, 1) })}><Plus size={12} /></button>
      <button type="button" className="zoom-pct" title="Zoom level — click to open the Zoom dialog" onClick={() => run('view.zoom')}>{pct}%</button>
    </div>
  </footer>
}
