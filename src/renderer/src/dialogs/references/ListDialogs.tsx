/** Table of Contents, Table of Figures, Index, Mark Index Entry and Caption dialogs. */
import { useEffect, useMemo, useRef, useState, type JSX } from 'react'
import * as core from '@core/commands'
import { docAttrs, findBlockById } from '@core/model/document'
import { sequenceName } from '@core/refs/listCodes'
import { docState, exec } from '@renderer/commands/focus'
import { fieldContext } from '@renderer/commands/actions/layout'
import { tableAt } from '@renderer/commands/actions/tables'
import { useDoc } from '@renderer/state/doc'
import { useEditorView } from '@renderer/editor/viewState'
import { bookmarks } from '../InsertDialogs'
import { Field, Modal } from '../Modal'

const message = (e: unknown) => e instanceof Error ? e.message : String(e)
const LEADERS: [string, string][] = [['none', '(none)'], ['dot', '.......'], ['hyphen', '-------'], ['underscore', '_______']]
const LeaderSelect = (p: { value: string; disabled?: boolean; onChange: (v: string) => void }): JSX.Element => <Field label="Tab leader:"><select value={p.value} disabled={p.disabled} onChange={e => p.onChange(e.target.value)}>{LEADERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
const Check = (p: { label: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }): JSX.Element => <label className="check"><input type="checkbox" checked={p.checked} disabled={p.disabled} onChange={e => p.onChange(e.target.checked)} />{p.label}</label>
const Row = (p: { text: string; page?: string; leader?: string; style?: Record<string, string | number | undefined> }): JSX.Element => <div style={p.style}>{p.text}{p.page && <><span className={`toc-dots leader-${p.leader}`} />{p.page}</>}</div>
const listNode = (id?: string) => { const f = id ? findBlockById(docState().doc, id) : null; return f?.node.type.name === 'toc' ? f.node : null }

// ---------------------------------------------------------------------------
export function ContentsDialog({ id }: { id?: string }): JSX.Element {
  const [node] = useState(() => listNode(id)), o0 = node ? core.listOptions(node.attrs) : {}
  const [title, setTitle] = useState<string>(node ? node.attrs.title ?? '' : 'Contents')
  const [levels, setLevels] = useState<number>(node?.attrs.levels ?? 3)
  const [leader, setLeader] = useState<string>(node?.attrs.leader ?? 'dot')
  const [pages, setPages] = useState(node?.attrs.showPageNumbers !== false)
  const [links, setLinks] = useState(node?.attrs.hyperlinks !== false)
  const [look, setLook] = useState('template')
  const [options, setOptions] = useState<core.TocOptions>(() => { const { from, styleLevels, outline, headings } = o0; return { from, styleLevels, outline, headings } })
  const [more, setMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const def = core.TOC_LOOKS.find(l => l.id === look)
  const ok = (): boolean => {
    const opts = Object.fromEntries(Object.entries({ ...options, look: look === 'template' ? undefined : look }).filter(([, v]) => v !== undefined))
    const s = { title: title.trim(), levels, leader, showPageNumbers: pages, hyperlinks: links, options: Object.keys(opts).length ? opts : null }
    try { return node ? exec(core.setListAttrs(node.attrs.id, s, fieldContext())) : exec(core.insertContents(s, fieldContext())) } catch (e) { setError(message(e)); return false }
  }
  return <Modal title="Table of Contents" width={440} onOk={ok}>
    <div className="toc-preview">{Array.from({ length: Math.min(levels, 5) }, (_, i) => {
      const l = def?.levels[i], run = l?.run ?? {}
      return <Row key={i} text={`Heading ${i + 1}`} page={pages ? String(i * 2 + 1) : undefined} leader={leader} style={{ paddingLeft: (l?.para?.indentLeft ?? i * 12) * 1.1, fontWeight: run.bold ? 700 : undefined, fontStyle: run.italic ? 'italic' : undefined, textTransform: run.caps ? 'uppercase' : undefined, fontVariant: run.smallCaps ? 'small-caps' : undefined }} />
    })}</div>
    <div className="grid2">
      <Field label="Title:"><input value={title} placeholder="(no title)" onChange={e => setTitle(e.target.value)} /></Field>
      <Field label="Show levels:"><input type="number" min={1} max={9} value={levels} onChange={e => setLevels(Math.max(1, Math.min(9, Math.round(Number(e.target.value)) || 1)))} /></Field>
      <Field label="Formats:"><select value={look} onChange={e => { setLook(e.target.value); const d = core.TOC_LOOKS.find(l => l.id === e.target.value); if (d && d.levels.length) setLeader(d.leader) }}>{core.TOC_LOOKS.map(l => <option key={l.id} value={l.id}>{l.label}</option>)}</select></Field>
      <LeaderSelect value={leader} disabled={!pages} onChange={setLeader} />
    </div>
    <div className="row gap wrap"><Check label="Show page numbers" checked={pages} onChange={setPages} /><Check label="Use hyperlinks" checked={links} onChange={setLinks} /></div>
    <button type="button" className="btn small-btn" style={{ alignSelf: 'flex-start' }} onClick={() => setMore(true)}>Options…</button>
    {error && <div className="error-text small" role="alert">{error}</div>}
    {more && <ContentsOptions value={options} levels={levels} onClose={() => setMore(false)} onOk={(o, max) => { setOptions(o); if (max > levels) setLevels(max) }} />}
  </Modal>
}
/** Which styles and levels build the table (Word's Table of Contents Options). */
function ContentsOptions(p: { value: core.TocOptions; levels: number; onOk: (o: core.TocOptions, highest: number) => void; onClose: () => void }): JSX.Element {
  const [headings, setHeadings] = useState(p.value.headings !== false)
  const [outline, setOutline] = useState(p.value.outline !== false)
  const [from, setFrom] = useState(p.value.from ?? 1)
  const [map, setMap] = useState<Record<string, number>>(p.value.styleLevels ?? {})
  const styles = useMemo(() => docAttrs(docState().doc).styles.styles.filter(s => s.type === 'paragraph' && !/^(Heading[1-9]|TOC[1-9]|TOCHeading|Index[1-9]|IndexHeading|TableofFigures|Bibliography)$/.test(s.id)).sort((a, b) => a.name.localeCompare(b.name)), [])
  return <Modal title="Table of Contents Options" width={380} onClose={p.onClose} onOk={() => {
    const used = Object.fromEntries(Object.entries(map).filter(([, l]) => l >= 1))
    p.onOk({ ...(headings ? {} : { headings: false }), ...(outline ? {} : { outline: false }), ...(from > 1 ? { from } : {}), ...(Object.keys(used).length ? { styleLevels: used } : {}) }, Math.max(0, ...Object.values(used)))
  }} okDisabled={!headings && !outline && !Object.values(map).some(l => l >= 1)}>
    <Check label="Heading styles" checked={headings} onChange={setHeadings} />
    {headings && <Field label="Start at heading level:" inline><input type="number" min={1} max={p.levels} style={{ width: 60 }} value={from} onChange={e => setFrom(Math.max(1, Math.min(p.levels, Math.round(Number(e.target.value)) || 1)))} /></Field>}
    <Check label="Outline levels" checked={outline} onChange={setOutline} />
    <div className="field-label">Other styles to include (TOC level 1 to 9):</div>
    <div className="list-box" style={{ height: 180 }}>{styles.map(s => <label key={s.id} className="list-item toc-style-row"><span className="source-name">{map[s.id] ? '✓ ' : ''}{s.name}</span><input type="text" inputMode="numeric" maxLength={1} aria-label={`TOC level for ${s.name}`} value={map[s.id] || ''} onChange={e => { const n = Number(e.target.value.replace(/[^1-9]/g, '')); setMap({ ...map, [s.id]: n }) }} /></label>)}</div>
  </Modal>
}

// ---------------------------------------------------------------------------
export function TableOfFiguresDialog({ id }: { id?: string }): JSX.Element {
  const [node] = useState(() => listNode(id)), o0 = node ? core.listOptions(node.attrs) : {}
  const labels = useMemo(() => core.captionLabels(docState().doc), [])
  const [label, setLabel] = useState(() => o0.label ?? labels.find(l => core.figureEntries(docState().doc, l).length) ?? 'Figure')
  const [withLabel, setWithLabel] = useState(!o0.captionOnly)
  const [leader, setLeader] = useState<string>(node?.attrs.leader ?? 'dot')
  const [pages, setPages] = useState(node?.attrs.showPageNumbers !== false)
  const [links, setLinks] = useState(node?.attrs.hyperlinks !== false)
  const found = useMemo(() => core.figureEntries(docState().doc, label, !withLabel, fieldContext()), [label, withLabel])
  const ok = (): boolean => {
    const s = { leader, showPageNumbers: pages, hyperlinks: links }
    return node ? exec(core.setListAttrs(node.attrs.id, { ...s, options: { label, ...(withLabel ? {} : { captionOnly: true }) } }, fieldContext())) : exec(core.insertTableOfFigures({ ...s, label, captionOnly: !withLabel }, fieldContext()))
  }
  return <Modal title="Table of Figures" width={420} onOk={ok}>
    <div className="toc-preview">{found.length ? found.slice(0, 5).map((e, i) => <Row key={i} text={e.text} page={pages ? String(e.page ?? '') : undefined} leader={leader} />) : <span style={{ color: '#666' }}>No captions with the label “{label}” yet. Add them with References › Insert Caption.</span>}</div>
    <div className="grid2">
      <Field label="Caption label:"><select value={label} data-autofocus onChange={e => setLabel(e.target.value)}>{[...new Set([...labels, label])].map(l => <option key={l}>{l}</option>)}</select></Field>
      <LeaderSelect value={leader} disabled={!pages} onChange={setLeader} />
    </div>
    <Check label="Include label and number" checked={withLabel} onChange={setWithLabel} />
    <Check label="Show page numbers" checked={pages} onChange={setPages} />
    <Check label="Use hyperlinks" checked={links} onChange={setLinks} />
  </Modal>
}

// ---------------------------------------------------------------------------
export function IndexDialog({ id }: { id?: string }): JSX.Element {
  const [node] = useState(() => listNode(id)), o0 = node ? core.listOptions(node.attrs) : { columns: 2 } as core.IndexOptions
  const [columns, setColumns] = useState(o0.columns ?? 1)
  const [runIn, setRunIn] = useState(Boolean(o0.runIn))
  const [right, setRight] = useState(Boolean(o0.rightAlign))
  const [headings, setHeadings] = useState(Boolean(o0.headings))
  const [leader, setLeader] = useState<string>(node?.attrs.leader ?? 'dot')
  const [error, setError] = useState<string | null>(null)
  const count = useMemo(() => core.indexMarks(docState().doc).length, [])
  const aligned = right && !runIn
  const ok = (): boolean => {
    const options = { columns, ...(runIn ? { runIn } : {}), ...(aligned ? { rightAlign: true } : {}), ...(headings ? { headings } : {}), ...(o0.type ? { type: o0.type } : {}) }
    try {
      if (node ? exec(core.setListAttrs(node.attrs.id, { options, leader }, fieldContext())) : exec(core.insertIndex({ ...options, leader }, fieldContext()))) return true
      setError('An index with columns cannot be inserted here. Put the cursor in the body text, outside tables.')
    } catch (e) { setError(message(e)) }
    return false
  }
  const page = (n: string, text: string, indent = 0) => aligned ? <Row text={text} page={n} leader={leader} style={{ paddingLeft: indent }} /> : <Row text={`${text}, ${n}`} style={{ paddingLeft: indent }} />
  return <Modal title="Index" width={420} onOk={ok}>
    <div className="toc-preview">
      {headings && <Row text="A" style={{ fontWeight: 700 }} />}
      {page('2', 'Aristotle')}
      {runIn ? <Row text="Asteroid belt: composition, 4; history, 5–7" /> : <><Row text="Asteroid belt" />{page('4', 'composition', 12)}{page('5–7', 'history', 12)}</>}
      <Row text="Atmosphere. See Weather" />
    </div>
    <div className="grid2">
      <Field label="Type:"><select value={runIn ? 'run' : 'indent'} data-autofocus onChange={e => setRunIn(e.target.value === 'run')}><option value="indent">Indented</option><option value="run">Run-in</option></select></Field>
      <Field label="Columns:"><input type="number" min={1} max={4} value={columns} onChange={e => setColumns(Math.max(1, Math.min(4, Math.round(Number(e.target.value)) || 1)))} /></Field>
    </div>
    <Check label="Right align page numbers" checked={aligned} disabled={runIn} onChange={setRight} />
    {aligned && <LeaderSelect value={leader} onChange={setLeader} />}
    <Check label="Letter headings (A, B, C)" checked={headings} onChange={setHeadings} />
    <div className="small muted">{count ? `${count} index ${count === 1 ? 'entry is' : 'entries are'} marked in this document.` : 'No index entries are marked yet. Use References › Mark Entry first.'}</div>
    {error && <div className="error-text small" role="alert">{error}</div>}
  </Modal>
}

const selectedText = (): string => { const { doc, selection: s } = docState(); return s.empty ? '' : doc.textBetween(s.from, s.to, ' ', ' ').replace(/\s+/g, ' ').trim().slice(0, 200) }
/** Mark Index Entry stays open so several entries can be marked in a row, as in Word. */
export function MarkEntryDialog({ pos }: { pos?: number }): JSX.Element {
  const [old] = useState(() => { const n = pos === undefined ? null : docState().doc.nodeAt(pos); return n?.attrs.fieldType === 'XE' ? core.parseIndexMark(n.attrs.instruction) : null })
  const [main, setMain] = useState(() => old?.path[0] ?? selectedText())
  const [sub, setSub] = useState(() => old?.path.slice(1).join(':') ?? '')
  const [kind, setKind] = useState<'page' | 'see' | 'range'>(old?.crossReference ? 'see' : old?.bookmark ? 'range' : 'page')
  const [see, setSee] = useState(old?.crossReference ?? 'See ')
  const [bookmark, setBookmark] = useState(old?.bookmark ?? '')
  const [bold, setBold] = useState(Boolean(old?.bold))
  const [italic, setItalic] = useState(Boolean(old?.italic))
  const [status, setStatus] = useState<{ text: string; error?: boolean } | null>(null)
  const names = useMemo(bookmarks, [])
  const source = useRef(old ? '' : selectedText())
  // Selecting other text in the document while the dialog is open starts a new entry.
  const selection = useDoc(s => s.state.selection)
  useEffect(() => {
    if (old) return
    const text = selectedText()
    if (!text || text === source.current) return
    source.current = text; setMain(text); setSub(''); setStatus(null)
  }, [selection])
  const mark = (): core.IndexMark => ({
    path: [main.trim(), ...sub.split(':').map(s => s.trim())].filter(Boolean),
    ...(kind === 'see' && see.trim() ? { crossReference: see.trim() } : {}), ...(kind === 'range' && bookmark ? { bookmark } : {}),
    ...(bold ? { bold } : {}), ...(italic ? { italic } : {}), ...(old?.type ? { type: old.type } : {})
  })
  const apply = (all: boolean) => {
    try {
      if (kind === 'range' && !bookmark) throw new Error('Choose the bookmark that covers the pages.')
      const before = core.indexMarks(docState().doc).length
      const done = all ? exec(core.markAllIndexEntries(source.current || main.trim(), mark()), false) : exec(core.markIndexEntry(mark()), false)
      const count = core.indexMarks(docState().doc).length - before
      // Word shows the hidden field codes after marking.
      if (done && count) useEditorView.getState().set({ showMarks: true })
      setStatus(done && count ? { text: `${count} ${count === 1 ? 'entry' : 'entries'} marked.` } : { text: `“${source.current || main.trim()}” has no unmarked occurrences.`, error: true })
    } catch (e) { setStatus({ text: message(e), error: true }) }
  }
  const save = (): boolean => { if (old) { try { return exec(core.setIndexMark(pos!, mark())) } catch (e) { setStatus({ text: message(e), error: true }); return false } } apply(false); return false }
  return <Modal title={old ? 'Edit Index Entry' : 'Mark Index Entry'} width={400} modeless={!old} onOk={save} okLabel={old ? 'OK' : 'Mark'} okDisabled={!main.trim()} cancelLabel={old ? 'Cancel' : 'Close'}
    footer={old ? undefined : <button type="button" className="btn left" disabled={!main.trim()} onClick={() => apply(true)}>Mark All</button>}>
    <Field label="Main entry:"><input value={main} data-autofocus onChange={e => setMain(e.target.value)} /></Field>
    <Field label="Subentry:"><input value={sub} placeholder="Use a colon for a third level" onChange={e => setSub(e.target.value)} /></Field>
    <fieldset className="box"><legend>Options</legend>
      <label className="check"><input type="radio" name="xe-kind" checked={kind === 'see'} onChange={() => setKind('see')} />Cross-reference:<input className="grow" aria-label="Cross-reference text" value={see} disabled={kind !== 'see'} onChange={e => setSee(e.target.value)} /></label>
      <label className="check"><input type="radio" name="xe-kind" checked={kind === 'page'} onChange={() => setKind('page')} />Current page</label>
      <label className="check"><input type="radio" name="xe-kind" checked={kind === 'range'} disabled={!names.length} onChange={() => setKind('range')} />Page range, bookmark:<select className="grow" aria-label="Bookmark" value={bookmark} disabled={kind !== 'range'} onChange={e => setBookmark(e.target.value)}><option value="">{names.length ? '' : '(no bookmarks)'}</option>{names.map(n => <option key={n}>{n}</option>)}</select></label>
    </fieldset>
    <div className="row gap"><span className="field-label">Page number format:</span><Check label="Bold" checked={bold} onChange={setBold} /><Check label="Italic" checked={italic} onChange={setItalic} /></div>
    <div className={`small ${status?.error ? 'error-text' : 'muted'}`} role="status">{status?.text ?? (old ? '' : 'This box stays open so you can mark several entries. Select text in the document to start the next one.')}</div>
  </Modal>
}

// ---------------------------------------------------------------------------
let customLabels: string[] = []
/** Insert Caption, with the document's own labels and new ones. */
export function CaptionDialog(): JSX.Element {
  const inTable = Boolean(tableAt())
  const [label, setLabel] = useState(inTable ? 'Table' : 'Figure')
  const [text, setText] = useState('')
  const [position, setPosition] = useState<'above' | 'below'>(inTable ? 'above' : 'below')
  const [naming, setNaming] = useState<string | null>(null)
  const labels = [...new Set([...core.captionLabels(docState().doc), ...customLabels])]
  // Captions above the cursor decide the number, as after Update Fields.
  const number = useMemo(() => { let n = 1; const at = docState().selection.from; docState().doc.descendants((node, pos) => { if (pos < at && node.type.name === 'field' && node.attrs.fieldType === 'SEQ' && String(node.attrs.instruction).split(/\s+/)[1]?.toLowerCase() === sequenceName(label).toLowerCase()) n++; return true }); return n }, [label])
  const addLabel = () => { const l = naming?.trim(); if (l) { if (!labels.some(x => x.toLowerCase() === l.toLowerCase())) customLabels = [...customLabels, l]; setLabel(labels.find(x => x.toLowerCase() === l.toLowerCase()) ?? l) } setNaming(null) }
  return <Modal title="Caption" width={380} onOk={() => exec(core.insertCaption(label, text.trim(), position))}>
    <Field label="Caption:"><div className="caption-input"><span>{label} {number}</span><input value={text} placeholder=": description" onChange={e => setText(e.target.value)} data-autofocus /></div></Field>
    <div className="grid2">
      <Field label="Label:"><select value={label} onChange={e => setLabel(e.target.value)}>{labels.map(l => <option key={l}>{l}</option>)}</select></Field>
      <Field label="Position:"><select value={position} onChange={e => setPosition(e.target.value as 'above' | 'below')}><option value="above">Above selected item</option><option value="below">Below selected item</option></select></Field>
    </div>
    <button type="button" className="btn small-btn" style={{ alignSelf: 'flex-start' }} onClick={() => setNaming('')}>New Label…</button>
    {naming !== null && <Modal title="New Label" width={300} onClose={() => setNaming(null)} onOk={addLabel} okDisabled={!naming.trim()}><Field label="Label:"><input value={naming} data-autofocus placeholder="Diagram" onChange={e => setNaming(e.target.value.replace(/["\\]/g, ''))} /></Field></Modal>}
  </Modal>
}
