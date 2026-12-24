/** Design > Page Borders (Word's Borders and Shading > Page Border). */
import { useMemo, useState, type JSX } from 'react'
import * as core from '@core/commands'
import type { PageBorders, PageBorderSide, SectionAttrs } from '@core/model/schema'
import { docState } from '@renderer/commands/focus'
import { PAGE_BORDER_STYLES, pageBordersSvg, type BorderSideName } from '@renderer/editor/layout/pageBorders'
import { ColorField } from './ColorField'
import { tryExec } from './LayoutDialogs'
import { Field, Modal } from './Modal'

const SIDES: BorderSideName[] = ['top', 'bottom', 'left', 'right'], WIDTHS = [0.25, 0.5, 0.75, 1, 1.5, 2.25, 3, 4.5, 6]
type Setting = 'none' | 'box' | 'shadow' | 'custom'
const Glyph = ({ kind }: { kind: Setting }) => <svg width="26" height="30" viewBox="0 0 26 30" aria-hidden="true"><rect x="1" y="1" width="24" height="28" fill="#fff" stroke="#ccc" />{kind === 'custom' ? <path d="M5 5V25H21" fill="none" stroke="#333" strokeWidth="1.6" /> : kind !== 'none' && <><rect x="5" y="5" width="15" height="19" fill="none" stroke="#333" strokeWidth="1.4" />{kind === 'shadow' && <path d="M7 25.4H21.4V7" fill="none" stroke="#333" strokeWidth="2.4" />}</>}</svg>

export function PageBordersDialog(): JSX.Element {
  const sec = useMemo(() => { const s = docState(); return (core.sectionAt(s)?.node.attrs ?? s.doc.firstChild!.attrs) as SectionAttrs }, []), old = sec.pageBorders, first = old && SIDES.map(s => old[s]).find(Boolean)
  const [style, setStyle] = useState(first?.style ?? 'single'), [width, setWidth] = useState(first?.width ?? 1), [color, setColor] = useState(first?.color ?? '#000000'), [space, setSpace] = useState(first?.space ?? 24)
  const [on, setOn] = useState<Record<BorderSideName, boolean>>(() => Object.fromEntries(SIDES.map(s => [s, !!old?.[s]])) as Record<BorderSideName, boolean>), [shadow, setShadow] = useState(!!old?.shadow)
  // Sides that the dialog did not touch keep their own line (imported borders may differ per side).
  const [own, setOwn] = useState<Partial<Record<BorderSideName, PageBorderSide>>>(() => Object.fromEntries(SIDES.flatMap(s => old?.[s] ? [[s, old[s]!]] : [])))
  const [offsetFrom, setFrom] = useState<PageBorders['offsetFrom']>(old?.offsetFrom ?? 'page'), [display, setDisplay] = useState<PageBorders['display']>(old?.display ?? 'allPages'), [scope, setScope] = useState<'document' | 'section'>('document')
  const many = docState().doc.childCount > 1, all = SIDES.every(s => on[s]), none = !SIDES.some(s => on[s]), setting: Setting = none ? 'none' : all ? shadow ? 'shadow' : 'box' : 'custom'
  const side = (s: BorderSideName): PageBorderSide => own[s] ?? { style, width, color, space }
  const borders: PageBorders | null = none ? null : { offsetFrom, display, ...Object.fromEntries(SIDES.map(s => [s, on[s] ? side(s) : null])), ...(shadow && all ? { shadow: true } : {}) }
  const change = (patch: Partial<PageBorderSide>) => { if (patch.style) setStyle(patch.style); if (patch.width) setWidth(patch.width); if (patch.color) setColor(patch.color); if (patch.space !== undefined) setSpace(patch.space); setOwn(o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { ...v!, ...patch }]))); if (none) setOn({ top: true, bottom: true, left: true, right: true }) }
  const choose = (s: Setting) => { if (s === 'custom') return; const v = s !== 'none'; setOn({ top: v, bottom: v, left: v, right: v }); setShadow(s === 'shadow') }
  // The preview page is small, so lines and distances are drawn a little larger than to scale.
  const W = 150, H = Math.round(W * sec.pageHeight / sec.pageWidth), k = W / (sec.pageWidth * 96 / 72), m = (v: number) => v * 96 / 72 * k, thin = (s: PageBorderSide | null | undefined) => s && { ...s, width: Math.max(0.5, s.width * 0.6), space: s.space * k * 1.3 }
  const small = borders && { ...borders, top: thin(borders.top), bottom: thin(borders.bottom), left: thin(borders.left), right: thin(borders.right) }
  const svg = small ? pageBordersSvg(small, { width: W, height: H, marginLeft: m(sec.margins.left), marginRight: m(sec.margins.right), textTop: m(sec.margins.top), textBottom: m(sec.margins.bottom) }) : ''
  return <Modal title="Page Borders" width={620} onOk={() => tryExec(core.setPageBorders(borders, scope))}>
    <div className="pb-cols">
      <div className="pb-settings" role="group" aria-label="Setting"><span className="field-label">Setting:</span>{([['none', 'None'], ['box', 'Box'], ['shadow', 'Shadow'], ['custom', 'Custom']] as const).map(([id, label]) => <button key={id} type="button" aria-pressed={setting === id} onClick={() => choose(id)} title={id === 'custom' ? 'Turn single sides on or off in the preview' : undefined}><Glyph kind={id} />{label}</button>)}</div>
      <div className="col gap">
        <span className="field-label">Style:</span>
        <div className="list-box pb-styles" role="listbox" aria-label="Line style">{PAGE_BORDER_STYLES.map(s => <div key={s.id} role="option" aria-selected={style === s.id} aria-label={s.label} title={s.label} className={`list-item ${style === s.id ? 'active' : ''}`} onClick={() => change({ style: s.id })}>
          <svg height="16" viewBox="0 0 150 16" preserveAspectRatio="none" dangerouslySetInnerHTML={{ __html: pageBordersSvg({ offsetFrom: 'page', display: 'allPages', top: { style: s.id, width: 1.5, color: '#000000', space: 3 } }, { width: 150, height: 16, marginLeft: 0, marginRight: 0, textTop: 0, textBottom: 0 }).replace(/^<svg[^>]*>|<\/svg>$/g, '') }} /></div>)}</div>
        <div className="row gap"><Field label="Color:"><ColorField label="Border color" value={color} onChange={c => c && change({ color: c })} /></Field>
          <Field label="Width:"><select value={width} onChange={e => change({ width: Number(e.target.value) })}>{[...new Set([...WIDTHS, width])].sort((a, b) => a - b).map(w => <option key={w} value={w}>{w} pt</option>)}</select></Field></div>
        <div className="row gap"><Field label="Distance:"><input type="number" min={0} max={31} value={space} onChange={e => change({ space: Math.min(31, Math.max(0, Number(e.target.value) || 0)) })} /></Field>
          <Field label="Measure from:"><select value={offsetFrom} onChange={e => { const v = e.target.value as 'page' | 'text'; setFrom(v); change({ space: v === 'page' ? 24 : 4 }) }}><option value="page">Edge of page</option><option value="text">Text</option></select></Field></div>
      </div>
      <div className="col gap">
        <span className="field-label">Preview: click a side to add or remove it</span>
        <div className="dlg-paper pb-preview" style={{ height: H }}><svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Page preview">
          {Array.from({ length: Math.max(1, Math.floor((H - m(sec.margins.top + sec.margins.bottom)) / 7)) }, (_, i) => <rect key={i} x={m(sec.margins.left)} y={m(sec.margins.top) + i * 7 + 2} width={(W - m(sec.margins.left + sec.margins.right)) * (i % 5 === 4 ? 0.6 : 1)} height="2" fill="#c9c9c9" />)}
          <g dangerouslySetInnerHTML={{ __html: svg.replace(/^<svg[^>]*>|<\/svg>$/g, '') }} /></svg></div>
        <div className="pb-edges">{SIDES.map(s => <button key={s} type="button" className="edge-btn" aria-pressed={on[s]} onClick={() => { setOn({ ...on, [s]: !on[s] }); setOwn(({ [s]: _gone, ...rest }) => rest) }}>{s[0].toUpperCase() + s.slice(1)}</button>)}</div>
      </div>
    </div>
    <div className="grid2">
      <Field label="Apply to:"><select value={scope} onChange={e => setScope(e.target.value as 'document' | 'section')}><option value="document">Whole document</option>{many && <option value="section">This section</option>}</select></Field>
      <Field label="Show on:"><select value={display} onChange={e => setDisplay(e.target.value as PageBorders['display'])}><option value="allPages">All pages</option><option value="firstPage">First page only</option><option value="notFirstPage">All pages except the first</option></select></Field>
    </div>
  </Modal>
}
