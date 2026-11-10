/** Font, Paragraph, Tabs, Borders & Shading, Define list, Style (new/modify), Columns dialogs. */
import { useMemo, useState, type CSSProperties, type JSX } from 'react'
import type { Command } from 'prosemirror-state'
import * as core from '@core/commands'
import { docAttrs } from '@core/model/document'
import { fontStack, findStyle, resolveParagraphStyle, type Borders, type BorderEdge, type BorderStyle, type ParaProps, type RunProps, type StyleDef, type UnderlineStyle } from '@core/model/styles'
import type { SectionAttrs, TabStop } from '@core/model/schema'
import { bulletLevels, orderedLevels, type NumberingDef, type NumFormat } from '@core/model/numbering'
import { newId } from '@core/model/document'
import { docState, editingState, exec } from '@renderer/commands/focus'
import { applyListDef } from '@renderer/toolbar/galleries'
import { useFonts } from '@renderer/toolbar/fonts'
import { useSettings } from '@renderer/state/settings'
import { toast, useUi } from '@renderer/state/ui'
import { formatLength, parseFontSize, type Unit } from '@renderer/util/units'
import { ColorInput, Field, LengthInput, Modal, Tabs } from './Modal'

const unitOf = (): Unit => useSettings.getState().unit
/** Run several commands in order against the live document (adjacent steps group into one undo). */
export function execAll(cmds: Command[]): void { cmds.forEach((c, i) => exec(c, i === cmds.length - 1, 'text')) }

// ---------------------------------------------------------------------------
// Font
// ---------------------------------------------------------------------------
const UNDERLINES: [UnderlineStyle | 'none', string][] = [['none', '(none)'], ['single', 'Single'], ['words', 'Words only'], ['double', 'Double'], ['thick', 'Thick'], ['dotted', 'Dotted'], ['dashed', 'Dashed'], ['dotDash', 'Dot-dash'], ['wave', 'Wave']]

/** Commands that turn the run props `from` into `to` on the selection (only changed props). */
export function runDiffCommands(from: RunProps, to: RunProps): Command[] {
  const out: Command[] = []
  const flag = (k: keyof RunProps, mark: string) => { if (Boolean(from[k]) !== Boolean(to[k])) out.push(to[k] ? core.setFormat(mark) : core.removeFormat(mark)) }
  if (to.fontFamily && to.fontFamily !== from.fontFamily) out.push(core.setFormat('font_family', { name: to.fontFamily }))
  if (to.fontSize && to.fontSize !== from.fontSize) out.push(core.setFormat('font_size', { size: to.fontSize }))
  flag('bold', 'bold'); flag('italic', 'italic'); flag('caps', 'caps'); flag('smallCaps', 'small_caps'); flag('hidden', 'hidden')
  if ((from.underline ?? 'none') !== (to.underline ?? 'none')) out.push(!to.underline || to.underline === 'none' ? core.removeFormat('underline') : core.setFormat('underline', { style: to.underline }))
  if (Boolean(from.strike) !== Boolean(to.strike) || Boolean(from.doubleStrike) !== Boolean(to.doubleStrike)) out.push(to.doubleStrike ? core.setFormat('strike', { double: true }) : to.strike ? core.setFormat('strike', { double: false }) : core.removeFormat('strike'))
  if (from.vertAlign !== to.vertAlign) out.push(to.vertAlign ? core.setFormat('vert_align', { value: to.vertAlign }) : core.removeFormat('vert_align'))
  if ((from.color ?? null) !== (to.color ?? null)) out.push(to.color ? core.setFormat('text_color', { color: to.color }) : core.removeFormat('text_color'))
  if ((from.charSpacing ?? 0) !== (to.charSpacing ?? 0)) out.push(to.charSpacing ? core.setFormat('char_spacing', { value: to.charSpacing }) : core.removeFormat('char_spacing'))
  return out
}

export function runPreviewCss(r: RunProps): CSSProperties {
  return {
    fontFamily: fontStack(r.fontFamily), fontSize: `${Math.min(r.fontSize ?? 12, 36)}pt`, fontWeight: r.bold ? 700 : 400, fontStyle: r.italic ? 'italic' : 'normal', color: r.color,
    textDecoration: [r.underline && r.underline !== 'none' ? 'underline' : '', r.strike || r.doubleStrike ? 'line-through' : ''].filter(Boolean).join(' ') || 'none',
    textDecorationStyle: r.doubleStrike || r.underline === 'double' ? 'double' : r.underline === 'dotted' ? 'dotted' : r.underline === 'dashed' ? 'dashed' : r.underline === 'wave' ? 'wavy' : 'solid',
    textTransform: r.caps ? 'uppercase' : 'none', fontVariant: r.smallCaps ? 'small-caps' : 'normal', letterSpacing: r.charSpacing ? `${r.charSpacing}pt` : undefined,
    verticalAlign: r.vertAlign === 'superscript' ? 'super' : r.vertAlign === 'subscript' ? 'sub' : undefined, opacity: r.hidden ? 0.5 : 1
  }
}

export function FontDialog(): JSX.Element {
  const initial = useMemo(() => { const f = core.formattingAt(editingState()); return { fontFamily: f.fontFamily, fontSize: f.fontSize, bold: f.bold, italic: f.italic, underline: f.underline ?? 'none', strike: f.strike, doubleStrike: f.doubleStrike, vertAlign: f.vertAlign, color: f.color, caps: f.caps, smallCaps: f.smallCaps, hidden: f.hidden, charSpacing: f.charSpacing ?? 0 } as RunProps }, [])
  const [r, setR] = useState<RunProps>(initial)
  const [tab, setTab] = useState<'font' | 'advanced'>('font')
  const [sizeText, setSizeText] = useState(String(initial.fontSize ?? ''))
  const fonts = useFonts(s => s.fonts)
  const set = (p: Partial<RunProps>) => setR(x => ({ ...x, ...p }))
  const styleKey = r.bold && r.italic ? 'bi' : r.bold ? 'b' : r.italic ? 'i' : 'r'
  const sample = core.selectedText(editingState()).slice(0, 40) || r.fontFamily || 'Aptos'
  return <Modal title="Font" width={520} onOk={() => { execAll(runDiffCommands(initial, r)) }}>
    <Tabs tabs={[['font', 'Font'], ['advanced', 'Advanced']]} value={tab} onChange={setTab} />
    {tab === 'font' ? <>
      <div className="font-grid">
        <Field label="Font:"><input list="font-list" value={r.fontFamily ?? ''} onChange={e => set({ fontFamily: e.target.value })} /><datalist id="font-list">{fonts.map(f => <option key={f} value={f} />)}</datalist></Field>
        <Field label="Font style:"><select value={styleKey} onChange={e => set({ bold: e.target.value.includes('b'), italic: e.target.value.includes('i') })}><option value="r">Regular</option><option value="i">Italic</option><option value="b">Bold</option><option value="bi">Bold Italic</option></select></Field>
        <Field label="Size:"><input value={sizeText} onChange={e => { setSizeText(e.target.value); const s = parseFontSize(e.target.value); if (s) set({ fontSize: s }) }} aria-invalid={parseFontSize(sizeText) === null} /></Field>
      </div>
      <div className="font-grid">
        <Field label="Font color:"><ColorInput value={r.color ?? null} allowNone noneLabel="Automatic" onChange={c => set({ color: c ?? undefined })} /></Field>
        <Field label="Underline style:"><select value={r.underline ?? 'none'} onChange={e => set({ underline: e.target.value as UnderlineStyle })}>{UNDERLINES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
      </div>
      <fieldset className="box"><legend>Effects</legend><div className="grid2">
        <label className="check"><input type="checkbox" checked={Boolean(r.strike && !r.doubleStrike)} onChange={e => set({ strike: e.target.checked, doubleStrike: false })} />Strikethrough</label>
        <label className="check"><input type="checkbox" checked={Boolean(r.smallCaps)} onChange={e => set({ smallCaps: e.target.checked, caps: e.target.checked ? false : r.caps })} />Small caps</label>
        <label className="check"><input type="checkbox" checked={Boolean(r.doubleStrike)} onChange={e => set({ doubleStrike: e.target.checked, strike: false })} />Double strikethrough</label>
        <label className="check"><input type="checkbox" checked={Boolean(r.caps)} onChange={e => set({ caps: e.target.checked, smallCaps: e.target.checked ? false : r.smallCaps })} />All caps</label>
        <label className="check"><input type="checkbox" checked={r.vertAlign === 'superscript'} onChange={e => set({ vertAlign: e.target.checked ? 'superscript' : undefined })} />Superscript</label>
        <label className="check"><input type="checkbox" checked={Boolean(r.hidden)} onChange={e => set({ hidden: e.target.checked })} />Hidden</label>
        <label className="check"><input type="checkbox" checked={r.vertAlign === 'subscript'} onChange={e => set({ vertAlign: e.target.checked ? 'subscript' : undefined })} />Subscript</label>
      </div></fieldset>
    </> : <fieldset className="box"><legend>Character Spacing</legend>
      <div className="row gap"><Field label="Spacing:" inline><select value={(r.charSpacing ?? 0) > 0 ? 'expanded' : (r.charSpacing ?? 0) < 0 ? 'condensed' : 'normal'} onChange={e => set({ charSpacing: e.target.value === 'normal' ? 0 : e.target.value === 'expanded' ? Math.abs(r.charSpacing || 1) : -Math.abs(r.charSpacing || 1) })}><option value="normal">Normal</option><option value="expanded">Expanded</option><option value="condensed">Condensed</option></select></Field>
        <Field label="By:" inline><LengthInput unit="pt" value={Math.abs(r.charSpacing ?? 0)} min={0} max={1584} onChange={v => set({ charSpacing: (r.charSpacing ?? 0) < 0 ? -(v ?? 0) : (v ?? 0) })} width={80} /></Field></div>
    </fieldset>}
    <fieldset className="box"><legend>Preview</legend><div className="font-preview"><span style={runPreviewCss(r)}>{sample}</span></div></fieldset>
  </Modal>
}

// ---------------------------------------------------------------------------
// Paragraph
// ---------------------------------------------------------------------------
type Special = 'none' | 'firstLine' | 'hanging'
type LineMode = 'single' | '1.5' | 'double' | 'atLeast' | 'exact' | 'multiple'
export function lineModeOf(lineSpacing: number, lineRule: string): LineMode {
  if (lineRule === 'exact') return 'exact'
  if (lineRule === 'atLeast') return 'atLeast'
  return lineSpacing === 1 ? 'single' : lineSpacing === 1.5 ? '1.5' : lineSpacing === 2 ? 'double' : 'multiple'
}
export function lineFromMode(mode: LineMode, value: number): { lineSpacing: number; lineRule: 'auto' | 'exact' | 'atLeast' } {
  switch (mode) {
    case 'single': return { lineSpacing: 1, lineRule: 'auto' }
    case '1.5': return { lineSpacing: 1.5, lineRule: 'auto' }
    case 'double': return { lineSpacing: 2, lineRule: 'auto' }
    case 'multiple': return { lineSpacing: value > 0 ? value : 1, lineRule: 'auto' }
    case 'exact': return { lineSpacing: Math.max(0.7, value), lineRule: 'exact' }
    case 'atLeast': return { lineSpacing: Math.max(0, value), lineRule: 'atLeast' }
  }
}

export function ParagraphDialog({ tab: initialTab }: { tab?: 'indents' | 'breaks' }): JSX.Element {
  const unit = unitOf()
  const init = useMemo(() => {
    const s = editingState(); const f = core.formattingAt(s); const p = core.paragraphAt(s)?.node.attrs ?? {}
    const res = resolveParagraphStyle(docAttrs(s.doc).styles, f.styleId).para
    const val = <T,>(k: string, fb: T): T => (p[k] ?? (res as Record<string, unknown>)[k] ?? fb) as T
    return { align: f.align, left: f.indentLeft, right: f.indentRight, first: f.indentFirstLine, before: f.spaceBefore, after: f.spaceAfter, lineSpacing: f.lineSpacing, lineRule: f.lineRule,
      contextual: val('contextualSpacing', false), widow: val('widowControl', true), keepNext: val('keepNext', false), keepLines: val('keepLines', false), pageBreakBefore: val('pageBreakBefore', false), outline: (p.outlineLevel as number | null) ?? res.outlineLevel ?? 9 }
  }, [])
  const [v, setV] = useState(init)
  const [tab, setTab] = useState<'indents' | 'breaks'>(initialTab ?? 'indents')
  const [special, setSpecial] = useState<Special>(init.first > 0 ? 'firstLine' : init.first < 0 ? 'hanging' : 'none')
  const [specialBy, setSpecialBy] = useState(Math.abs(init.first) || 36)
  const [mode, setMode] = useState<LineMode>(lineModeOf(init.lineSpacing, init.lineRule))
  const [at, setAt] = useState(init.lineRule === 'auto' ? init.lineSpacing : init.lineSpacing)
  const set = (p: Partial<typeof v>) => setV(x => ({ ...x, ...p }))
  const apply = () => {
    const line = lineFromMode(mode, at)
    exec(core.setParagraphAttrs({ align: v.align, indentLeft: v.left, indentRight: v.right, indentFirstLine: special === 'none' ? 0 : special === 'firstLine' ? specialBy : -specialBy,
      spaceBefore: v.before, spaceAfter: v.after, ...line, contextualSpacing: v.contextual, widowControl: v.widow, keepNext: v.keepNext, keepLines: v.keepLines, pageBreakBefore: v.pageBreakBefore,
      ...(v.outline !== init.outline ? { outlineLevel: v.outline === 9 ? null : v.outline } : {}) }), true, 'text')
  }
  return <Modal title="Paragraph" width={500} onOk={apply} footer={<button type="button" className="btn left" onClick={() => useUi.getState().openDialog({ type: 'tabs' })}>Tabs…</button>}>
    <Tabs tabs={[['indents', 'Indents and Spacing'], ['breaks', 'Line and Page Breaks']]} value={tab} onChange={setTab} />
    {tab === 'indents' ? <>
      <fieldset className="box"><legend>General</legend><div className="grid2">
        <Field label="Alignment:"><select value={v.align} onChange={e => set({ align: e.target.value as typeof v.align })}><option value="left">Left</option><option value="center">Centered</option><option value="right">Right</option><option value="justify">Justified</option></select></Field>
        <Field label="Outline level:"><select value={v.outline} onChange={e => set({ outline: Number(e.target.value) })}>{Array.from({ length: 9 }, (_, i) => <option key={i} value={i}>Level {i + 1}</option>)}<option value={9}>Body Text</option></select></Field>
      </div></fieldset>
      <fieldset className="box"><legend>Indentation</legend><div className="grid2">
        <Field label="Left:"><LengthInput unit={unit} value={v.left} min={-1584} max={1584} onChange={x => x !== null && set({ left: x })} /></Field>
        <Field label="Special:"><select value={special} onChange={e => setSpecial(e.target.value as Special)}><option value="none">(none)</option><option value="firstLine">First line</option><option value="hanging">Hanging</option></select></Field>
        <Field label="Right:"><LengthInput unit={unit} value={v.right} min={-1584} max={1584} onChange={x => x !== null && set({ right: x })} /></Field>
        <Field label="By:"><LengthInput unit={unit} value={special === 'none' ? null : specialBy} allowEmpty min={0} max={1584} onChange={x => x !== null && setSpecialBy(x)} /></Field>
      </div></fieldset>
      <fieldset className="box"><legend>Spacing</legend><div className="grid2">
        <Field label="Before:"><LengthInput unit="pt" value={v.before} min={0} max={1584} digits={1} onChange={x => x !== null && set({ before: x })} /></Field>
        <Field label="Line spacing:"><select value={mode} onChange={e => { const m = e.target.value as LineMode; setMode(m); if (m === 'exact' || m === 'atLeast') setAt(v.lineRule === 'auto' ? 12 : at); else if (m === 'multiple') setAt(3) }}><option value="single">Single</option><option value="1.5">1.5 lines</option><option value="double">Double</option><option value="atLeast">At least</option><option value="exact">Exactly</option><option value="multiple">Multiple</option></select></Field>
        <Field label="After:"><LengthInput unit="pt" value={v.after} min={0} max={1584} digits={1} onChange={x => x !== null && set({ after: x })} /></Field>
        <Field label="At:">{mode === 'multiple' ? <input type="number" min={0.06} max={132} step={0.05} value={at} onChange={e => setAt(Number(e.target.value))} /> : mode === 'exact' || mode === 'atLeast' ? <LengthInput unit="pt" value={at} min={0} max={1584} digits={1} onChange={x => x !== null && setAt(x)} /> : <input disabled value="" />}</Field>
      </div>
        <label className="check"><input type="checkbox" checked={Boolean(v.contextual)} onChange={e => set({ contextual: e.target.checked })} />Don't add space between paragraphs of the same style</label>
      </fieldset>
    </> : <fieldset className="box"><legend>Pagination</legend>
      <label className="check block"><input type="checkbox" checked={Boolean(v.widow)} onChange={e => set({ widow: e.target.checked })} />Widow/Orphan control</label>
      <label className="check block"><input type="checkbox" checked={Boolean(v.keepNext)} onChange={e => set({ keepNext: e.target.checked })} />Keep with next</label>
      <label className="check block"><input type="checkbox" checked={Boolean(v.keepLines)} onChange={e => set({ keepLines: e.target.checked })} />Keep lines together</label>
      <label className="check block"><input type="checkbox" checked={Boolean(v.pageBreakBefore)} onChange={e => set({ pageBreakBefore: e.target.checked })} />Page break before</label>
    </fieldset>}
    <div className="para-preview" aria-hidden="true">
      <div className="pp-gray" />
      <div className="pp-lines" style={{ marginLeft: Math.max(0, v.left / 4), marginRight: Math.max(0, v.right / 4), marginTop: v.before / 4, marginBottom: v.after / 4, textAlign: v.align === 'justify' ? 'justify' : v.align }}>
        {[0, 1, 2].map(i => <i key={i} style={{ marginLeft: i === 0 && special === 'firstLine' ? specialBy / 4 : i > 0 && special === 'hanging' ? specialBy / 4 : 0, marginBottom: (lineFromMode(mode, at).lineRule === 'auto' ? lineFromMode(mode, at).lineSpacing : 1) * 3 }} />)}
      </div>
      <div className="pp-gray" />
    </div>
  </Modal>
}

// ---------------------------------------------------------------------------
// Tabs
// ---------------------------------------------------------------------------
export function TabsDialog(): JSX.Element {
  const unit = unitOf()
  const para = core.paragraphAt(editingState())
  const [tabs, setTabs] = useState<TabStop[]>(((para?.node.attrs.tabs as TabStop[] | null) ?? []).slice().sort((a, b) => a.pos - b.pos))
  const [pos, setPos] = useState<number | null>(null)
  const [align, setAlign] = useState<TabStop['align']>('left')
  const [leader, setLeader] = useState<TabStop['leader']>('none')
  const [sel, setSel] = useState(-1)
  const defaultStop = docAttrs(docState().doc).settings.defaultTabStop
  const add = () => { if (pos === null) return; setTabs(t => [...t.filter(x => Math.abs(x.pos - pos) > 0.5), { pos, align, leader }].sort((a, b) => a.pos - b.pos)) }
  return <Modal title="Tabs" width={420} onOk={() => { exec(core.setParagraphAttrs({ tabs: tabs.length ? tabs : null }), true, 'text') }}>
    <div className="row gap" style={{ alignItems: 'flex-start' }}>
      <div className="flex">
        <Field label="Tab stop position:"><LengthInput unit={unit} value={pos} allowEmpty min={0} max={1584} onChange={setPos} /></Field>
        <div className="list-box" style={{ height: 120 }} role="listbox" aria-label="Tab stops">{tabs.map((t, i) => <div key={i} role="option" aria-selected={sel === i} className={`list-item ${sel === i ? 'active' : ''}`} onClick={() => { setSel(i); setPos(t.pos); setAlign(t.align); setLeader(t.leader) }}>{formatLength(t.pos, unit)} · {t.align}{t.leader !== 'none' ? ` · ${t.leader}` : ''}</div>)}</div>
      </div>
      <div className="flex">
        <div className="muted small">Default tab stops: {formatLength(defaultStop, unit)}</div>
        <fieldset className="box"><legend>Alignment</legend>{(['left', 'center', 'right', 'decimal', 'bar'] as const).map(a => <label key={a} className="check block"><input type="radio" name="tab-align" checked={align === a} onChange={() => setAlign(a)} />{a[0].toUpperCase() + a.slice(1)}</label>)}</fieldset>
        <fieldset className="box"><legend>Leader</legend>{([['none', '1 None'], ['dot', '2 .......'], ['hyphen', '3 -------'], ['underscore', '4 ______']] as const).map(([l, label]) => <label key={l} className="check block"><input type="radio" name="tab-leader" checked={leader === l} onChange={() => setLeader(l)} />{label}</label>)}</fieldset>
      </div>
    </div>
    <div className="row gap"><button type="button" className="btn" disabled={pos === null} onClick={add}>Set</button><button type="button" className="btn" disabled={sel < 0} onClick={() => { setTabs(t => t.filter((_, i) => i !== sel)); setSel(-1) }}>Clear</button><button type="button" className="btn" disabled={!tabs.length} onClick={() => { setTabs([]); setSel(-1) }}>Clear All</button></div>
  </Modal>
}

// ---------------------------------------------------------------------------
// Borders and Shading (paragraph)
// ---------------------------------------------------------------------------
const EDGES = ['top', 'bottom', 'left', 'right', 'between'] as const
export function BordersDialog(): JSX.Element {
  const para = core.paragraphAt(editingState())
  const [borders, setBorders] = useState<Borders>({ ...((para?.node.attrs.borders as Borders | null) ?? {}) })
  const [shading, setShading] = useState<string | null>((para?.node.attrs.shading as string | null) ?? null)
  const [style, setStyle] = useState<BorderStyle>('single')
  const [color, setColor] = useState('#000000')
  const [width, setWidth] = useState(0.5)
  const edge: BorderEdge = { style, width, color, space: 1 }
  const setting = (k: 'none' | 'box' | 'shadow') => setBorders(k === 'none' ? {} : { top: edge, bottom: edge, left: edge, right: edge })
  const toggle = (k: typeof EDGES[number]) => setBorders(b => { const n = { ...b }; if (n[k]) delete n[k]; else n[k] = edge; return n })
  const css = (e?: BorderEdge) => e && e.style !== 'none' ? `${Math.max(1, e.width * 1.33)}px ${e.style === 'double' ? 'double' : e.style === 'dotted' ? 'dotted' : e.style === 'dashed' ? 'dashed' : 'solid'} ${e.color}` : '1px dashed transparent'
  return <Modal title="Borders and Shading" width={520} onOk={() => { exec(core.setParagraphAttrs({ borders: Object.keys(borders).length ? borders : null, shading }), true, 'text') }}>
    <div className="row gap" style={{ alignItems: 'flex-start' }}>
      <fieldset className="box"><legend>Setting</legend>
        <button type="button" className="btn" onClick={() => setting('none')}>None</button>
        <button type="button" className="btn" onClick={() => setting('box')}>Box</button>
      </fieldset>
      <fieldset className="box flex"><legend>Line</legend>
        <Field label="Style:"><select value={style} onChange={e => setStyle(e.target.value as BorderStyle)}>{(['single', 'double', 'dotted', 'dashed', 'thick'] as const).map(s => <option key={s} value={s}>{s}</option>)}</select></Field>
        <Field label="Color:"><ColorInput value={color} onChange={c => setColor(c ?? '#000000')} /></Field>
        <Field label="Width:"><select value={width} onChange={e => setWidth(Number(e.target.value))}>{[0.25, 0.5, 0.75, 1, 1.5, 2.25, 3, 4.5, 6].map(w => <option key={w} value={w}>{w} pt</option>)}</select></Field>
      </fieldset>
      <fieldset className="box"><legend>Preview — click edges</legend>
        <div className="border-preview">
          <div className="border-box" style={{ borderTop: css(borders.top), borderBottom: css(borders.bottom), borderLeft: css(borders.left), borderRight: css(borders.right), background: shading ?? '#fff' }}>
            <span className="muted small">Paragraph</span>
          </div>
          <div className="swatch-row">{EDGES.map(k => <button type="button" key={k} className="edge-btn" aria-pressed={Boolean(borders[k])} onClick={() => toggle(k)}>{k}</button>)}</div>
        </div>
      </fieldset>
    </div>
    <fieldset className="box"><legend>Shading</legend><Field label="Fill:" inline><ColorInput value={shading} allowNone noneLabel="No Color" onChange={setShading} /></Field></fieldset>
  </Modal>
}

// ---------------------------------------------------------------------------
// Define new bullet / number format
// ---------------------------------------------------------------------------
export function NumberingDialog({ kind }: { kind: 'bullet' | 'ordered' }): JSX.Element {
  const [glyph, setGlyph] = useState('➤')
  const [format, setFormat] = useState<NumFormat>('decimal')
  const [text, setText] = useState('%1.')
  const [start, setStart] = useState(1)
  const [align, setAlign] = useState<'left' | 'center' | 'right'>('left')
  const ok = () => {
    let def: NumberingDef
    if (kind === 'bullet') {
      if (!glyph.trim()) { toast('Enter a bullet character.'); return false }
      def = { id: newId('num'), kind: 'bullet', name: `Bullet ${glyph}`, levels: bulletLevels().map((l, i) => i === 0 ? { ...l, text: [...glyph.trim()][0], font: undefined, align } : l) }
    } else {
      if (!text.includes('%1')) { toast('The number format must include the level number (%1).'); return false }
      def = { id: newId('num'), kind: 'ordered', name: text, levels: orderedLevels().map((l, i) => i === 0 ? { ...l, format, text, start, align } : l) }
    }
    applyListDef(def)
    return true
  }
  const sample = (n: number) => kind === 'bullet' ? [...glyph][0] ?? '' : text.replace('%1', format === 'upperRoman' ? ['I', 'II', 'III'][n] : format === 'lowerRoman' ? ['i', 'ii', 'iii'][n] : format === 'upperLetter' ? 'ABC'[n] : format === 'lowerLetter' ? 'abc'[n] : format === 'decimalZero' ? `0${start + n}` : String(start + n))
  return <Modal title={kind === 'bullet' ? 'Define New Bullet' : 'Define New Number Format'} width={380} onOk={ok}>
    {kind === 'bullet'
      ? <Field label="Bullet character:"><div className="row gap">{['➤', '✓', '★', '♦', '▶', '❖', '→', '◉', '☐'].map(g => <button type="button" key={g} className={`btn sym ${glyph === g ? 'primary' : ''}`} onClick={() => setGlyph(g)}>{g}</button>)}<input value={glyph} maxLength={2} onChange={e => setGlyph(e.target.value)} style={{ width: 40 }} aria-label="Custom bullet" /></div></Field>
      : <><Field label="Number style:"><select value={format} onChange={e => setFormat(e.target.value as NumFormat)}><option value="decimal">1, 2, 3, …</option><option value="decimalZero">01, 02, 03, …</option><option value="upperRoman">I, II, III, …</option><option value="lowerRoman">i, ii, iii, …</option><option value="upperLetter">A, B, C, …</option><option value="lowerLetter">a, b, c, …</option></select></Field>
        <Field label="Number format (%1 = number):"><input value={text} onChange={e => setText(e.target.value)} /></Field>
        <Field label="Start at:"><input type="number" min={0} max={32767} value={start} onChange={e => setStart(Number(e.target.value) || 0)} /></Field></>}
    <Field label="Alignment:"><select value={align} onChange={e => setAlign(e.target.value as typeof align)}><option value="left">Left</option><option value="center">Centered</option><option value="right">Right</option></select></Field>
    <fieldset className="box"><legend>Preview</legend>{[0, 1, 2].map(i => <div key={i} className="list-preview"><b>{sample(i)}</b><i /></div>)}</fieldset>
  </Modal>
}

// ---------------------------------------------------------------------------
// Style (new / modify)
// ---------------------------------------------------------------------------
export function StyleDialog({ mode, styleId, fromSelection }: { mode: 'new' | 'modify'; styleId?: string; fromSelection?: boolean }): JSX.Element {
  const unit = unitOf()
  const sheet = docAttrs(docState().doc).styles
  const existing = mode === 'modify' ? findStyle(sheet, styleId) : undefined
  const f = core.formattingAt(docState())
  const [name, setName] = useState(existing?.name ?? 'Style1')
  const [type, setType] = useState<StyleDef['type']>(existing?.type ?? 'paragraph')
  const [basedOn, setBasedOn] = useState(existing?.basedOn ?? (mode === 'new' ? f.styleId : ''))
  const [next, setNext] = useState(existing?.next ?? existing?.id ?? '')
  const baseRun = mode === 'new' && fromSelection ? { fontFamily: f.fontFamily, fontSize: f.fontSize, bold: f.bold, italic: f.italic, color: f.color, underline: f.underline } : {}
  const [run, setRun] = useState<RunProps>({ ...(existing?.run ?? {}), ...baseRun })
  const [para, setPara] = useState<ParaProps>({ ...(existing?.para ?? {}), ...(mode === 'new' && fromSelection ? { align: f.align, spaceBefore: f.spaceBefore, spaceAfter: f.spaceAfter, lineSpacing: f.lineSpacing, lineRule: f.lineRule as ParaProps['lineRule'], indentLeft: f.indentLeft } : {}) })
  const [quick, setQuick] = useState(existing?.quick ?? true)
  const resolved = { ...resolveParagraphStyle(sheet, basedOn || 'Normal').run, ...run }
  const sameType = sheet.styles.filter(s => s.type === type && s.id !== existing?.id)
  const ok = () => {
    const trimmed = name.trim()
    if (!trimmed) { toast('Enter a style name.'); return false }
    if (sheet.styles.some(s => s.name.toLowerCase() === trimmed.toLowerCase() && s.id !== existing?.id)) { toast('A style with this name already exists.'); return false }
    const clean = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '' && !(typeof v === 'number' && Number.isNaN(v)))) as T
    if (existing) return exec(core.updateStyle(existing.id, { name: trimmed, basedOn: basedOn || undefined, next: next || undefined, run: clean(run), para: type === 'paragraph' ? clean(para) : undefined, quick }))
    const id = trimmed.replace(/[^A-Za-z0-9]/g, '') || newId('style')
    const uniqueId = sheet.styles.some(s => s.id === id) ? `${id}${Date.now().toString(36)}` : id
    const def: StyleDef = { id: uniqueId, name: trimmed, type, basedOn: basedOn || undefined, next: type === 'paragraph' ? (next || uniqueId) : undefined, run: clean(run), para: type === 'paragraph' ? clean(para) : undefined, quick, priority: 25 }
    if (!exec(core.createStyle(def), false)) return false
    if (fromSelection) exec(core.applyStyle(uniqueId))
    return true
  }
  return <Modal title={mode === 'new' ? 'Create New Style from Formatting' : `Modify Style — ${existing?.name ?? ''}`} width={540} onOk={ok}>
    <fieldset className="box"><legend>Properties</legend><div className="grid2">
      <Field label="Name:"><input value={name} onChange={e => setName(e.target.value)} /></Field>
      <Field label="Style type:"><select value={type} disabled={mode === 'modify'} onChange={e => setType(e.target.value as StyleDef['type'])}><option value="paragraph">Paragraph</option><option value="character">Character</option></select></Field>
      <Field label="Style based on:"><select value={basedOn} onChange={e => setBasedOn(e.target.value)}><option value="">(no style)</option>{sameType.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
      {type === 'paragraph' && <Field label="Style for following paragraph:"><select value={next} onChange={e => setNext(e.target.value)}><option value="">(this style)</option>{sheet.styles.filter(s => s.type === 'paragraph').map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>}
    </div></fieldset>
    <fieldset className="box"><legend>Formatting</legend>
      <div className="row gap wrap">
        <input list="style-fonts" aria-label="Font" value={run.fontFamily ?? ''} placeholder={resolved.fontFamily} onChange={e => setRun({ ...run, fontFamily: e.target.value || undefined })} style={{ width: 150 }} />
        <datalist id="style-fonts">{useFonts.getState().fonts.map(x => <option key={x} value={x} />)}</datalist>
        <input aria-label="Size" value={run.fontSize ?? ''} placeholder={String(resolved.fontSize ?? '')} onChange={e => setRun({ ...run, fontSize: parseFontSize(e.target.value) ?? undefined })} style={{ width: 50 }} />
        <button type="button" className={`btn sym ${run.bold ? 'primary' : ''}`} aria-pressed={Boolean(run.bold)} onClick={() => setRun({ ...run, bold: !run.bold })}><b>B</b></button>
        <button type="button" className={`btn sym ${run.italic ? 'primary' : ''}`} aria-pressed={Boolean(run.italic)} onClick={() => setRun({ ...run, italic: !run.italic })}><i>I</i></button>
        <button type="button" className={`btn sym ${run.underline && run.underline !== 'none' ? 'primary' : ''}`} onClick={() => setRun({ ...run, underline: run.underline && run.underline !== 'none' ? 'none' : 'single' })}><u>U</u></button>
        <ColorInput ariaLabel="Font color" value={run.color ?? null} allowNone onChange={c => setRun({ ...run, color: c ?? undefined })} />
      </div>
      {type === 'paragraph' && <div className="row gap wrap">
        <select aria-label="Alignment" value={para.align ?? ''} onChange={e => setPara({ ...para, align: (e.target.value || undefined) as ParaProps['align'] })}><option value="">(inherit alignment)</option><option value="left">Left</option><option value="center">Center</option><option value="right">Right</option><option value="justify">Justify</option></select>
        <Field label="Before" inline><LengthInput unit="pt" value={para.spaceBefore ?? null} allowEmpty min={0} max={1584} width={64} onChange={x => setPara({ ...para, spaceBefore: x ?? undefined })} /></Field>
        <Field label="After" inline><LengthInput unit="pt" value={para.spaceAfter ?? null} allowEmpty min={0} max={1584} width={64} onChange={x => setPara({ ...para, spaceAfter: x ?? undefined })} /></Field>
        <Field label="Indent" inline><LengthInput unit={unit} value={para.indentLeft ?? null} allowEmpty min={-1584} max={1584} width={64} onChange={x => setPara({ ...para, indentLeft: x ?? undefined })} /></Field>
        <select aria-label="Line spacing" value={para.lineSpacing ?? ''} onChange={e => setPara({ ...para, lineSpacing: e.target.value ? Number(e.target.value) : undefined, lineRule: 'auto' })}><option value="">(inherit spacing)</option><option value="1">Single</option><option value="1.15">1.15</option><option value="1.5">1.5</option><option value="2">Double</option></select>
      </div>}
      <div className="font-preview style-preview"><span style={runPreviewCss(resolved)}>{name || 'Sample'} — The quick brown fox jumps over the lazy dog.</span></div>
    </fieldset>
    <label className="check"><input type="checkbox" checked={quick} onChange={e => setQuick(e.target.checked)} />Add to the Styles gallery</label>
  </Modal>
}

// ---------------------------------------------------------------------------
// Columns
// ---------------------------------------------------------------------------
export function ColumnsDialog(): JSX.Element {
  const unit = unitOf()
  const sec = core.sectionAt(docState())?.node.attrs as SectionAttrs | undefined
  const [count, setCount] = useState(sec?.columns.count ?? 1)
  const [space, setSpace] = useState(sec?.columns.space ?? 36)
  const [separator, setSeparator] = useState(sec?.columns.separator ?? false)
  const [scope, setScope] = useState<'section' | 'all'>('section')
  const textWidth = sec ? sec.pageWidth - sec.margins.left - sec.margins.right : 468
  const colWidth = (textWidth - space * (count - 1)) / count
  return <Modal title="Columns" width={400} onOk={() => {
    if (colWidth < 36) { toast('Columns must be at least 0.5" wide. Reduce the number of columns or the spacing.'); return false }
    const patch = { columns: { count, space, separator } }
    return exec(scope === 'all' ? core.setAllSectionAttrs(patch) : core.setSectionAttrs(patch))
  }}>
    <fieldset className="box"><legend>Presets</legend><div className="row gap">{[1, 2, 3].map(n => <button type="button" key={n} className={`btn col-preset ${count === n ? 'primary' : ''}`} onClick={() => setCount(n)}>{['One', 'Two', 'Three'][n - 1]}</button>)}</div></fieldset>
    <div className="grid2">
      <Field label="Number of columns:"><input type="number" min={1} max={13} value={count} onChange={e => setCount(Math.max(1, Math.min(13, Number(e.target.value) || 1)))} /></Field>
      <Field label="Spacing:"><LengthInput unit={unit} value={space} min={0} max={720} onChange={x => x !== null && setSpace(x)} /></Field>
      <Field label="Column width:"><input disabled value={formatLength(Math.max(0, colWidth), unit)} /></Field>
      <Field label="Apply to:"><select value={scope} onChange={e => setScope(e.target.value as 'section' | 'all')}><option value="section">This section</option><option value="all">Whole document</option></select></Field>
    </div>
    <label className="check"><input type="checkbox" checked={separator} onChange={e => setSeparator(e.target.checked)} />Line between</label>
    <div className="columns-preview">{Array.from({ length: count }, (_, i) => <div key={i} style={{ borderRight: separator && i < count - 1 ? '1px solid #999' : undefined }}>{[0, 1, 2, 3, 4].map(k => <i key={k} />)}</div>)}</div>
  </Modal>
}
