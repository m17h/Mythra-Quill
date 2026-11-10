/** Status bar: page, words (selection-aware), language, track changes, view buttons, zoom slider. */
import { useMemo, type JSX } from 'react'
import { BookOpen, FileType, Monitor, Minus, Plus, SpellCheck2 } from 'lucide-react'
import { docAttrs, documentStats } from '@core/model/document'
import { useDoc } from '@renderer/state/doc'
import { useEditorView } from '@renderer/editor/viewState'
import { useUi } from '@renderer/state/ui'
import { run } from '@renderer/commands/registry'
import { stepZoom } from '@renderer/commands/actions/view'

/** Zoom slider mapping like Word: 10%–100% on the left half, 100%–500% on the right half. */
export function sliderToZoom(v: number): number { return v <= 50 ? 0.1 + (v / 50) * 0.9 : 1 + ((v - 50) / 50) * 4 }
export function zoomToSlider(z: number): number { return z <= 1 ? ((z - 0.1) / 0.9) * 50 : 50 + ((z - 1) / 4) * 50 }

/** "12 of 345 words" when there is a selection, else "345 words". */
export function wordLabel(total: number, selected: number | null): string {
  const w = (n: number) => `${n.toLocaleString()} ${n === 1 ? 'word' : 'words'}`
  return selected !== null ? `${selected.toLocaleString()} of ${w(total)}` : w(total)
}

const LANGS: Record<string, string> = { 'en-US': 'English (United States)', 'en-GB': 'English (United Kingdom)', 'fr-FR': 'French (France)', 'de-DE': 'German (Germany)', 'es-ES': 'Spanish (Spain)' }

export function StatusBar(): JSX.Element {
  const doc = useDoc(s => s.state.doc)
  const sel = useDoc(s => s.state.selection)
  const layout = useDoc(s => s.layout)
  const zoom = useEditorView(s => s.zoom)
  const mode = useEditorView(s => s.mode)
  const toastMsg = useUi(s => s.toast)
  const painter = useUi(s => s.painter)
  const total = useMemo(() => documentStats(doc).words, [doc])
  const selected = useMemo(() => sel.empty ? null : documentStats(doc.cut(sel.from, sel.to)).words, [doc, sel])
  const settings = docAttrs(doc).settings
  const pct = Math.round(zoom * 100)
  return <footer className="statusbar" role="status">
    <button type="button" className="sb-item" title="Page number in document — click to Go To" onClick={() => run('edit.goTo')}>Page {layout?.currentPage ?? 1} of {layout?.pageCount ?? 1}</button>
    <button type="button" className="sb-item" title="Word count — click for details" onClick={() => run('review.wordCount')}>{wordLabel(total, selected)}</button>
    <button type="button" className="sb-item sb-icon" title="Spelling and grammar check" aria-label="Proofing" onClick={() => run('review.spelling')}><SpellCheck2 size={13} /></button>
    <span className="sb-item sb-static" title="Language">{LANGS[settings.language] ?? settings.language}</span>
    <button type="button" className={`sb-item ${settings.trackChanges ? 'sb-on' : ''}`} title="Track Changes — click to toggle" onClick={() => run('review.trackChanges')}>Track Changes: {settings.trackChanges ? 'On' : 'Off'}</button>
    {painter && <span className="sb-item sb-static">Format Painter</span>}
    <span className="sb-toast" aria-live="polite">{toastMsg ?? ''}</span>
    <span className="sb-spacer" />
    <div className="sb-views" role="group" aria-label="Views">
      <button type="button" className={`icon-btn ${mode === 'read' ? 'active' : ''}`} aria-pressed={mode === 'read'} aria-label="Read Mode" title="Read Mode" onClick={() => run('view.readMode')}><BookOpen size={14} /></button>
      <button type="button" className={`icon-btn ${mode === 'print' ? 'active' : ''}`} aria-pressed={mode === 'print'} aria-label="Print Layout" title="Print Layout" onClick={() => run('view.printLayout')}><FileType size={14} /></button>
      <button type="button" className={`icon-btn ${mode === 'web' ? 'active' : ''}`} aria-pressed={mode === 'web'} aria-label="Web Layout" title="Web Layout" onClick={() => run('view.webLayout')}><Monitor size={14} /></button>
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
