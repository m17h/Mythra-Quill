/** Recent and pinned documents: start screen and File > Open. */
import { useEffect, useState, type JSX } from 'react'
import { FileText, Pin, PinOff, X } from 'lucide-react'
import type { RecentDetail } from '../../../preload/workspace'
import { setPrefs, usePrefs } from '@renderer/state/prefs'
import { matchScore } from '@renderer/search/fuzzy'
import { friendlyDate } from './dates'
import './start.css'

const nameOf = (p: string): string => p.split(/[\\/]/).at(-1) ?? p
const folderOf = (p: string): string => p.slice(0, -nameOf(p).length - 1)

/** Pinned files first, then the rest, newest use first; filtered by a search. */
export function arrangeFiles(recent: RecentDetail[], pinned: string[], query = ''): { pinned: RecentDetail[]; recent: RecentDetail[] } {
  const known = new Map(recent.map(r => [r.path, r]))
  const ok = (r: RecentDetail): boolean => !query.trim() || matchScore(query, nameOf(r.path), folderOf(r.path)) > 0
  return { pinned: pinned.map(p => known.get(p) ?? { path: p, modified: null }).filter(ok), recent: recent.filter(r => !pinned.includes(r.path)).filter(ok) }
}

export function RecentFiles({ query = '', onOpen }: { query?: string; onOpen: (path: string) => void }): JSX.Element {
  const [files, setFiles] = useState<RecentDetail[] | null>(null)
  const pinned = usePrefs(s => s.pinned)
  const load = (): void => {
    const ws = window.api?.workspace
    if (!ws) { setFiles([]); return }
    void ws.recent().then(setFiles).catch(() => setFiles([]))
  }
  useEffect(load, [])
  if (!files) return <p className="muted">Loading…</p>
  const { pinned: top, recent } = arrangeFiles(files, pinned, query)
  const known = new Set(files.map(f => f.path))
  const row = (f: RecentDetail, isPinned: boolean): JSX.Element => {
    const gone = f.modified === null && known.has(f.path)
    return <div key={f.path} role="listitem" className={`recent-file ${gone ? 'gone' : ''}`}>
      <button type="button" className="recent-open" title={f.path} disabled={gone} onClick={() => onOpen(f.path)}><FileText size={18} /><span><strong>{nameOf(f.path)}</strong><small>{folderOf(f.path)}</small></span>
        <small>{gone ? 'Moved or deleted' : f.modified ? friendlyDate(f.modified) : ''}</small></button>
      <button type="button" className="icon-btn" aria-pressed={isPinned} aria-label={`${isPinned ? 'Unpin' : 'Pin'} ${nameOf(f.path)}`} title={isPinned ? 'Unpin' : 'Pin to the top of the list'} onClick={() => setPrefs({ pinned: isPinned ? pinned.filter(p => p !== f.path) : [...pinned, f.path] })}>{isPinned ? <PinOff size={14} /> : <Pin size={14} />}</button>
      <button type="button" className="icon-btn" aria-label={`Remove ${nameOf(f.path)} from the list`} title="Remove from the list" onClick={() => { setPrefs({ pinned: pinned.filter(p => p !== f.path) }); void window.api?.workspace?.removeRecent(f.path).then(load) }}><X size={14} /></button>
    </div>
  }
  if (!top.length && !recent.length) return <p className="muted">{query.trim() ? `No recent document matches “${query.trim()}”.` : 'You haven’t opened any files recently.'}</p>
  return <div className="recent-files">
    {top.length > 0 && <><h4>Pinned</h4><div role="list">{top.map(f => row(f, true))}</div></>}
    {recent.length > 0 && <>{top.length > 0 && <h4>Recent</h4>}<div role="list">{recent.map(f => row(f, false))}</div></>}
  </div>
}
