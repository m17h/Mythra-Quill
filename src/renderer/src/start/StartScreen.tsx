/** First thing in a window opened without a document: new from a template, pinned and recent files. */
import { useEffect, useRef, useState, type JSX } from 'react'
import { FolderOpen, Search } from 'lucide-react'
import { TEMPLATES } from '@renderer/backstage/templates'
import { newFromTemplate, TemplatePreview } from '@renderer/backstage/Backstage'
import { focusEditorSoon } from '@renderer/commands/focus'
import { fileCommand } from '@renderer/util/native'
import { setPrefs, usePrefs } from '@renderer/state/prefs'
import { useDoc } from '@renderer/state/doc'
import { toast } from '@renderer/state/ui'
import { openCommandSearch } from '@renderer/search/store'
import { RecentFiles } from './RecentFiles'
import './start.css'

export function StartScreen({ onClose }: { onClose: () => void }): JSX.Element {
  const [query, setQuery] = useState('')
  const show = usePrefs(s => s.startScreen)
  const root = useRef<HTMLDivElement>(null)
  const close = (): void => { onClose(); focusEditorSoon() }
  useEffect(() => {
    root.current?.querySelector<HTMLElement>('.start-tpl')?.focus({ preventScroll: true })
    // Opening a file (from here, the menu or by dropping it on the window) leaves the start screen.
    return useDoc.subscribe((s, p) => { if (s.generation !== p.generation) close() })
  }, [])
  const hour = new Date().getHours()
  return <div ref={root} className="start-screen" role="dialog" aria-modal="true" aria-label="Start"
    onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (query) setQuery(''); else close() } else if (e.altKey && e.key.toLowerCase() === 'q') { e.preventDefault(); close(); openCommandSearch() } }}>
    <div className="start-inner">
      <h1>{hour < 5 ? 'Hello' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'}</h1>
      <section aria-label="New document">
        <div className="start-tpls">
          <button type="button" className="start-tpl" onClick={close}><TemplatePreview id="blank" /><span>Blank document</span></button>
          {TEMPLATES.map(t => <button type="button" key={t.id} className="start-tpl" title={t.description} onClick={() => void newFromTemplate(t.id).catch(e => toast(String(e)))}><TemplatePreview id={t.id} /><span>{t.name}</span></button>)}
        </div>
      </section>
      <section aria-label="Recent documents" className="start-recent">
        <div className="start-recent-head"><h2>Recent</h2>
          <label className="start-search"><Search size={14} /><input value={query} placeholder="Search recent documents" aria-label="Search recent documents" onChange={e => setQuery(e.target.value)} /></label>
          <button type="button" className="btn" onClick={() => fileCommand('file.open')}><FolderOpen size={14} />Open…</button></div>
        <RecentFiles query={query} onOpen={path => fileCommand('file.open', path)} />
      </section>
      <label className="check start-option"><input type="checkbox" checked={show} onChange={e => setPrefs({ startScreen: e.target.checked })} />Show this screen when Mythra Quill starts</label>
    </div>
  </div>
}
