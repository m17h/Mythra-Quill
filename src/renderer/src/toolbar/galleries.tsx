/**
 * Ribbon galleries: Styles (live previews), bullets / numbering / multilevel libraries, table grid
 * picker, table styles, shapes. Pure helpers (previews, list definitions) are exported for tests.
 */
import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type JSX } from 'react'
import { ChevronDown, ChevronUp, Pilcrow } from 'lucide-react'
import * as core from '@core/commands'
import { docAttrs } from '@core/model/document'
import { fontStack, quickStyles, resolveCharacterStyle, resolveParagraphStyle, resolveTableStyle, type StyleDef, type StyleSheet } from '@core/model/styles'
import { bulletLevels, orderedLevels, multilevelLevels, formatNumber, type NumberingDef, type NumFormat } from '@core/model/numbering'
import { can, docState, editingState, exec, focusEditor } from '@renderer/commands/focus'
import { isEnabled, run } from '@renderer/commands/registry'
import { closePopup, openPopupAt, useUi } from '@renderer/state/ui'
import { useDoc } from '@renderer/state/doc'
import { stableDocAttrs, useFormatting, useLive } from './commandState'

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

/** CSS for a style's gallery tile: its resolved font, size (clamped), colour and emphasis. */
export function stylePreviewCss(sheet: StyleSheet, style: StyleDef): CSSProperties {
  const run = style.type === 'character' ? { ...resolveParagraphStyle(sheet, 'Normal').run, ...resolveCharacterStyle(sheet, style.id) } : resolveParagraphStyle(sheet, style.id).run
  const size = Math.max(9, Math.min(18, run.fontSize ?? 12))
  return {
    fontFamily: fontStack(run.fontFamily), fontSize: `${size}pt`, color: run.color && run.color.toLowerCase() !== '#ffffff' ? run.color : undefined,
    fontWeight: run.bold ? 700 : undefined, fontStyle: run.italic ? 'italic' : undefined,
    textDecoration: run.underline && run.underline !== 'none' ? 'underline' : run.strike ? 'line-through' : undefined,
    textTransform: run.caps ? 'uppercase' : undefined, fontVariant: run.smallCaps ? 'small-caps' : undefined,
    letterSpacing: run.charSpacing ? `${run.charSpacing}pt` : undefined
  }
}

/** Gallery entries + which one is current (character style wins when the selection carries one). */
export function galleryState(sheet: StyleSheet, styleId: string, charStyleId: string | null): { styles: StyleDef[]; current: string } {
  return { styles: quickStyles(sheet), current: charStyleId ?? styleId }
}

function StyleTile({ s, sheet, current }: { s: StyleDef; sheet: StyleSheet; current: boolean }): JSX.Element {
  return <button type="button" role="option" aria-selected={current} className={`style-tile ${current ? 'active' : ''}`} title={`${s.name}${s.type === 'character' ? ' (character style)' : ''}`}
    onMouseDown={e => e.preventDefault()}
    onClick={() => { run('format.style', s.id); closePopup(); focusEditor() }}
    onContextMenu={e => { e.preventDefault(); useUi.getState().set({ menu: { x: e.clientX, y: e.clientY, items: [
      { label: `Update ${s.name} to Match Selection`, command: 'format.updateStyleFromSelection', arg: s.id },
      { label: 'Modify…', command: 'format.modifyStyle', arg: s.id },
      { separator: true },
      { label: 'Remove from Style Gallery', disabled: !isEnabled('format.deleteStyle', s.id) || s.builtin, command: 'format.deleteStyle', arg: s.id }
    ] } }) }}>
    <span className="style-tile-sample" style={stylePreviewCss(sheet, s)}>AaBbCcDd</span>
    <span className="style-tile-name">{s.type === 'paragraph' && <Pilcrow size={9} />}{s.name}</span>
  </button>
}

export function StyleGallery(): JSX.Element {
  // The style sheet is a document attribute (same object until styles change); the current style is a string.
  const sheet = useDoc(s => stableDocAttrs(s.state.doc).styles)
  const current = useFormatting(f => f.charStyleId ?? f.styleId, 'document')
  const styles = useMemo(() => quickStyles(sheet), [sheet])
  // Every tile is rendered in a one-row-high wrapping grid; the adaptive ribbon sets how many columns show
  // (CSS --gallery-cols per reduction), and the arrows page by whole rows, so paging works at any width.
  const items = useRef<HTMLDivElement>(null)
  const [edge, setEdge] = useState({ first: true, last: true })
  const sync = () => {
    const el = items.current
    if (!el) return
    const next = { first: el.scrollTop <= 0, last: el.scrollTop + el.clientHeight >= el.scrollHeight - 1 }
    setEdge(e => e.first === next.first && e.last === next.last ? e : next)
  }
  useLayoutEffect(sync)
  useLayoutEffect(() => {
    const el = items.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => {
      // Column count changed: snap back onto a row boundary, then refresh the arrows.
      const pitch = el.clientHeight
      if (pitch > 0) el.scrollTop = Math.min(Math.round(el.scrollTop / pitch) * pitch, Math.max(0, el.scrollHeight - pitch))
      sync()
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const page = (dir: number) => { const el = items.current; if (el) { el.scrollTop = Math.max(0, el.scrollTop + dir * el.clientHeight); sync() } }
  const more = (el: HTMLElement) => openPopupAt(el, 'styles-more', () => <StylesPopup />)
  return <div className="rb-gallery style-gallery" role="listbox" aria-label="Styles">
    <div className="rb-gallery-items" ref={items}>{styles.map(s => <StyleTile key={s.id} s={s} sheet={sheet} current={s.id === current} />)}</div>
    <div className="rb-gallery-scroll">
      <button type="button" aria-label="Previous row" disabled={edge.first} onMouseDown={e => e.preventDefault()} onClick={() => page(-1)}><ChevronUp size={10} /></button>
      <button type="button" aria-label="Next row" disabled={edge.last} onMouseDown={e => e.preventDefault()} onClick={() => page(1)}><ChevronDown size={10} /></button>
      <button type="button" className="rb-gallery-more" aria-label="More styles" onMouseDown={e => e.preventDefault()} onClick={e => more(e.currentTarget)}><ChevronDown size={10} /><span className="rb-more-bar" /></button>
    </div>
  </div>
}

function StylesPopup(): JSX.Element {
  const state = docState()
  const sheet = docAttrs(state.doc).styles
  const f = core.formattingAt(state)
  const { styles, current } = galleryState(sheet, f.styleId, f.charStyleId)
  return <div className="gallery-popup">
    <div className="gallery-grid">{styles.map(s => <StyleTile key={s.id} s={s} sheet={sheet} current={s.id === current} />)}</div>
    <div className="gallery-actions">
      <button type="button" onClick={() => { closePopup(); run('format.newStyle') }}>Create a Style…</button>
      <button type="button" onClick={() => { closePopup(); run('format.clear') }}>Clear Formatting</button>
      <button type="button" onClick={() => { closePopup(); run('format.styles') }}>Styles Pane…</button>
    </div>
  </div>
}

// ---------------------------------------------------------------------------
// Lists
// ---------------------------------------------------------------------------

export const BULLET_GLYPHS = ['•', '○', '■', '◆', '➢', '✓', '–', '★']
const glyphId = (g: string) => `bullet-${g.codePointAt(0)!.toString(16)}`

/** Bullet list definition whose first level uses `glyph`. Deterministic id so it is reused. */
export function bulletDef(glyph: string): NumberingDef {
  if (glyph === '•') return { id: 'bullet', kind: 'bullet', name: 'Bullets', levels: bulletLevels() }
  const levels = bulletLevels().map((l, i) => i === 0 ? { ...l, text: glyph, font: undefined } : l)
  return { id: glyphId(glyph), kind: 'bullet', name: `Bullet ${glyph}`, levels }
}

export const NUMBER_FORMATS: { id: string; format: NumFormat; text: string; label: string }[] = [
  { id: 'decimal', format: 'decimal', text: '%1.', label: '1. 2. 3.' },
  { id: 'num-decimal-paren', format: 'decimal', text: '%1)', label: '1) 2) 3)' },
  { id: 'num-upperRoman', format: 'upperRoman', text: '%1.', label: 'I. II. III.' },
  { id: 'num-upperLetter', format: 'upperLetter', text: '%1.', label: 'A. B. C.' },
  { id: 'num-lowerLetter-paren', format: 'lowerLetter', text: '%1)', label: 'a) b) c)' },
  { id: 'num-lowerLetter', format: 'lowerLetter', text: '%1.', label: 'a. b. c.' },
  { id: 'num-lowerRoman', format: 'lowerRoman', text: '%1.', label: 'i. ii. iii.' },
  { id: 'num-decimalZero', format: 'decimalZero', text: '%1.', label: '01. 02. 03.' }
]
export function numberDef(id: string): NumberingDef | null {
  const f = NUMBER_FORMATS.find(x => x.id === id)
  if (!f) return null
  if (f.id === 'decimal') return { id: 'decimal', kind: 'ordered', name: 'Numbering', levels: orderedLevels() }
  return { id: f.id, kind: 'ordered', name: f.label, levels: orderedLevels().map((l, i) => i === 0 ? { ...l, format: f.format, text: f.text } : l) }
}
export const MULTILEVEL_PRESETS: { id: string; label: string; make: () => NumberingDef }[] = [
  { id: 'multilevel', label: '1. 1.1. 1.1.1.', make: () => ({ id: 'multilevel', kind: 'multilevel', name: 'Multilevel', levels: multilevelLevels() }) },
  { id: 'ml-outline', label: 'I. A. 1. a)', make: () => ({ id: 'ml-outline', kind: 'multilevel', name: 'Outline', levels: orderedLevels().map((l, i) => ({ ...l, format: (['upperRoman', 'upperLetter', 'decimal', 'lowerLetter', 'lowerRoman', 'decimal', 'lowerLetter', 'lowerRoman', 'decimal'] as NumFormat[])[i], text: i === 3 ? `%${i + 1})` : `%${i + 1}.` })) }) },
  { id: 'ml-bullets', label: '• ◦ ▪', make: () => ({ id: 'ml-bullets', kind: 'multilevel', name: 'Bulleted outline', levels: bulletLevels() }) }
]

/** Preview label of a list level (for galleries). */
export function levelLabel(def: NumberingDef, level: number, n: number): string {
  const l = def.levels[level]
  if (!l) return ''
  if (l.format === 'bullet') return l.text
  return l.text.replace(/%([1-9])/g, (_, d: string) => formatNumber(Number(d) - 1 === level ? n : 1, def.levels[Number(d) - 1]?.format ?? l.format))
}

/** Apply a list definition: add it to the document if missing, then switch/join paragraphs. */
export function applyListDef(def: NumberingDef): void {
  const state = editingState()
  if (!docAttrs(state.doc).numbering.some(d => d.id === def.id)) { if (!exec(core.setNumberingDef(def), false, 'text')) return }
  const s = editingState()
  const paras = core.selectedParagraphs(s)
  const defs = docAttrs(s.doc).numbering
  const sameKind = paras.length > 0 && paras.every(p => defs.find(d => d.id === p.node.attrs.numId)?.kind === def.kind)
  if (sameKind) exec(core.setParagraphAttrs({ numId: def.id }), true, 'text')
  else exec(core.toggleList(def.kind, def.id), true, 'text')
  closePopup()
}

export function ListPopup({ kind }: { kind: 'bullet' | 'ordered' | 'multilevel' }): JSX.Element {
  const canSet = can(core.setNumberingDef(bulletDef('■')), 'text')
  const defs: NumberingDef[] = kind === 'bullet' ? BULLET_GLYPHS.map(bulletDef) : kind === 'ordered' ? NUMBER_FORMATS.map(f => numberDef(f.id)!) : MULTILEVEL_PRESETS.map(p => p.make())
  const existing = new Set(docAttrs(docState().doc).numbering.map(d => d.id))
  return <div className="gallery-popup list-gallery">
    <div className="cp-title">{kind === 'bullet' ? 'Bullet Library' : kind === 'ordered' ? 'Numbering Library' : 'List Library'}</div>
    <div className="list-grid">
      <button type="button" className="list-tile none" onMouseDown={e => e.preventDefault()} onClick={() => { exec(core.setParagraphAttrs({ numId: null, numLevel: 0 }), true, 'text'); closePopup() }}>None</button>
      {defs.map(def => <button key={def.id} type="button" className="list-tile" disabled={!canSet && !existing.has(def.id)} title={def.name} onMouseDown={e => e.preventDefault()} onClick={() => applyListDef(def)}>
        {(kind === 'multilevel' ? [0, 1, 2] : [0, 0, 0]).map((lvl, i) => <span key={i} className="list-tile-line" style={{ paddingLeft: lvl * 10 }}><b>{levelLabel(def, lvl, kind === 'multilevel' ? 1 : i + 1)}</b><i /></span>)}
      </button>)}
    </div>
    <div className="gallery-actions">
      {kind !== 'multilevel' && <button type="button" onClick={() => { closePopup(); run(kind === 'bullet' ? 'format.defineBullet' : 'format.defineNumber') }}>{kind === 'bullet' ? 'Define New Bullet…' : 'Define New Number Format…'}</button>}
      {kind !== 'bullet' && <button type="button" disabled={!isEnabled('format.restartNumbering')} onClick={() => { closePopup(); run('format.restartNumbering') }}>Restart at 1</button>}
      <button type="button" disabled={!core.formattingAt(docState()).numId} onClick={e => { const r = e.currentTarget.getBoundingClientRect(); useUi.getState().set({ popup: null, menu: { x: r.left, y: r.bottom, items: Array.from({ length: 9 }, (_, i) => ({ label: `Level ${i + 1}`, command: 'format.listLevel', arg: i, checked: core.formattingAt(docState()).numLevel === i })) } }) }}>Change List Level ▸</button>
    </div>
  </div>
}

// ---------------------------------------------------------------------------
// Table grid / table styles / shapes
// ---------------------------------------------------------------------------

export function TableGridPicker(): JSX.Element {
  const [hover, setHover] = useState({ r: 0, c: 0 })
  return <div className="gallery-popup table-picker">
    <div className="cp-title">{hover.r && hover.c ? `${hover.c}x${hover.r} Table` : 'Insert Table'}</div>
    <div className="table-grid" onMouseLeave={() => setHover({ r: 0, c: 0 })} role="grid" aria-label="Table size">
      {Array.from({ length: 8 }, (_, r) => <div key={r} className="table-grid-row" role="row">{Array.from({ length: 10 }, (_, c) =>
        <button type="button" role="gridcell" key={c} aria-label={`${c + 1} by ${r + 1}`} className={r < hover.r && c < hover.c ? 'on' : ''}
          onMouseEnter={() => setHover({ r: r + 1, c: c + 1 })} onFocus={() => setHover({ r: r + 1, c: c + 1 })} onMouseDown={e => e.preventDefault()}
          onClick={() => { closePopup(); run('insert.table', { rows: r + 1, cols: c + 1 }) }} />)}</div>)}
    </div>
    <div className="gallery-actions vertical">
      <button type="button" onClick={() => { closePopup(); useUi.getState().openDialog({ type: 'insertTable' }) }}>Insert Table…</button>
      <button type="button" disabled={!isEnabled('insert.textToTable')} onClick={() => { closePopup(); run('insert.textToTable') }}>Convert Text to Table…</button>
    </div>
  </div>
}

export function tableStyles(sheet: StyleSheet): StyleDef[] {
  return sheet.styles.filter(s => s.type === 'table' && !s.hidden).sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99))
}
/** Miniature 5x4 table rendering of a table style. */
export function TableStyleThumb({ sheet, style }: { sheet: StyleSheet; style: StyleDef }): JSX.Element {
  const t = resolveTableStyle(sheet, style.id).table
  const b = t.borders
  const line = (e?: { style: string; color: string }) => e && e.style !== 'none' ? `1px solid ${e.color}` : '1px solid transparent'
  return <span className="ts-thumb" style={{ borderTop: line(b?.top), borderBottom: line(b?.bottom), borderLeft: line(b?.left), borderRight: line(b?.right) }}>
    {Array.from({ length: 4 }, (_, r) => <span key={r} className="ts-row" style={{ background: r === 0 ? t.headerFill : r % 2 === 1 ? t.bandFill : t.fill, borderTop: r ? line(b?.insideH) : undefined }}>
      {Array.from({ length: 5 }, (_, c) => <span key={c} className="ts-cell" style={{ borderLeft: c ? line(b?.insideV) : undefined }}><i style={{ background: r === 0 ? (t.headerColor ?? '#000') : '#888' }} /></span>)}
    </span>)}
  </span>
}

export function TableStylesGallery(): JSX.Element {
  const sheet = useDoc(s => stableDocAttrs(s.state.doc).styles)
  const current = useDoc(s => core.ancestorOfType(s.state, 'table')?.node.attrs.styleId as string | undefined)
  const list = useMemo(() => tableStyles(sheet), [sheet])
  // One primitive for all tiles' availability ('1' = enabled), so typing in a cell renders nothing.
  const enabled = useLive(() => tableStyles(docAttrs(docState().doc).styles).map(s => isEnabled('table.style', s.id) ? '1' : '0').join(''))
  return <div className="rb-gallery ts-gallery" role="listbox" aria-label="Table Styles">
    <div className="rb-gallery-items">{list.map((s, i) => <button type="button" key={s.id} role="option" aria-selected={s.id === current} className={`ts-tile ${s.id === current ? 'active' : ''}`} title={s.name} disabled={enabled[i] !== '1'} onMouseDown={e => e.preventDefault()} onClick={() => run('table.style', s.id)}><TableStyleThumb sheet={sheet} style={s} /></button>)}</div>
  </div>
}

export const SHAPES: { kind: string; label: string; svg: JSX.Element }[] = [
  { kind: 'rect', label: 'Rectangle', svg: <rect x="3" y="6" width="18" height="12" /> },
  { kind: 'roundRect', label: 'Rounded Rectangle', svg: <rect x="3" y="6" width="18" height="12" rx="4" /> },
  { kind: 'ellipse', label: 'Oval', svg: <ellipse cx="12" cy="12" rx="9" ry="6" /> },
  { kind: 'triangle', label: 'Triangle', svg: <path d="M12 5 21 19H3z" /> },
  { kind: 'line', label: 'Line', svg: <path d="M4 19 20 5" /> },
  { kind: 'arrow', label: 'Arrow', svg: <path d="M4 12h14m-5-5 5 5-5 5" /> },
  { kind: 'textBox', label: 'Text Box', svg: <><rect x="3" y="5" width="18" height="14" /><path d="M8 9h8M12 9v7" /></> }
]
export function ShapesPopup(): JSX.Element {
  return <div className="gallery-popup">
    <div className="cp-title">Basic Shapes</div>
    <div className="shape-grid">{SHAPES.map(s => <button type="button" key={s.kind} title={s.label} aria-label={s.label} onMouseDown={e => e.preventDefault()} onClick={() => { closePopup(); run('insert.shape', s.kind) }}><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.5">{s.svg}</svg></button>)}</div>
  </div>
}
