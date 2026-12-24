/** File › New: the user's own templates, with thumbnails drawn from the files themselves. */
import { useEffect, useState, type JSX } from 'react'
import { FileLock2, FolderOpen, Trash2 } from 'lucide-react'
import type { Node as PMNode } from 'prosemirror-model'
import { toast } from '@renderer/state/ui'
import { DocPreview } from '@renderer/files/DocPreview'
import { messageOf, templateDoc } from '@renderer/files/actions'
import type { UserTemplate } from '../../../shared/files'

function Thumb({ t }: { t: UserTemplate }): JSX.Element {
  const [doc, setDoc] = useState<PMNode | null | undefined>(undefined)
  useEffect(() => { let live = true; void templateDoc(t).then(d => { if (live) setDoc(d) }); return () => { live = false } }, [t])
  return <div className="tpl-page tpl-real" aria-hidden="true">{doc ? <DocPreview doc={doc} width={144} firstPage /> : doc === null ? <FileLock2 size={28} /> : null}</div>
}
export function MyTemplates({ onOpen, onSave }: { onOpen(path: string): void; onSave(): void }): JSX.Element {
  const [list, setList] = useState<UserTemplate[] | null>(null), [asking, setAsking] = useState<string | null>(null)
  const files = window.api?.files
  const refresh = () => { files?.templates?.().then(setList, () => setList([])) }
  useEffect(refresh, [])
  const remove = (t: UserTemplate) => { if (asking !== t.path) { setAsking(t.path); return } setAsking(null); void files.removeTemplate(t.path).then(refresh, e => toast(messageOf(e))) }
  return <>
    <h3>My Templates</h3>
    {list && !list.length && <p className="muted">Save a document as a template to reuse its text, styles and page setup.</p>}
    {!!list?.length && <div className="tpl-grid">{list.map(t => <div key={t.path} className="tpl-own">
      <button type="button" className="tpl" title={`New document from “${t.name}”`} onClick={() => onOpen(t.path)}><Thumb t={t} /><span>{t.name}</span></button>
      <button type="button" className={`tpl-remove ${asking === t.path ? 'asking' : ''}`} aria-label={`Delete template ${t.name}`} title="Move this template to the Recycle Bin or Trash" onBlur={() => setAsking(null)} onClick={() => remove(t)}><Trash2 size={13} />{asking === t.path && 'Delete?'}</button>
    </div>)}</div>}
    <div className="row gap"><button type="button" className="btn" onClick={onSave}>Save Current Document as Template…</button>
      <button type="button" className="btn" onClick={() => { files?.openTemplatesFolder().catch(e => toast(messageOf(e))) }}><FolderOpen size={14} />Open Templates Folder</button></div>
  </>
}
