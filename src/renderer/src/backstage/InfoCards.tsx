/** File › Info cards for the document's file: password, inspection and earlier versions. */
import { useEffect, useMemo, useState, type JSX } from 'react'
import { FileSearch, History, Lock, LockOpen } from 'lucide-react'
import { inspectDocument } from '@core/commands'
import { useDoc } from '@renderer/state/doc'
import { useUi } from '@renderer/state/ui'
import { fileCommand } from '@renderer/util/native'
import { useFileInfo } from '@renderer/files/fileInfo'
import { VERSION_LABELS } from '@renderer/files/actions'
import type { VersionInfo } from '../../../shared/files'

const open = (id: string) => { useUi.getState().set({ backstage: null }); fileCommand(id) }
export function InfoCards(): JSX.Element {
  const doc = useDoc(s => s.state.doc), path = useDoc(s => s.filePath)
  const locked = useFileInfo(i => !!i.protection)
  const found = useMemo(() => inspectDocument(doc).filter(r => r.count), [doc])
  const [versions, setVersions] = useState<VersionInfo[]>([])
  useEffect(() => { let live = true; if (path) window.api?.files?.versions?.(path).then(v => { if (live) setVersions(v) }, () => {}); else setVersions([]); return () => { live = false } }, [path])
  return <>
    <section className={`bs-card ${locked ? 'bs-card-on' : ''}`}><h3>{locked ? <Lock size={15} /> : <LockOpen size={15} />}Protect Document</h3>
      <p>{locked ? 'A password is required to open this document.' : 'Anyone can open this document.'}</p>
      <div className="row gap"><button type="button" className="btn" onClick={() => open('file.encrypt')}>{locked ? 'Change or Remove Password…' : 'Encrypt with Password…'}</button></div>
    </section>
    <section className="bs-card"><h3><FileSearch size={15} />Inspect Document</h3>
      {found.length ? <><p>Before sharing, be aware that this document contains:</p><ul>{found.map(f => <li key={f.item}>{f.label}{f.detail && f.item !== 'properties' ? ` (${f.detail})` : ''}</li>)}</ul></> : <p>No comments, tracked changes, hidden text or personal details were found.</p>}
      <div className="row gap"><button type="button" className="btn" onClick={() => open('file.inspect')}>Inspect Document…</button></div>
    </section>
    <section className="bs-card"><h3><History size={15} />Version History</h3>
      {versions.length ? <ul>{versions.slice(0, 4).map(v => <li key={v.id}>{new Date(v.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })} · {VERSION_LABELS[v.kind]}</li>)}{versions.length > 4 && <li>{versions.length - 4} more</li>}</ul> : <p>{path ? 'Versions appear here each time you save.' : 'Save this document to start keeping versions.'}</p>}
      <div className="row gap"><button type="button" className="btn" disabled={!path} onClick={() => open('file.versionHistory')}>Version History…</button></div>
    </section>
  </>
}
