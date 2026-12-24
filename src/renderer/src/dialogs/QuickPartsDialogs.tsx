/** Save a selection as a Quick Part, and the organizer (preview, insert, edit, delete, export, import). */
import { useMemo, useRef, useState, type JSX, type KeyboardEvent } from 'react'
import { DOMSerializer } from 'prosemirror-model'
import { schema } from '@core/model/schema'
import { blockText, captureSelection, insertBuildingBlock, type BlockGallery, type BuildingBlock } from '@core/proofing/buildingBlocks'
import { docState, exec } from '@renderer/commands/focus'
import { allQuickParts, deleteQuickPart, exportQuickParts, importQuickParts, saveQuickPart, useQuickParts } from '@renderer/quickparts/store'
import { toast } from '@renderer/state/ui'
import { closeDialog, Field, Modal } from './Modal'

const GALLERIES: [BlockGallery, string][] = [['quickParts', 'Quick Parts'], ['autoText', 'AutoText']]
const message = (e: unknown): string => e instanceof Error ? e.message : String(e)

interface Details { name: string; category: string; description: string; gallery: BlockGallery }
function DetailFields({ value, onChange }: { value: Details; onChange: (d: Details) => void }): JSX.Element {
  const categories = [...new Set(['General', ...useQuickParts(s => s.own).map(b => b.category)])]
  const set = (p: Partial<Details>) => onChange({ ...value, ...p })
  return <>
    <Field label="Name:"><input value={value.name} maxLength={100} onChange={e => set({ name: e.target.value })} data-autofocus /></Field>
    <div className="grid2">
      <Field label="Gallery:"><select value={value.gallery} onChange={e => set({ gallery: e.target.value as BlockGallery })}>{GALLERIES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></Field>
      <Field label="Category:"><input value={value.category} list="qp-categories" onChange={e => set({ category: e.target.value })} /><datalist id="qp-categories">{categories.map(c => <option key={c} value={c} />)}</datalist></Field>
    </div>
    <Field label="Description:"><input value={value.description} onChange={e => set({ description: e.target.value })} /></Field>
  </>
}

export function SaveQuickPartDialog(): JSX.Element {
  const captured = useMemo(() => captureSelection(docState()), [])
  const [d, setD] = useState<Details>(() => ({ name: captured ? blockText(captured).trim().split(/\s+/).slice(0, 3).join(' ').slice(0, 40) : '', category: 'General', description: '', gallery: 'quickParts' }))
  const [error, setError] = useState<string | null>(null)
  const replaces = useQuickParts(s => s.own.some(b => b.name.toLowerCase() === d.name.trim().toLowerCase()))
  if (!captured) return <Modal title="Create New Building Block" width={360}><p>Select the text, picture or table to save first.</p></Modal>
  return <Modal title="Create New Building Block" width={420} okLabel={replaces ? 'Replace' : 'OK'} okDisabled={!d.name.trim()} onOk={() => {
    saveQuickPart({ ...d, ...captured }).then(b => { closeDialog(); toast(`Saved. Type “${b.name}” and press F3 to insert it.`) }).catch(e => setError(message(e)))
    return false
  }}>
    <DetailFields value={d} onChange={setD} />
    {replaces && <p className="small muted">You already have a “{d.name.trim()}”. It will be replaced.</p>}
    {error && <p className="small" role="alert">{error}</p>}
  </Modal>
}

function Preview({ block }: { block: BuildingBlock }): JSX.Element {
  const html = useMemo(() => {
    try {
      const nodes = block.content.map(json => schema.nodeFromJSON(json)), host = document.createElement('div')
      host.append(DOMSerializer.fromSchema(schema).serializeFragment((nodes[0].isInline ? schema.nodes.section.create(null, schema.nodes.paragraph.create(null, nodes)) : schema.nodes.section.create(null, nodes)).content))
      host.querySelectorAll('a').forEach(a => a.removeAttribute('href'))
      return host.innerHTML
    } catch { return '' }
  }, [block])
  return <div className="qp-preview" aria-label={`Preview of ${block.name}`} dangerouslySetInnerHTML={{ __html: html }} />
}

export function QuickPartsDialog(): JSX.Element {
  const own = useQuickParts(s => s.own)
  const blocks = useMemo(() => allQuickParts(own), [own])
  const [id, setId] = useState<string | null>(blocks[0]?.id ?? null)
  const [edit, setEdit] = useState<Details | null>(null)
  const [confirm, setConfirm] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const block = blocks.find(b => b.id === id) ?? null
  const choose = (b: BuildingBlock) => { setId(b.id); setEdit(null); setConfirm(false) }
  const arrow = (e: KeyboardEvent<HTMLElement>, i: number) => {
    const next = e.key === 'ArrowDown' ? i + 1 : e.key === 'ArrowUp' ? i - 1 : -1
    if (!blocks[next]) return
    e.preventDefault(); choose(blocks[next])
    e.currentTarget.closest('[role=listbox]')?.querySelectorAll<HTMLElement>('[role=option]')[next]?.focus()
  }
  const guard = (p: Promise<unknown>) => { p.catch(e => setNote(message(e))) }
  const download = () => {
    const url = URL.createObjectURL(new Blob([exportQuickParts(own)], { type: 'application/json' })), a = document.createElement('a')
    a.href = url; a.download = 'Quick Parts.json'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 10000)
  }
  return <Modal title="Building Blocks Organizer" width={640} className="qp-dialog" okLabel="Insert" okDisabled={!block || edit !== null} onOk={() => { if (block) exec(insertBuildingBlock(block)) }}
    footer={<><input ref={file} type="file" accept=".json,application/json" hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) guard(f.text().then(importQuickParts).then(n => setNote(`${n} ${n === 1 ? 'block' : 'blocks'} added.`))) }} /><button type="button" className="btn" onClick={() => file.current?.click()}>Import…</button><button type="button" className="btn left" disabled={!own.length} onClick={download}>Export…</button></>}>
    <div className="qp-layout">
      <div className="list-box qp-list" role="listbox" aria-label="Building blocks">{blocks.map((b, i) => <div key={b.id}>{b.category !== blocks[i - 1]?.category && <div className="list-heading">{b.category}</div>}<div role="option" aria-selected={b.id === id} tabIndex={b.id === id ? 0 : -1} data-autofocus={b.id === id || undefined} className={`list-item ${b.id === id ? 'active' : ''}`} onClick={() => choose(b)} onKeyDown={e => arrow(e, i)}><span className="flex">{b.name}</span><span className="muted small">{b.builtin ? 'Built-in' : b.gallery === 'autoText' ? 'AutoText' : ''}</span></div></div>)}</div>
      <div className="qp-detail">{block && (edit ? <div className="no-enter"><DetailFields value={edit} onChange={setEdit} /><div className="row gap"><button type="button" className="btn primary" disabled={!edit.name.trim()} onClick={() => guard(saveQuickPart({ ...block, ...edit }).then(() => setEdit(null)))}>Save</button><button type="button" className="btn" onClick={() => setEdit(null)}>Cancel</button></div></div> : <>
        <Preview block={block} />
        <p className="small muted">{block.description || 'No description'}</p>
        {!block.builtin && <div className="row gap"><button type="button" className="btn" onClick={() => setEdit({ name: block.name, category: block.category, description: block.description, gallery: block.gallery })}>Edit Properties…</button>
          <button type="button" className="btn danger" onClick={() => { if (!confirm) { setConfirm(true); return } guard(deleteQuickPart(block.id)); setConfirm(false); setId(null) }}>{confirm ? 'Delete for good?' : 'Delete'}</button></div>}
      </>)}</div>
    </div>
    <p className="small muted" role="status">{note ?? 'Saved on this computer. Type a name in the document and press F3 to insert it.'}</p>
  </Modal>
}
