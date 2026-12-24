/** Version History: earlier copies of the open file, with a preview, Restore and Save a Copy. */
import { useEffect, useState, type JSX } from 'react'
import { Lock, Trash2 } from 'lucide-react'
import type { Node as PMNode } from 'prosemirror-model'
import { documentStats } from '@core/model/document'
import { useDoc } from '@renderer/state/doc'
import { toast } from '@renderer/state/ui'
import { DocPreview } from '@renderer/files/DocPreview'
import { messageOf, readVersion, restoreVersion, VERSION_LABELS } from '@renderer/files/actions'
import { fileInfo } from '@renderer/files/fileInfo'
import type { VersionInfo } from '../../../shared/files'
import { closeDialog, Modal } from './Modal'

type Loaded = { id: string; doc: PMNode; bytes: Uint8Array; format: string } | { id: string; error: string }
const dayOf = (at: number): string => {
  const d = new Date(at), today = new Date(), days = Math.round((new Date(today.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 86400000)
  return days === 0 ? 'Today' : days === 1 ? 'Yesterday' : d.toLocaleDateString([], { weekday: days < 7 ? 'long' : undefined, month: 'long', day: 'numeric', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' })
}
const sizeText = (n: number): string => n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`

export function VersionHistoryDialog(): JSX.Element {
  const path = useDoc.getState().filePath
  const [versions, setVersions] = useState<VersionInfo[] | null>(path ? null : [])
  const [selected, setSelected] = useState<string | null>(null), [loaded, setLoaded] = useState<Loaded | null>(null)
  const refresh = async () => { if (!path) return; const list = await window.api.files.versions(path); setVersions(list); setSelected(s => list.some(v => v.id === s) ? s : list[0]?.id ?? null) }
  useEffect(() => { refresh().catch(e => { setVersions([]); toast(messageOf(e)) }) }, [])
  useEffect(() => {
    if (!path || !selected) { setLoaded(null); return }
    let live = true
    readVersion(path, selected).then(v => { if (live) setLoaded(v ? { id: selected, ...v } : { id: selected, error: 'This version needs its password.' }) }, e => { if (live) setLoaded({ id: selected, error: messageOf(e) }) })
    return () => { live = false }
  }, [selected])
  const version = versions?.find(v => v.id === selected), ready = loaded && loaded.id === selected && 'doc' in loaded ? loaded : null, stats = ready && documentStats(ready.doc)
  const copy = () => {
    if (!ready || !path || !version) return
    const when = new Date(version.at), stamp = `${when.getFullYear()}-${String(when.getMonth() + 1).padStart(2, '0')}-${String(when.getDate()).padStart(2, '0')} ${String(when.getHours()).padStart(2, '0')}.${String(when.getMinutes()).padStart(2, '0')}`
    window.api.files.export(ready.format, ready.bytes, path.replace(/(\.[^.\\/]+)?$/, ` (${stamp}).${ready.format}`), fileInfo().protection).then(saved => { if (saved) toast(`Saved ${saved.split(/[\\/]/).at(-1)}`) }, e => toast(messageOf(e), 6000))
  }
  const remove = (id?: string) => { if (path) window.api.files.removeVersion(path, id).then(refresh).catch(e => toast(messageOf(e))) }
  const [clearing, setClearing] = useState(false)
  let day = ''
  return <Modal title="Version History" width={920} className="versions-dialog" okLabel="Restore" okDisabled={!ready} cancelLabel="Close" onOk={() => { if (ready && version) restoreVersion(ready.doc, version.at) }}
    footer={<>{!!versions?.length && <button type="button" className="btn danger" onClick={() => { if (clearing) { remove(); setClearing(false) } else setClearing(true) }}>{clearing ? 'Delete all versions?' : 'Delete All…'}</button>}
      <button type="button" className="btn" disabled={!ready} onClick={copy}>Save a Copy…</button></>}>
    {versions !== null && !versions.length ? <div className="versions-empty"><p>{path ? 'There are no earlier versions of this document yet.' : 'This document has not been saved yet.'}</p>
      <p className="muted">Mythra Quill keeps a version each time you save, and every ten minutes while you edit. They are stored only on this computer.</p></div>
      : <div className="versions">
        <div className="versions-list no-enter" role="listbox" aria-label="Versions">
          {versions?.map(v => {
            const label = dayOf(v.at), heading = label !== day; day = label
            return <div key={v.id}>{heading && <h4>{label}</h4>}
              <div className={`version ${v.id === selected ? 'active' : ''}`}>
                <button type="button" role="option" aria-selected={v.id === selected} onClick={() => setSelected(v.id)}><strong>{new Date(v.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}{v.protected && <Lock size={11} aria-label="Needs the password" />}</strong><small>{VERSION_LABELS[v.kind]} · {sizeText(v.size)}</small></button>
                <button type="button" className="icon-btn" aria-label="Delete this version" title="Delete this version" onClick={() => remove(v.id)}><Trash2 size={13} /></button>
              </div></div>
          })}
        </div>
        <div className="versions-preview">
          {ready ? <><DocPreview doc={ready.doc} width={600} /></> : <p className="muted" role="status">{loaded && loaded.id === selected && 'error' in loaded ? loaded.error : 'Loading…'}</p>}
        </div>
      </div>}
    {stats && <p className="muted small versions-stats">{stats.words.toLocaleString()} words · {stats.characters.toLocaleString()} characters. Restoring replaces the text in this window; you can undo it.</p>}
  </Modal>
}
