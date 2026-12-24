/** File tab backstage view: Info, New, Open, Save, Save As, Export, Print, Close, Options. */
import { useEffect, useMemo, useState, type JSX } from 'react'
import { ArrowLeft, BookOpen, FileDown, FileText, FilePlus, FolderOpen, Info, Printer, Save, SaveAll, Settings, X, FileCode, FileType2, Hash } from 'lucide-react'
import { docAttrs, documentStats } from '@core/model/document'
import { documentTitle, useDoc } from '@renderer/state/doc'
import { useUi, type BackstagePage, toast } from '@renderer/state/ui'
import { fileCommand } from '@renderer/util/native'
import { exec, focusEditor, focusEditorSoon } from '@renderer/commands/focus'
import * as core from '@core/commands'
import { isChecked, isEnabled, run } from '@renderer/commands/registry'
import { SettingsForm } from '@renderer/dialogs/DocumentDialogs'
import { TEMPLATES } from './templates'
import { InfoCards } from './InfoCards'
import { MyTemplates } from './MyTemplates'
import { useSettings } from '@renderer/state/settings'
import { setPrefs, usePrefs } from '@renderer/state/prefs'
import { MOTION, motionState, usePresentValue } from '@renderer/motion/presence'
import { useClosingSurface } from '@renderer/motion/surface'
import { RecentFiles } from '@renderer/start/RecentFiles'
import './backstage.css'

const close = () => { useUi.getState().set({ backstage: null }); focusEditorSoon() }
const file = (id: string, arg?: unknown) => { close(); fileCommand(id, arg) }

export async function newFromTemplate(id: string): Promise<void> {
  const t = TEMPLATES.find(x => x.id === id)
  if (!t) return
  const api = window.api?.app
  if (api && useDoc.getState().dirty && !await api.confirmReplace()) return
  if (!api && useDoc.getState().dirty && !window.confirm('Replace the current document? Unsaved changes will be lost.')) return
  useDoc.getState().setDocument(t.build(), null)
  close()
}

export function TemplatePreview({ id }: { id: string }): JSX.Element {
  const lines: Record<string, string[]> = { blank: [], letter: ['s', 's', 's', '', 'm', '', 'l', 'l', 'l', 'm'], report: ['T', 't', '', 'h', 'l', 'l', 'h', 'l', 'g'], resume: ['T', 's', 'h', 'l', 'l', 'h', 'm', 'l', 'h', 'l'], memo: ['T', 'm', 'm', 'm', 'r', 'l', 'l', 'l'] }
  return <div className="tpl-page" aria-hidden="true">{(lines[id] ?? []).map((k, i) => <i key={i} className={`tpl-${k || 'gap'}`} />)}</div>
}

function InfoPage(): JSX.Element {
  const doc = useDoc(s => s.state.doc)
  const path = useDoc(s => s.filePath)
  const layout = useDoc(s => s.layout)
  const meta = docAttrs(doc).metadata
  const stats = useMemo(() => documentStats(doc), [doc])
  const [title, setTitle] = useState(meta.title)
  const [author, setAuthor] = useState(meta.author)
  const save = () => { if (title !== meta.title || author !== meta.author) exec(core.setMetadata({ title, author }), false) }
  return <div className="bs-page">
    <h1>Info</h1>
    <div className="bs-path">{path ?? 'This document has not been saved yet.'}</div>
    <div className="bs-info-grid">
      <div className="bs-cards">
        <InfoCards />
        <section className="bs-card"><h3>Protect Document</h3><p>{docAttrs(doc).settings.protection ? 'Editing is restricted in this document.' : 'Control what changes people can make to this document.'}</p>
          <div className="row gap wrap">{[['review.markFinal', 'Mark as Final'], ['review.readOnlyRecommended', 'Always Open Read-Only']].map(([id, label]) => <button type="button" key={id} className="btn" aria-pressed={isChecked(id)} disabled={!isEnabled(id)} onClick={() => run(id)}>{isChecked(id) ? '✓ ' : ''}{label}</button>)}<button type="button" className="btn" onClick={() => { close(); useUi.getState().set({ rightPane: 'restrict' }) }}>Restrict Editing…</button></div>
        </section>
        <section className="bs-card"><h3>Document Settings</h3><div className="row gap"><button type="button" className="btn" onClick={() => { close(); run('layout.pageSetup') }}>Page Setup…</button><button type="button" className="btn" onClick={() => { close(); run('file.properties') }}>Advanced Properties…</button></div></section>
      </div>
      <aside className="bs-props">
        <h3>Properties</h3>
        <dl>
          <dt>Size</dt><dd>{stats.characters.toLocaleString()} characters</dd>
          <dt>Pages</dt><dd>{layout?.pageCount ?? 1}</dd><dt>Words</dt><dd>{stats.words.toLocaleString()}</dd>
          <dt>Title</dt><dd><input aria-label="Title" value={title} placeholder="Add a title" onChange={e => setTitle(e.target.value)} onBlur={save} /></dd>
          <dt>Author</dt><dd><input aria-label="Author" value={author} placeholder={useSettings.getState().userName || 'Add an author'} onChange={e => setAuthor(e.target.value)} onBlur={save} /></dd>
          <dt>Created</dt><dd>{new Date(meta.created).toLocaleString()}</dd><dt>Last Modified</dt><dd>{new Date(meta.modified).toLocaleString()}</dd>
        </dl>
      </aside>
    </div>
  </div>
}

function NewPage(): JSX.Element {
  return <div className="bs-page"><h1>New</h1>
    <div className="tpl-grid">
      <button type="button" className="tpl" onClick={() => file('file.new')}><TemplatePreview id="blank" /><span>Blank document</span></button>
      {TEMPLATES.map(t => <button type="button" key={t.id} className="tpl" title={t.description} onClick={() => void newFromTemplate(t.id).catch(e => toast(String(e)))}><TemplatePreview id={t.id} /><span>{t.name}</span><small>{t.description}</small></button>)}
    </div>
    <MyTemplates onOpen={p => file('file.open', p)} onSave={() => file('file.saveAsTemplate')} />
    <p className="muted small">Blank documents open in a new window. Templates replace the document in this window (you'll be asked to save changes first).</p>
  </div>
}

function OpenPage(): JSX.Element {
  return <div className="bs-page"><h1>Open</h1>
    <div className="row gap"><button type="button" className="bs-big" onClick={() => file('file.open')}><FolderOpen size={22} /><span>Browse…</span></button></div>
    <h3>Recent</h3>
    <div className="bs-recent">
      <RecentFiles onOpen={p => file('file.open', p)} />
    </div>
  </div>
}

function ExportPage(): JSX.Element {
  const items: [string, string, string, typeof FileDown][] = [['pdf', 'PDF', 'Preserves layout and formatting; widely shared and printed.', FileDown], ['docx', 'Word Document (.docx)', 'Save a copy for Microsoft Word and compatible apps.', FileType2], ['dotx', 'Word Template (.dotx)', 'A starting point for new documents, here and in Word.', FileType2], ['odt', 'OpenDocument Text (.odt)', 'For LibreOffice, OpenOffice and other office suites.', FileType2], ['rtf', 'Rich Text Format (.rtf)', 'Opens in almost any word processor, old or new.', FileType2], ['epub', 'EPUB Book (.epub)', 'For e-readers: a chapter for each Heading 1.', BookOpen], ['html', 'Web Page (.html)', 'Publish as a single web page.', FileCode], ['md', 'Markdown (.md)', 'Plain text with lightweight formatting.', Hash], ['txt', 'Plain Text (.txt)', 'Text only, without formatting.', FileText]]
  return <div className="bs-page"><h1>Export</h1>
    <div className="bs-export">{items.map(([fmt, label, desc, I]) => <button type="button" key={fmt} className="bs-export-item" onClick={() => fmt === 'pdf' ? file('file.exportPdf') : file('file.export', fmt)}><I size={26} /><span><strong>{label}</strong><small>{desc}</small></span></button>)}</div>
  </div>
}

function PrintPage(): JSX.Element {
  const layout = useDoc(s => s.layout)
  return <div className="bs-page"><h1>Print</h1>
    <div className="row gap"><button type="button" className="bs-big primary" onClick={() => file('file.print')}><Printer size={26} /><span>Print</span></button></div>
    <p className="muted">{layout?.pageCount ?? 1} page{(layout?.pageCount ?? 1) === 1 ? '' : 's'} · The system print dialog lets you choose the printer, copies and page range.</p>
    <div className="row gap"><button type="button" className="btn" onClick={() => { close(); run('layout.pageSetup') }}>Page Setup…</button><button type="button" className="btn" onClick={() => file('file.exportPdf')}>Save as PDF…</button></div>
  </div>
}

function Toggle(props: { label: string; hint: string; checked: boolean; onChange(v: boolean): void }): JSX.Element {
  return <label className="bs-option">
    <input type="checkbox" checked={props.checked} onChange={e => props.onChange(e.target.checked)} />
    <span><strong>{props.label}</strong><small>{props.hint}</small></span>
  </label>
}

function WritingOptions(): JSX.Element {
  const miniToolbar = useSettings(s => s.miniToolbar), claudeHint = useSettings(s => s.claudeHint)
  return <fieldset className="box bs-options"><legend>While you type</legend>
    <Toggle label="Show mini toolbar on selection" hint="Formatting and Claude appear above text you select with the mouse." checked={miniToolbar} onChange={v => useSettings.getState().update({ miniToolbar: v })} />
    <Toggle label="Suggest drafting with Claude on empty lines" hint="Shows a short reminder of the shortcut. Nothing is sent to Claude until you ask." checked={claudeHint} onChange={v => useSettings.getState().update({ claudeHint: v })} />
  </fieldset>
}

function OptionsPage(): JSX.Element {
  const reduceMotion = useSettings(s => s.reduceMotion)
  return <div className="bs-page"><h1>Options</h1>
    <SettingsForm />
    <fieldset className="box bs-options"><legend>Motion</legend>
      <Toggle label="Reduce animations" hint="Open and close menus, dialogs and panels instantly. Mythra Quill also follows your system's reduced-motion setting." checked={reduceMotion} onChange={v => useSettings.getState().update({ reduceMotion: v })} />
    </fieldset>
    <StartOptions />
    <WritingOptions />
  </div>
}

function StartOptions(): JSX.Element {
  const startScreen = usePrefs(s => s.startScreen)
  return <fieldset className="box bs-options"><legend>Start up and customize</legend>
    <Toggle label="Show the start screen" hint="Recent documents and templates when Mythra Quill starts without a file." checked={startScreen} onChange={v => setPrefs({ startScreen: v })} />
    <div className="row gap"><button type="button" className="btn" onClick={() => run('app.customizeKeyboard')}>Keyboard Shortcuts…</button><button type="button" className="btn" onClick={() => run('app.customizeToolbar')}>Quick Access Toolbar…</button></div>
  </fieldset>
}

const NAV: [BackstagePage | 'save' | 'saveAs' | 'close', string, typeof Info][] = [['info', 'Info', Info], ['new', 'New', FilePlus], ['open', 'Open', FolderOpen], ['save', 'Save', Save], ['saveAs', 'Save As', SaveAll], ['export', 'Export', FileDown], ['print', 'Print', Printer], ['close', 'Close', X]]

export function Backstage(): JSX.Element | null {
  const current = useUi(s => s.backstage)
  // Stays on screen while the rail slides out and the page fades (backstage.css).
  const { value: page, closing } = usePresentValue(current, MOTION.base)
  // Inert while closing; focus that was inside goes back to where it came from (else the document).
  const surface = useClosingSurface<HTMLDivElement>(!!current, closing, focusEditor)
  const title = useDoc(s => documentTitle(s))
  useEffect(() => {
    if (!current) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !useUi.getState().dialog) { e.preventDefault(); close() } }
    window.addEventListener('keydown', onKey)
    requestAnimationFrame(() => (document.querySelector('.bs-nav button.active') as HTMLElement | null)?.focus({ preventScroll: true }))
    return () => window.removeEventListener('keydown', onKey)
  }, [current])
  if (!page) return null
  return <div {...surface} className="backstage" data-state={motionState(closing)} role="dialog" aria-modal="true" aria-label={`File — ${title}`}>
    <nav className="bs-nav">
      <button type="button" className="bs-back" aria-label="Back to document" onClick={close}><ArrowLeft size={18} /></button>
      {NAV.map(([id, label, I]) => <button type="button" key={id} className={page === id ? 'active' : ''} aria-current={page === id ? 'page' : undefined}
        onClick={() => { if (id === 'save') file('file.save'); else if (id === 'saveAs') file('file.saveAs'); else if (id === 'close') file('file.close'); else useUi.getState().set({ backstage: id }) }}><I size={16} />{label}</button>)}
      <span className="flex" />
      <button type="button" className={page === 'settings' ? 'active' : ''} onClick={() => useUi.getState().set({ backstage: 'settings' })}><Settings size={16} />Options</button>
    </nav>
    <main className="bs-main">
      <div className="bs-page-wrap" key={page}>
        {page === 'info' && <InfoPage />}
        {page === 'new' && <NewPage />}
        {page === 'open' && <OpenPage />}
        {page === 'export' && <ExportPage />}
        {page === 'print' && <PrintPage />}
        {page === 'settings' && <OptionsPage />}
      </div>
    </main>
  </div>
}
