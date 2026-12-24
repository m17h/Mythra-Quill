/** Insert > Icons: searchable library of recolourable line icons (lazy: this chunk holds every outline). */
import { useMemo, useRef, useState, type JSX } from 'react'
import * as core from '@core/commands'
import { iconImage, type IconNode, type IconSource } from '@core/model/icons'
import { exec, target } from '@renderer/commands/focus'
import { currentTheme, selectInserted } from '@renderer/commands/actions/visual'
import { FEATURED, iconNode, searchIcons } from '@renderer/pictures/iconLibrary'
import { ColorField } from './ColorField'
import { closeDialog, Modal } from './Modal'

const CELL = 46
const Glyph = ({ node, size = 24, color, weight = 2 }: { node: IconNode; size?: number; color?: string; weight?: number }): JSX.Element =>
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color ?? 'currentColor'} strokeWidth={weight} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{node.map(([Tag, attrs], i) => { const T = Tag as 'path'; return <T key={i} {...attrs} /> })}</svg>
export function IconDialog({ pos }: { pos?: number }): JSX.Element {
  const node = pos !== undefined ? target('text').state.doc.nodeAt(pos) : null, old = node?.attrs.source as IconSource | undefined
  const [query, setQuery] = useState(''), [picked, setPicked] = useState<string | null>(old?.name ?? null), [color, setColor] = useState(old?.color ?? currentTheme().colors.accent1), [weight, setWeight] = useState(old?.strokeWidth ?? 2), [top, setTop] = useState(0)
  const grid = useRef<HTMLDivElement>(null)
  const names = useMemo(() => query.trim() ? searchIcons(query) : [...FEATURED, ...searchIcons('').filter(n => !FEATURED.includes(n))], [query])
  const cols = 14, first = Math.max(0, Math.floor(top / CELL) - 2) * cols, shown = names.slice(first, first + cols * 13)
  const insert = (name = picked) => {
    const outline = name && iconNode(name); if (!outline) return false
    const img = iconImage({ kind: 'icon', name, color, strokeWidth: weight, node: outline })
    if (node) return exec(core.patchObject(pos!, a => ({ src: img.src, source: img.source, alt: a.alt === `${old?.name.replace(/-/g, ' ')} icon` ? img.alt : a.alt })), true, 'text')
    return exec(selectInserted(core.insertImage(img)), true, 'text')
  }
  const move = (e: React.KeyboardEvent) => {
    const d = ({ ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols } as Record<string, number>)[e.key]; if (!d) return
    e.preventDefault(); const i = Math.max(0, Math.min(names.length - 1, (picked ? names.indexOf(picked) : -1) + d)); setPicked(names[i])
    const y = Math.floor(i / cols) * CELL, el = grid.current; if (el && (y < el.scrollTop || y + CELL > el.scrollTop + el.clientHeight)) el.scrollTop = y - el.clientHeight / 2
  }
  return <Modal title={node ? 'Change Icon' : 'Insert Icon'} width={700} okLabel={node ? 'Change' : 'Insert'} okDisabled={!picked} onOk={() => insert()}>
    <div className="icon-toolbar"><input type="search" placeholder="Search icons, for example: money, travel, idea" aria-label="Search icons" value={query} data-autofocus onChange={e => { setQuery(e.target.value); setPicked(null); if (grid.current) grid.current.scrollTop = 0 }} onKeyDown={e => { if (e.key === 'ArrowDown') { move(e); grid.current?.focus() } }} />
      <span className="field-label">Color:</span><ColorField label="Icon color" value={color} onChange={c => c && setColor(c)} />
      <select aria-label="Line weight" value={weight} onChange={e => setWeight(Number(e.target.value))}>{[...new Set([1, 1.5, 2, 2.5, 3, weight])].sort((a, b) => a - b).map(w => <option key={w} value={w}>{w === 1 ? 'Thin' : w === 2 ? 'Regular' : w === 3 ? 'Bold' : `${w} pt`}</option>)}</select></div>
    <div ref={grid} className="icon-grid" role="listbox" aria-label="Icons" tabIndex={0} onKeyDown={move} onScroll={e => { const y = e.currentTarget.scrollTop; if (Math.abs(y - top) > CELL / 2) setTop(y) }}>
      <div style={{ height: Math.ceil(names.length / cols) * CELL }}>{shown.map((n, i) => { const at = first + i; return <button key={n} type="button" role="option" tabIndex={-1} aria-selected={picked === n} aria-label={n.replace(/-/g, ' ')} title={n.replace(/-/g, ' ')} className={`icon-cell ${picked === n ? 'active' : ''}`} style={{ left: (at % cols) * CELL + 4, top: Math.floor(at / cols) * CELL + 2, width: CELL - 3, height: CELL - 3 }} onClick={() => setPicked(n)} onDoubleClick={() => { if (insert(n) !== false) closeDialog() }}><Glyph node={iconNode(n)!} weight={weight} /></button> })}</div>
      {!names.length && <p className="muted" style={{ padding: 16 }} role="status">No icons found. Try another word.</p>}
    </div>
    <div className="row gap" style={{ minHeight: 34, alignItems: 'center' }}>{picked && iconNode(picked) ? <><span className="dlg-paper" style={{ padding: 4, display: 'inline-flex' }}><Glyph node={iconNode(picked)!} size={26} color={color} weight={weight} /></span><span>{picked.replace(/-/g, ' ')}</span></> : <span className="muted small">{names.length === 1 ? '1 icon' : `${names.length} icons`}</span>}</div>
  </Modal>
}
