/** Page Setup, Document Properties, Watermark, Zoom, Word Count and Settings dialogs. */
import { useEffect, useMemo, useState, type JSX } from 'react'
import * as core from '@core/commands'
import { docAttrs, documentStats } from '@core/model/document'
import { isEnglish } from '@core/proofing/languages'
import { formatDuration, textStatistics } from '@core/proofing/readability'
import { PAPER_SIZES, paperSizeFor, type PaperSize } from '@core/model/units'
import type { ColumnsDef, LineNumbering, SectionAttrs, Watermark } from '@core/model/schema'
import { docState, exec } from '@renderer/commands/focus'
import { useDoc, documentTitle } from '@renderer/state/doc'
import { useEditorView } from '@renderer/editor/viewState'
import { applyTheme, initialsOf, useSettings, type Theme } from '@renderer/state/settings'
import { toast, useUi } from '@renderer/state/ui'
import { parseZoom, type Unit } from '@renderer/util/units'
import { fitZoom } from '@renderer/commands/actions/view'
import { useFonts } from '@renderer/toolbar/fonts'
import { ColorInput, DialogClosingContext, Field, LengthInput, Modal, Tabs, useDialogClosing } from './Modal'
import { usePresence } from '@renderer/motion/presence'
import { LineNumbersDialog, tryExec } from './LayoutDialogs'
import { columnsProblem, equalCols, lineNumberMode } from './columnsModel'

// ---------------------------------------------------------------------------
// Page Setup
// ---------------------------------------------------------------------------
export function PageSetupDialog({ tab: initialTab }: { tab?: 'margins' | 'paper' | 'layout' }): JSX.Element {
  const unit = useSettings.getState().unit
  const sec = useMemo(() => core.sectionAt(docState())?.node.attrs as SectionAttrs, [])
  const settings = docAttrs(docState().doc).settings
  const [tab, setTab] = useState(initialTab ?? 'margins')
  const [m, setM] = useState(sec.margins)
  const [orientation, setOrientation] = useState(sec.orientation)
  const [w, setW] = useState(sec.pageWidth)
  const [h, setH] = useState(sec.pageHeight)
  const [breakType, setBreakType] = useState(sec.breakType)
  const [titlePage, setTitlePage] = useState(sec.titlePage)
  const [evenOdd, setEvenOdd] = useState(settings.evenAndOddHeaders)
  const [vAlign, setVAlign] = useState(sec.vAlign)
  const [numStart, setNumStart] = useState<number | null>(sec.pageNumberStart)
  const [numFormat, setNumFormat] = useState(sec.pageNumberFormat)
  const [scope, setScope] = useState<'section' | 'from_here' | 'all'>('section')
  const [lineNumbers, setLineNumbers] = useState<LineNumbering | null>(sec.lineNumbers ?? null)
  const [lnOpen, setLnOpen] = useState(false)
  // The nested Line Numbers dialog animates out like any other; it closes with its parent too.
  const lnPresence = usePresence(lnOpen)
  const parentClosing = useDialogClosing()
  const [colCount, setColCount] = useState(sec.columns.count)
  const [colSpace, setColSpace] = useState(sec.columns.space || 36)
  const paper = paperSizeFor(w, h) ?? 'custom'
  const setPaper = (k: string) => { const p = PAPER_SIZES[k as PaperSize]; if (!p) return; const land = orientation === 'landscape'; setW(land ? p.height : p.width); setH(land ? p.width : p.height) }
  const setOrient = (o: 'portrait' | 'landscape') => { if (o !== orientation && (o === 'landscape') === (w < h)) { setW(h); setH(w) } setOrientation(o) }
  const textWidth = w - m.left - m.right - m.gutter
  const columnsChanged = colCount !== sec.columns.count || (colCount > 1 && Math.abs(colSpace - sec.columns.space) > 0.01)
  const ok = () => {
    if (textWidth < 36 || h - m.top - m.bottom < 36) { toast('The margins are too large for the page size.'); return false }
    const problem = columnsChanged ? columnsProblem(colCount, equalCols(colCount, colSpace, textWidth), textWidth) : null
    if (problem) { toast(problem); return false }
    const columns: ColumnsDef | undefined = columnsChanged ? { ...sec.columns, count: colCount, space: colSpace, equalWidth: true, cols: null, separator: colCount > 1 && sec.columns.separator } : undefined
    const patch: Partial<SectionAttrs> = { margins: m, orientation, pageWidth: w, pageHeight: h, titlePage, vAlign, pageNumberStart: numStart, pageNumberFormat: numFormat, lineNumbers, ...(columns ? { columns } : {}), ...(scope === 'section' ? { breakType } : {}) }
    const ok1 = scope === 'all' ? tryExec(core.setAllSectionAttrs(patch), false) : tryExec(core.setPageSetup(patch, scope), false)
    if (evenOdd !== settings.evenAndOddHeaders) exec(core.setSettings({ evenAndOddHeaders: evenOdd }), false)
    return ok1
  }
  const L = (k: keyof typeof m, label: string) => <Field label={label}><LengthInput unit={unit} value={m[k]} min={0} max={1584} onChange={v => v !== null && setM({ ...m, [k]: v })} /></Field>
  const scale = 110 / Math.max(w, h)
  return <Modal title="Page Setup" width={500} onOk={ok}>
    <Tabs tabs={[['margins', 'Margins'], ['paper', 'Paper'], ['layout', 'Layout']]} value={tab} onChange={setTab} />
    {tab === 'margins' && <>
      <fieldset className="box"><legend>Margins</legend><div className="grid2">{L('top', 'Top:')}{L('bottom', 'Bottom:')}{L('left', 'Left:')}{L('right', 'Right:')}{L('gutter', 'Gutter:')}</div></fieldset>
      <fieldset className="box"><legend>Orientation</legend><div className="row gap">
        <label className="check"><input type="radio" name="orient" checked={orientation === 'portrait'} onChange={() => setOrient('portrait')} />Portrait</label>
        <label className="check"><input type="radio" name="orient" checked={orientation === 'landscape'} onChange={() => setOrient('landscape')} />Landscape</label>
      </div></fieldset>
    </>}
    {tab === 'paper' && <fieldset className="box"><legend>Paper size</legend>
      <select value={paper} onChange={e => setPaper(e.target.value)} aria-label="Paper size">{Object.entries(PAPER_SIZES).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}<option value="custom" disabled>Custom size</option></select>
      <div className="grid2">
        <Field label="Width:"><LengthInput unit={unit} value={w} min={72} max={1584} onChange={v => v !== null && setW(v)} /></Field>
        <Field label="Height:"><LengthInput unit={unit} value={h} min={72} max={1584} onChange={v => v !== null && setH(v)} /></Field>
      </div>
    </fieldset>}
    {tab === 'layout' && <>
      <fieldset className="box"><legend>Section</legend><Field label="Section start:" inline><select value={breakType} disabled={scope === 'all'} onChange={e => setBreakType(e.target.value as SectionAttrs['breakType'])}><option value="continuous">Continuous</option><option value="nextPage">New page</option><option value="evenPage">Even page</option><option value="oddPage">Odd page</option></select></Field></fieldset>
      <fieldset className="box"><legend>Headers and footers</legend>
        <label className="check block"><input type="checkbox" checked={evenOdd} onChange={e => setEvenOdd(e.target.checked)} />Different odd and even</label>
        <label className="check block"><input type="checkbox" checked={titlePage} onChange={e => setTitlePage(e.target.checked)} />Different first page</label>
        <div className="grid2"><Field label="Header from edge:"><LengthInput unit={unit} value={m.header} min={0} max={1584} onChange={v => v !== null && setM({ ...m, header: v })} /></Field><Field label="Footer from edge:"><LengthInput unit={unit} value={m.footer} min={0} max={1584} onChange={v => v !== null && setM({ ...m, footer: v })} /></Field></div>
      </fieldset>
      <fieldset className="box"><legend>Page</legend><div className="grid2">
        <Field label="Vertical alignment:"><select value={vAlign} onChange={e => setVAlign(e.target.value as SectionAttrs['vAlign'])}><option value="top">Top</option><option value="center">Center</option><option value="both">Justified</option><option value="bottom">Bottom</option></select></Field>
        <Field label="Number format:"><select value={numFormat} onChange={e => setNumFormat(e.target.value as SectionAttrs['pageNumberFormat'])}><option value="decimal">1, 2, 3, …</option><option value="lowerRoman">i, ii, iii, …</option><option value="upperRoman">I, II, III, …</option><option value="lowerLetter">a, b, c, …</option><option value="upperLetter">A, B, C, …</option></select></Field>
        <Field label="Start page numbering at:"><input type="number" min={0} placeholder="Continue" value={numStart ?? ''} onChange={e => setNumStart(e.target.value === '' ? null : Math.max(0, Number(e.target.value)))} /></Field>
      </div></fieldset>
      <fieldset className="box"><legend>Columns</legend><div className="grid2">
        <Field label="Number of columns:"><input type="number" min={1} max={12} value={colCount} onChange={e => setColCount(Math.max(1, Math.min(12, Math.round(Number(e.target.value)) || 1)))} /></Field>
        <Field label="Spacing:"><LengthInput unit={unit} value={colSpace} min={0} max={720} onChange={v => v !== null && setColSpace(v)} /></Field>
      </div>{sec.columns.equalWidth === false && !columnsChanged && <div className="muted small">Unequal column widths are kept; use Layout › Columns › More Columns… to edit them.</div>}</fieldset>
      <div className="row gap" style={{ alignItems: 'center' }}>
        <button type="button" className="btn" onClick={() => setLnOpen(true)}>Line Numbers…</button>
        <span className="muted small">{lineNumbers ? `On · ${{ continuous: 'Continuous', newPage: 'Restart each page', newSection: 'Restart each section', none: '' }[lineNumberMode(lineNumbers)]} · start ${lineNumbers.start}, count by ${lineNumbers.countBy}` : 'Off'}</span>
      </div>
      {lnPresence.mounted && <DialogClosingContext.Provider value={lnPresence.closing || parentClosing}><LineNumbersDialog initial={lineNumbers} onDone={setLineNumbers} onClose={() => setLnOpen(false)} /></DialogClosingContext.Provider>}
    </>}
    <div className="row gap" style={{ alignItems: 'flex-end' }}>
      <Field label="Apply to:"><select value={scope} onChange={e => setScope(e.target.value as 'section' | 'from_here' | 'all')}><option value="section">This section</option><option value="from_here">This point forward</option><option value="all">Whole document</option></select></Field>
      <span className="flex" />
      <div className="page-preview" style={{ width: w * scale, height: h * scale }} aria-label="Preview"><div style={{ position: 'absolute', left: (m.left + m.gutter) * scale, right: m.right * scale, top: m.top * scale, bottom: m.bottom * scale }} className="page-preview-text" /></div>
    </div>
  </Modal>
}

// ---------------------------------------------------------------------------
// Properties
// ---------------------------------------------------------------------------
export function PropertiesDialog(): JSX.Element {
  const meta = docAttrs(docState().doc).metadata
  const [v, setV] = useState({ title: meta.title, subject: meta.subject, author: meta.author, keywords: meta.keywords, description: meta.description })
  const stats = documentStats(docState().doc)
  const layout = useDoc.getState().layout
  const fmt = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString() }
  return <Modal title={`${documentTitle()} Properties`} width={460} onOk={() => exec(core.setMetadata(v))}>
    {(['title', 'subject', 'author', 'keywords'] as const).map(k => <Field key={k} label={`${k[0].toUpperCase()}${k.slice(1)}:`}><input value={v[k]} onChange={e => setV({ ...v, [k]: e.target.value })} /></Field>)}
    <Field label="Comments:"><textarea className="dlg-textarea" rows={3} value={v.description} onChange={e => setV({ ...v, description: e.target.value })} /></Field>
    <dl className="stats-list">
      <dt>Created</dt><dd>{fmt(meta.created)}</dd><dt>Modified</dt><dd>{fmt(meta.modified)}</dd><dt>Last modified by</dt><dd>{meta.lastModifiedBy || '—'}</dd><dt>Revision</dt><dd>{meta.revision}</dd>
      <dt>Pages</dt><dd>{layout?.pageCount ?? 1}</dd><dt>Words</dt><dd>{stats.words.toLocaleString()}</dd><dt>Characters</dt><dd>{stats.characters.toLocaleString()}</dd><dt>Paragraphs</dt><dd>{stats.paragraphs.toLocaleString()}</dd>
    </dl>
  </Modal>
}

// ---------------------------------------------------------------------------
// Watermark
// ---------------------------------------------------------------------------
export function WatermarkDialog(): JSX.Element {
  const cur = (docAttrs(docState().doc).settings as { watermark?: Watermark | null }).watermark
  const [kind, setKind] = useState<'none' | 'text'>(cur ? 'text' : 'text')
  const [w, setW] = useState<Watermark>(cur ?? { text: 'DRAFT', color: '#c0c0c0', layout: 'diagonal', opacity: 0.5, font: 'Calibri' })
  const fonts = useFonts(s => s.fonts)
  return <Modal title="Printed Watermark" width={420} onOk={() => exec(core.setSettings({ watermark: kind === 'none' || !w.text.trim() ? null : { ...w, text: w.text.trim() } }))}>
    <label className="check block"><input type="radio" name="wm" checked={kind === 'none'} onChange={() => setKind('none')} />No watermark</label>
    <label className="check block"><input type="radio" name="wm" checked={kind === 'text'} onChange={() => setKind('text')} />Text watermark</label>
    <fieldset className="box" disabled={kind === 'none'}><div className="grid2">
      <Field label="Text:"><input list="wm-texts" value={w.text} onChange={e => setW({ ...w, text: e.target.value })} /><datalist id="wm-texts">{['ASAP', 'CONFIDENTIAL', 'COPY', 'DO NOT COPY', 'DRAFT', 'ORIGINAL', 'PERSONAL', 'SAMPLE', 'TOP SECRET', 'URGENT'].map(t => <option key={t} value={t} />)}</datalist></Field>
      <Field label="Font:"><select value={w.font} onChange={e => setW({ ...w, font: e.target.value })}>{[...new Set([w.font, ...fonts])].map(f => <option key={f} value={f}>{f}</option>)}</select></Field>
      <Field label="Color:"><ColorInput value={w.color} onChange={c => setW({ ...w, color: c ?? '#c0c0c0' })} /></Field>
      <Field label="Transparency:"><input type="range" min={0.1} max={1} step={0.05} value={w.opacity} onChange={e => setW({ ...w, opacity: Number(e.target.value) })} aria-label="Opacity" /></Field>
    </div>
      <div className="row gap"><label className="check"><input type="radio" name="wml" checked={w.layout === 'diagonal'} onChange={() => setW({ ...w, layout: 'diagonal' })} />Diagonal</label><label className="check"><input type="radio" name="wml" checked={w.layout === 'horizontal'} onChange={() => setW({ ...w, layout: 'horizontal' })} />Horizontal</label></div>
    </fieldset>
    <div className="wm-preview"><span style={{ color: w.color, opacity: w.opacity, transform: w.layout === 'diagonal' ? 'rotate(-35deg)' : undefined, fontFamily: `"${w.font}"` }}>{kind === 'none' ? '' : w.text}</span></div>
  </Modal>
}

// ---------------------------------------------------------------------------
// Zoom
// ---------------------------------------------------------------------------
export function ZoomDialog(): JSX.Element {
  const [pct, setPct] = useState(String(Math.round(useEditorView.getState().zoom * 100)))
  const z = parseZoom(pct)
  const choose = (v: number) => setPct(String(Math.round(v * 100)))
  return <Modal title="Zoom" width={340} okDisabled={z === null} onOk={() => { if (z) useEditorView.getState().set({ zoom: z }) }}>
    <fieldset className="box"><legend>Zoom to</legend><div className="grid2">
      {[2, 1, 0.75].map(v => <label key={v} className="check"><input type="radio" name="zoom" checked={z === v} onChange={() => choose(v)} />{v * 100}%</label>)}
      <label className="check"><input type="radio" name="zoom" onChange={() => choose(fitZoom('width'))} />Page width</label>
      <label className="check"><input type="radio" name="zoom" onChange={() => choose(fitZoom('page'))} />Whole page</label>
    </div></fieldset>
    <Field label="Percent:" inline><input value={pct} aria-invalid={z === null} onChange={e => setPct(e.target.value)} style={{ width: 70 }} /><span className="muted small">10% – 500%</span></Field>
  </Modal>
}

// ---------------------------------------------------------------------------
// Word Count
// ---------------------------------------------------------------------------
export function WordCountDialog(): JSX.Element {
  const state = docState()
  const [notes, setNotes] = useState(true)
  const sel = !state.selection.empty
  const english = isEnglish(docAttrs(state.doc).settings.language)
  const stats = useMemo(() => textStatistics(sel ? state.doc.cut(state.selection.from, state.selection.to) : state.doc, { includeNotes: notes, includeTextBoxes: notes, english }), [notes])
  const layout = useDoc.getState().layout
  const row = (label: string, value: string, title?: string) => <tr title={title}><td>{label}</td><td className="num">{value}</td></tr>
  return <Modal title="Word Count" width={360}>
    <div className="muted small">{sel ? 'Statistics for the selection:' : 'Statistics:'}</div>
    <table className="dlg-table"><tbody>
      {!sel && row('Pages', (layout?.pageCount ?? 1).toLocaleString())}
      {row('Words', stats.words.toLocaleString())}
      {row('Characters (no spaces)', stats.charactersNoSpaces.toLocaleString())}
      {row('Characters (with spaces)', stats.characters.toLocaleString())}
      {row('Paragraphs', stats.paragraphs.toLocaleString())}
      {row('Sentences', stats.sentences.toLocaleString())}
      {row('Words per sentence', stats.wordsPerSentence.toLocaleString())}
      {row('Reading time', formatDuration(stats.readingMinutes), '238 words a minute')}
      {row('Speaking time', formatDuration(stats.speakingMinutes), '140 words a minute')}
      {stats.readingEase !== null && row('Flesch Reading Ease', stats.readingEase.toLocaleString(), 'Out of 100. Higher is easier; 60 to 70 suits most readers.')}
      {stats.gradeLevel !== null && row('Flesch-Kincaid Grade Level', stats.gradeLevel.toLocaleString(), 'US school grade needed to understand the text.')}
    </tbody></table>
    <label className="check"><input type="checkbox" checked={notes} onChange={e => setNotes(e.target.checked)} />Include text boxes, footnotes and endnotes</label>
  </Modal>
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------
export function SettingsForm({ onChange }: { onChange?: () => void }): JSX.Element {
  const s = useSettings()
  const update = (p: Parameters<typeof s.update>[0]) => { s.update(p); if (p.userName !== undefined) core.setTrackChangesAuthor(p.userName || 'Author'); if (p.theme) applyTheme(p.theme); onChange?.() }
  return <div className="settings-form">
    <fieldset className="box"><legend>Personalize your copy of Mythra Quill</legend>
      <Field label="User name (comments and tracked changes):"><input value={s.userName} placeholder="Author" onChange={e => update({ userName: e.target.value })} /></Field>
      <Field label="Initials:"><input value={s.initials} placeholder={initialsOf(s.userName) || 'A'} maxLength={6} onChange={e => update({ initials: e.target.value })} /></Field>
    </fieldset>
    <fieldset className="box"><legend>Appearance</legend>
      <Field label="Office theme:"><select value={s.theme} onChange={e => update({ theme: e.target.value as Theme })}><option value="light">Light</option><option value="dark">Dark</option><option value="system">Use system setting</option></select></Field>
      <Field label="Show measurements in units of:"><select value={s.unit} onChange={e => update({ unit: e.target.value as Unit as 'in' })}><option value="in">Inches</option><option value="cm">Centimeters</option><option value="mm">Millimeters</option><option value="pt">Points</option></select></Field>
    </fieldset>
    <fieldset className="box"><legend>Writing</legend>
      <Field label="Corrections, spelling, grammar and style:"><button type="button" className="btn" onClick={() => { onChange?.(); useUi.getState().set({ backstage: null }); useUi.getState().openDialog({ type: 'autoCorrect' }) }}>AutoCorrect and Proofing…</button></Field>
    </fieldset>
    <UpdatesBox />
  </div>
}
function UpdatesBox(): JSX.Element {
  const [version, setVersion] = useState('')
  const [checking, setChecking] = useState(false)
  useEffect(() => { let live = true; void window.api.app.version().then(v => { if (live) setVersion(v) }).catch(() => {}); return () => { live = false } }, [])
  const check = () => { setChecking(true); void window.api.app.checkForUpdates().catch(() => {}).finally(() => setChecking(false)) }
  return <fieldset className="box"><legend>Updates</legend>
    <Field label={version ? `Mythra Quill ${version}` : 'Mythra Quill'}><button type="button" className="btn" disabled={checking} onClick={check}>{checking ? 'Checking…' : 'Check for Updates'}</button></Field>
  </fieldset>
}
export function SettingsDialog(): JSX.Element {
  return <Modal title="Mythra Quill Options" width={440}><SettingsForm /></Modal>
}
