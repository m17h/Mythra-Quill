/** Create/Edit Source, Source Manager and the citation editor. */
import { useMemo, useRef, useState, type JSX, type MouseEvent } from 'react'
import * as core from '@core/commands'
import type { BibSource } from '@core/model/schema'
import { docAttrs } from '@core/model/document'
import { createBibliography } from '@core/refs/engine'
import { PERSON_FIELDS } from '@core/refs/sources'
import type { Run } from '@core/refs/text'
import { useDoc } from '@renderer/state/doc'
import { toast } from '@renderer/state/ui'
import { docState, exec } from '@renderer/commands/focus'
import { changeCitation, currentCitation, documentSources, insertCitationCode } from '@renderer/commands/actions/references'
import { inMaster, masterSources, removeFromMaster, saveToMaster, setMasterSources } from '@renderer/state/masterSources'
import { Field, Modal } from '../Modal'

const message = (e: unknown) => e instanceof Error ? e.message : String(e)
const sameTag = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
export const RunText = ({ runs }: { runs: readonly Run[] }): JSX.Element => <>{runs.map((r, i) => r.italic || r.bold ? <span key={i} style={{ fontStyle: r.italic ? 'italic' : undefined, fontWeight: r.bold ? 600 : undefined }}>{r.text}</span> : r.text)}</>

// ---------------------------------------------------------------------------
interface Draft { type: string; people: string; corporate: boolean; title: string; year: string; fields: Record<string, string>; tag: string }
const draftOf = (s?: BibSource): Draft => ({ type: s?.type ?? 'Book', people: s ? s.corporateAuthor || core.formatPeople(s.authors) : '', corporate: Boolean(s?.corporateAuthor), title: s?.title ?? '', year: s?.year ?? '', fields: { ...s?.fields }, tag: s?.tag ?? '' })
const sourceOf = (d: Draft, taken: string[]): BibSource => core.normalizeSource({
  type: d.type, authors: d.corporate ? [] : core.parsePeople(d.people), ...(d.corporate && d.people.trim() ? { corporateAuthor: d.people.trim() } : {}),
  title: d.title.trim(), year: d.year.trim(), fields: Object.fromEntries(Object.entries(d.fields).filter(([, v]) => v.trim()).map(([k, v]) => [k, v.trim()])), ...(d.tag.trim() ? { tag: d.tag.trim() } : {})
}, taken)

/** Word's Create Source / Edit Source form. `taken`: tags of the other sources in the same list; `offer`: checkbox for saving to the other list too. */
export function SourceForm(props: { source?: BibSource; taken: string[]; offer?: string | null; onSave: (s: BibSource, also: boolean) => void; onClose?: () => void }): JSX.Element {
  const [d, setD] = useState(() => draftOf(props.source))
  const [all, setAll] = useState(false)
  const [also, setAlso] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const def = core.sourceType(d.type)
  const set = (patch: Partial<Draft>) => setD(x => ({ ...x, ...patch }))
  // Filled-in fields never hide, whatever the type.
  const known = new Set([...def.fields, ...def.more].map(f => f.name))
  const extra = Object.keys(d.fields).filter(k => d.fields[k] && !known.has(k) && k !== 'Guid' && k !== 'LCID' && k !== 'RefOrder')
  const shown = [...def.fields, ...def.more.filter(f => all || d.fields[f.name]), ...extra.map(name => ({ name, label: name.replace(/([a-z])([A-Z])/g, '$1 $2'), hint: undefined }))]
  const auto = useMemo(() => { try { return sourceOf({ ...d, tag: '' }, props.taken).tag } catch { return '' } }, [d, props.taken])
  const save = (): boolean => {
    try {
      const s = sourceOf(d, props.taken)
      if (props.taken.some(t => sameTag(t, s.tag))) throw new Error(`The tag "${s.tag}" is already used by another source.`)
      props.onSave(s, also && Boolean(props.offer))
      return true
    } catch (e) { setError(message(e)); return false }
  }
  const empty = !d.title.trim() && !d.people.trim()
  return <Modal title={props.source ? 'Edit Source' : 'Create Source'} width={560} onOk={save} okDisabled={empty && !props.source} onClose={props.onClose}>
    <div className="source-form">
      <Field label="Type of source:" inline><select value={d.type} data-autofocus onChange={e => set({ type: e.target.value })}>{core.SOURCE_TYPES.map(t => <option key={t.type} value={t.type}>{t.label}</option>)}</select></Field>
      <Field label={d.corporate ? `Corporate ${def.authorLabel.toLowerCase()}:` : `${def.authorLabel}:`} inline><input value={d.people} placeholder={d.corporate ? 'World Health Organization' : 'Last, First; Last, First'} onChange={e => set({ people: e.target.value })} /></Field>
      <label className="check source-corporate"><input type="checkbox" checked={d.corporate} onChange={e => set({ corporate: e.target.checked })} />Corporate {def.authorLabel.toLowerCase()} (an organization)</label>
      <Field label="Title:" inline><input value={d.title} onChange={e => set({ title: e.target.value })} /></Field>
      <Field label="Year:" inline><input value={d.year} placeholder="2024" onChange={e => set({ year: e.target.value })} /></Field>
      {shown.map(f => <Field key={f.name} label={`${f.label}:`} inline><input value={d.fields[f.name] ?? ''} placeholder={f.hint ?? (PERSON_FIELDS.has(f.name) ? 'Last, First; Last, First' : undefined)} onChange={e => set({ fields: { ...d.fields, [f.name]: e.target.value } })} /></Field>)}
      <Field label="Tag name:" inline><input value={d.tag} placeholder={auto} onChange={e => set({ tag: e.target.value.replace(/[\s"\\]/g, '') })} /></Field>
    </div>
    <div className="row gap wrap">
      <label className="check"><input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)} />Show all bibliography fields</label>
      {props.offer && <label className="check"><input type="checkbox" checked={also} onChange={e => setAlso(e.target.checked)} />{props.offer}</label>}
    </div>
    {error && <div className="error-text small" role="alert">{error}</div>}
  </Modal>
}

const masterOffer = (s?: BibSource) => !s ? 'Also add to the master list' : inMaster(s.tag) ? 'Also update the master list' : null
/** Add New Source / Edit Source from the ribbon or a citation's menu. */
export function SourceDialog({ tag, insert }: { tag?: string; insert?: boolean }): JSX.Element {
  const sources = documentSources(), source = tag ? sources.find(s => sameTag(s.tag, tag)) : undefined
  return <SourceForm source={source} taken={sources.filter(s => s !== source).map(s => s.tag)} offer={masterOffer(source)} onSave={(s, master) => {
    if (source) exec(core.saveSource(s, source.tag))
    else if (insert) insertCitationCode({ items: [{ tag: s.tag }] }, [s])
    else exec(core.saveSource(s))
    if (master) saveToMaster([s], source?.tag)
  }} />
}

// ---------------------------------------------------------------------------
type Sort = 'author' | 'title' | 'year' | 'tag'
const SORTS: [Sort, string][] = [['author', 'Author'], ['title', 'Title'], ['year', 'Year'], ['tag', 'Tag']]
const sortKey = (s: BibSource, by: Sort) => by === 'author' ? core.sourceAuthorText(s) || s.title : by === 'title' ? s.title : by === 'year' ? s.year ?? '' : s.tag
const arrange = (list: BibSource[], query: string, by: Sort) => list.filter(s => core.matchesSource(s, query)).sort((a, b) => sortKey(a, by).localeCompare(sortKey(b, by), undefined, { numeric: true, sensitivity: 'base' }) || a.tag.localeCompare(b.tag))

function SourceList(props: { title: string; sources: BibSource[]; selected: string[]; cited?: Set<string>; onSelect: (tags: string[]) => void; onOpen: () => void }): JSX.Element {
  const anchor = useRef<number>(0)
  const pick = (e: MouseEvent, i: number) => {
    const tag = props.sources[i].tag
    if (e.shiftKey) { const [a, b] = [Math.min(anchor.current, i), Math.max(anchor.current, i)]; props.onSelect(props.sources.slice(a, b + 1).map(s => s.tag)); return }
    anchor.current = i
    props.onSelect(e.ctrlKey || e.metaKey ? props.selected.includes(tag) ? props.selected.filter(t => t !== tag) : [...props.selected, tag] : [tag])
  }
  return <div className="source-list">
    <div className="field-label">{props.title}</div>
    <div className="list-box no-enter" role="listbox" aria-multiselectable aria-label={props.title} tabIndex={0} onKeyDown={e => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
      e.preventDefault()
      const at = props.sources.findIndex(s => s.tag === props.selected.at(-1)), next = Math.max(0, Math.min(props.sources.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))
      if (props.sources[next]) { anchor.current = next; props.onSelect([props.sources[next].tag]) }
    }}>
      {props.sources.map((s, i) => <div key={s.tag} role="option" aria-selected={props.selected.includes(s.tag)} className={`list-item ${props.selected.includes(s.tag) ? 'active' : ''}`} title={core.sourceLabel(s)} onClick={e => pick(e, i)} onDoubleClick={props.onOpen}>
        {props.cited && <span className="source-mark" title={core.isPlaceholder(s) ? 'Placeholder: no details yet' : props.cited.has(s.tag.toLowerCase()) ? 'Cited in this document' : undefined}>{core.isPlaceholder(s) ? '?' : props.cited.has(s.tag.toLowerCase()) ? '✓' : ''}</span>}
        <span className="source-name">{core.sourceLabel(s)}</span>
      </div>)}
      {!props.sources.length && <div className="list-item muted">(no sources)</div>}
    </div>
  </div>
}

export function ManageSourcesDialog(): JSX.Element {
  const doc = useDoc(s => s.state.doc)
  const settings = useMemo(() => docAttrs(doc).settings, [doc])
  const { style, sources: current } = core.bibliographyOf(settings)
  const cited = useMemo(() => new Set(core.citedTags(docState().doc).map(t => t.toLowerCase())), [settings])
  const [master, setMasterState] = useState(masterSources)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<Sort>('author')
  const [side, setSide] = useState<'master' | 'doc'>('doc')
  const [sel, setSel] = useState<string[]>([])
  const [form, setForm] = useState<{ source?: BibSource; side: 'master' | 'doc' } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const lists = { master: arrange(master, query, sort), doc: arrange(current, query, sort) }
  const chosen = lists[side].filter(s => sel.includes(s.tag))
  const attempt = (f: () => void) => { setError(null); setNote(null); try { f() } catch (e) { setError(message(e)) } }
  const storeMaster = (ok: boolean) => { if (!ok) throw new Error('The master list could not be saved on this computer.'); setMasterState(masterSources()) }
  const copy = () => attempt(() => {
    if (side === 'master') exec(core.addSources(chosen, true), false); else storeMaster(saveToMaster(chosen))
    setNote(`${chosen.length === 1 ? 'Source' : `${chosen.length} sources`} copied to the ${side === 'master' ? 'current list' : 'master list'}.`)
  })
  const remove = () => attempt(() => { const tags = chosen.map(s => s.tag); if (side === 'master') storeMaster(removeFromMaster(tags)); else exec(core.deleteSources(tags), false); setSel([]) })
  const edit = () => { if (chosen.length === 1) setForm({ source: chosen[0], side }) }
  const save = (s: BibSource, also: boolean) => attempt(() => {
    const old = form!.source?.tag
    if (form!.side === 'doc') { exec(core.saveSource(s, old), false); if (also) storeMaster(saveToMaster([s], old)) }
    else {
      storeMaster(saveToMaster([s], old))
      if (also) exec(core.saveSource(s, old), false)
    }
    setSide(form!.side); setSel([s.tag])
  })
  const importFile = (to: 'master' | 'doc') => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.bib,.bibtex,.ris,.txt'
    input.onchange = async () => {
      const file = input.files?.[0]
      if (!file) return
      try {
        const [text, bib, ris] = await Promise.all([file.text(), import('@core/refs/bibtex'), import('@core/refs/ris')])
        const have = to === 'master' ? masterSources() : documentSources()
        const read = ris.looksLikeRis(text) ? ris.sourcesFromRis(text) : bib.sourcesFromBibtex(text)
        if (!read.length) throw new Error('No sources were found in that file. Quill reads BibTeX (.bib) and RIS (.ris) files.')
        const fresh = read.filter(s => !have.some(h => sameTag(h.tag, s.tag) && h.title === s.title))
        attempt(() => {
          if (to === 'doc') { if (fresh.length) exec(core.addSources(fresh), false) }
          else { const list = [...have]; for (const s of fresh) list.push(core.normalizeSource({ ...s, tag: core.uniqueTag(s.tag, list.map(x => x.tag)) }, list.map(x => x.tag))); storeMaster(setMasterSources(list)) }
          const skipped = read.length - fresh.length
          setNote(`${fresh.length} source${fresh.length === 1 ? '' : 's'} imported${skipped ? `, ${skipped} already in the list` : ''}.`)
        })
      } catch (e) { setNote(null); setError(message(e)) }
    }
    input.click()
  }
  const exportFile = async (from: 'master' | 'doc', kind: 'bib' | 'ris') => {
    const pool = from === 'master' ? master : current, list = side === from && chosen.length > 1 ? chosen : pool
    try {
      const text = kind === 'bib' ? (await import('@core/refs/bibtex')).sourcesToBibtex(list) : (await import('@core/refs/ris')).sourcesToRis(list)
      const path = await window.api.files.export(kind, text, 'Sources')
      if (path) toast(`Exported ${list.length} source${list.length === 1 ? '' : 's'}.`)
    } catch (e) { setError(message(e)) }
  }
  const FileRow = ({ on }: { on: 'master' | 'doc' }) => <div className="row gap">
    <button type="button" className="btn small-btn" onClick={() => importFile(on)}>Import…</button>
    <select className="source-export" aria-label={`Export ${on === 'master' ? 'master list' : 'current list'}`} value="" disabled={!(on === 'master' ? master : current).length} onChange={e => { const k = e.target.value; e.target.value = ''; if (k) void exportFile(on, k as 'bib' | 'ris') }}>
      <option value="" disabled>Export…</option><option value="bib">BibTeX (.bib)</option><option value="ris">RIS (.ris)</option>
    </select>
  </div>
  const preview = chosen.length === 1 ? previewSource(style, chosen[0]) : null
  const select = (s: 'master' | 'doc') => (tags: string[]) => { setSide(s); setSel(tags); setError(null) }
  return <Modal title="Source Manager" width={780} className="source-manager">
    <div className="row gap">
      <Field label="Search:" inline className="grow"><input value={query} data-autofocus onChange={e => setQuery(e.target.value)} /></Field>
      <Field label="Sort by:" inline><select value={sort} onChange={e => setSort(e.target.value as Sort)}>{SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
    </div>
    <div className="source-lists">
      <div><SourceList title="Master list (this computer):" sources={lists.master} selected={side === 'master' ? sel : []} onSelect={select('master')} onOpen={edit} /><FileRow on="master" /></div>
      <div className="source-actions">
        <button type="button" className="btn" disabled={!chosen.length} onClick={copy}>{side === 'master' ? 'Copy →' : '← Copy'}</button>
        <button type="button" className="btn" disabled={!chosen.length} onClick={remove}>Delete</button>
        <button type="button" className="btn" disabled={chosen.length !== 1} onClick={edit}>Edit…</button>
        <button type="button" className="btn" onClick={() => setForm({ side })}>New…</button>
      </div>
      <div><SourceList title="Current document:" sources={lists.doc} selected={side === 'doc' ? sel : []} cited={cited} onSelect={select('doc')} onOpen={edit} /><FileRow on="doc" /></div>
    </div>
    <fieldset className="box source-preview"><legend>Preview: {core.styleLabel(style)}</legend>
      {preview ? <><div><span className="muted">Citation: </span><RunText runs={preview.cite} /></div><div className="source-entry"><RunText runs={preview.entry} /></div></> : <span className="muted">{chosen.length > 1 ? `${chosen.length} sources selected` : 'Select a source to see how it is cited.'}</span>}
    </fieldset>
    {error ? <div className="error-text small" role="alert">{error}</div> : <div className="small muted" role="status">{note ?? '✓ cited in this document · ? placeholder source'}</div>}
    {form && <SourceForm source={form.source} taken={(form.side === 'doc' ? current : master).filter(s => s !== form.source).map(s => s.tag)}
      offer={form.side === 'doc' ? masterOffer(form.source) : form.source && current.some(x => sameTag(x.tag, form.source!.tag)) ? 'Also update the current document' : null} onSave={save} onClose={() => setForm(null)} />}
  </Modal>
}
function previewSource(style: string, s: BibSource): { cite: Run[]; entry: Run[] } {
  const bib = createBibliography(core.isForeignStyle(style) ? 'apa' : style, [s], [s.tag])
  return { cite: bib.cite({ items: [{ tag: s.tag }] }) ?? [{ text: `(${s.tag})` }], entry: bib.entries()[0]?.runs.map(r => ({ ...r, text: r.text.replace('\t', '  ') })) ?? [] }
}

// ---------------------------------------------------------------------------
const PARTS: ['suppressAuthor' | 'suppressYear' | 'suppressTitle', string][] = [['suppressAuthor', 'Author'], ['suppressYear', 'Year'], ['suppressTitle', 'Title']]
/** Insert Citation with options, and Edit Citation. */
export function CitationDialog({ edit }: { edit?: boolean }): JSX.Element {
  const [initial] = useState(() => edit ? currentCitation()?.code ?? null : null)
  const sources = useMemo(() => arrange(documentSources(), '', 'author'), [])
  const [items, setItems] = useState<core.CitationItem[]>(() => initial?.items ?? [])
  const [active, setActive] = useState(0)
  const [query, setQuery] = useState('')
  const [error, setError] = useState<string | null>(null)
  const list = sources.filter(s => core.matchesSource(s, query))
  const item = items[active]
  const label = (tag: string) => { const s = sources.find(x => sameTag(x.tag, tag)); return s ? core.sourceLabel(s) : `${tag} (missing source)` }
  const patch = (p: Partial<core.CitationItem>) => setItems(x => x.map((it, i) => i === active ? { ...it, ...p } : it))
  const remove = (tag: string, at: number) => { if (at < 0) { toggle(tag); return } setItems(items.filter((_, i) => i !== at)); setActive(0) }
  const toggle = (tag: string) => {
    const at = items.findIndex(i => sameTag(i.tag, tag))
    if (at >= 0) { if (at !== active) { setActive(at); return } remove(tag, at); return }
    setItems([...items, { tag }]); setActive(items.length)
  }
  const code: core.CitationCode = { ...initial, items: items.map(clean) }
  const shown = useMemo(() => { try { return items.length ? core.previewCitation(docState().doc, code) : null } catch { return null } }, [items])
  const ok = (): boolean => {
    try { return edit ? changeCitation(code) : insertCitationCode(code) } catch (e) { setError(message(e)); return false }
  }
  return <Modal title={edit ? 'Edit Citation' : 'Insert Citation'} width={520} okLabel={edit ? 'OK' : 'Insert'} okDisabled={!items.length} onOk={ok}>
    <Field label="Sources (choose one or more):"><input value={query} placeholder="Search" data-autofocus onChange={e => setQuery(e.target.value)} /></Field>
    <div className="list-box no-enter" role="listbox" aria-multiselectable aria-label="Sources" style={{ height: 130 }}>
      {list.map(s => { const at = items.findIndex(i => sameTag(i.tag, s.tag)); return <div key={s.tag} role="option" aria-selected={at >= 0} tabIndex={0} className={`list-item ${at >= 0 && at === active ? 'active' : ''}`} title={core.sourceLabel(s)} onClick={() => toggle(s.tag)} onKeyDown={e => { if (e.key === ' ') { e.preventDefault(); toggle(s.tag) } }}><input type="checkbox" tabIndex={-1} aria-label={core.sourceLabel(s)} checked={at >= 0} onChange={() => remove(s.tag, at)} onClick={e => e.stopPropagation()} /><span className="source-name">{core.sourceLabel(s)}</span></div> })}
      {!list.length && <div className="list-item muted">(no sources match)</div>}
    </div>
    <fieldset className="box" disabled={!item}><legend>{item ? `Options for ${label(item.tag).length > 60 ? `${label(item.tag).slice(0, 59)}…` : label(item.tag)}` : 'Options'}</legend>
      <div className="grid2">
        <Field label="Pages:"><input value={item?.pages ?? ''} placeholder="12-15" onChange={e => patch({ pages: e.target.value })} /></Field>
        <Field label="Volume:"><input value={item?.volume ?? ''} onChange={e => patch({ volume: e.target.value })} /></Field>
        <Field label="Prefix:"><input value={item?.prefix ?? ''} placeholder="see " onChange={e => patch({ prefix: e.target.value })} /></Field>
        <Field label="Suffix:"><input value={item?.suffix ?? ''} onChange={e => patch({ suffix: e.target.value })} /></Field>
      </div>
      <div className="row gap"><span className="field-label">Suppress:</span>{PARTS.map(([k, l]) => <label key={k} className="check"><input type="checkbox" checked={Boolean(item?.[k])} onChange={e => patch({ [k]: e.target.checked || undefined })} />{l}</label>)}</div>
    </fieldset>
    <fieldset className="box"><legend>Preview</legend><div className="citation-preview">{shown ? <RunText runs={core.resultToRuns(shown.result, shown.format)} /> : <span className="muted">Choose a source.</span>}</div></fieldset>
    {error && <div className="error-text small" role="alert">{error}</div>}
  </Modal>
}
const clean = (i: core.CitationItem): core.CitationItem => Object.fromEntries(Object.entries(i).filter(([k, v]) => v !== undefined && v !== '' && v !== false || k === 'tag')) as unknown as core.CitationItem
