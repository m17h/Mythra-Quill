/** Format Picture / Format Shape: every appearance setting with exact values and a preview. */
import { useMemo, useState, type JSX, type ReactNode } from 'react'
import * as core from '@core/commands'
import type { ArrowEnd, ObjectEffects, ShapeOptions, ShapeTextStyle } from '@core/model/schema'
import { isLineKind, isOpenKind } from '@core/model/shapeGeometry'
import { editingState, exec } from '@renderer/commands/focus'
import { selectedObject } from '@renderer/commands/actions/common'
import { hasShapeText, type ShapeRenderAttrs } from '@renderer/editor/picture'
import { useSettings } from '@renderer/state/settings'
import { toast } from '@renderer/state/ui'
import { PictureThumb, ShapeThumb } from '@renderer/toolbar/visualGalleries'
import { ColorField } from './ColorField'
import { LengthInput, Modal, Tabs } from './Modal'

type Tab = 'fill' | 'effects' | 'picture' | 'size' | 'text'
type Attrs = Record<string, unknown>
const Row = ({ label, children }: { label: string; children: ReactNode }) => <div className="fmt-row"><span>{label}</span><span className="range">{children}</span></div>
const Range = ({ label, value, min, max, step = 1, onChange }: { label: string; value: number; min: number; max: number; step?: number; onChange: (n: number) => void }) =>
  <Row label={label}><input type="range" aria-label={label} min={min} max={max} step={step} value={value} onChange={e => onChange(Number(e.target.value))} /><input type="number" aria-label={label} min={min} max={max} step={step} value={value} onChange={e => { const n = Number(e.target.value); if (Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n))) }} /></Row>

export function FormatObjectDialog({ tab: start }: { tab?: string }): JSX.Element {
  const obj = useMemo(() => selectedObject(editingState()), []), image = obj?.node.type.name === 'image', unit = useSettings.getState().unit
  const [a, setA] = useState<Attrs>(() => obj?.node.attrs ?? {}), tabs: [Tab, string][] = image ? [['picture', 'Picture'], ['fill', 'Border'], ['effects', 'Effects'], ['size', 'Size and Crop']] : [['fill', 'Fill and Line'], ['effects', 'Effects'], ['size', 'Size'], ...(hasShapeText(String(a.kind)) ? [['text', 'Text'] as [Tab, string]] : [])]
  const [tab, setTab] = useState<Tab>(tabs.some(t => t[0] === start) ? start as Tab : tabs[0][0]), [lock, setLock] = useState(image)
  const e = (a.effects ?? {}) as ObjectEffects, o = (a.options ?? {}) as ShapeOptions, t = (a.textStyle ?? {}) as ShapeTextStyle, border = a.border as { width: number; color: string; style?: string } | null, line = !image && isLineKind(String(a.kind)), open = !image && isOpenKind(String(a.kind)), crop = (a.crop ?? {}) as Record<string, number>
  const set = (p: Attrs) => setA(x => ({ ...x, ...p })), fx = (p: ObjectEffects) => set({ effects: core.mergeEffects(e, p) }), opt = (p: ShapeOptions) => { const n = Object.fromEntries(Object.entries({ ...o, ...p }).filter(([, v]) => v !== undefined && v !== 'solid')); set({ options: Object.keys(n).length ? n : null }) }, txt = (p: ShapeTextStyle) => set({ textStyle: { ...t, ...p } })
  const length = (label: string, value: number, onChange: (v: number) => void, min = 0, max = 1584) => <Row label={label}><LengthInput unit={unit} value={value} min={min} max={max} ariaLabel={label} width={90} onChange={v => { if (v !== null) onChange(v) }} /></Row>
  const w = Number(a.width) || 100, h = Number(a.height) || 75, flat = String(a.fill), solid = /^#/.test(flat), sh = e.shadow
  const ok = () => { if (!obj) return true; try { return exec(core.patchObject(obj.pos, old => Object.fromEntries(Object.entries(a).filter(([k, v]) => v !== old[k]))), true, 'text') } catch (err) { toast(err instanceof Error ? err.message : String(err), 6000); return false } }
  const cropSide = (side: 'left' | 'right' | 'top' | 'bottom', label: string) => <Range label={label} value={crop[side] ?? 0} min={0} max={95} step={0.5} onChange={v => {
    // The picture keeps its scale: cropping changes the visible size.
    const next = { top: 0, right: 0, bottom: 0, left: 0, ...crop, [side]: v }, part = (c: Record<string, number>, x: string, y: string) => 1 - ((c[x] ?? 0) + (c[y] ?? 0)) / 100
    if (part(next, 'left', 'right') < 0.04 || part(next, 'top', 'bottom') < 0.04) return
    set({ crop: Object.values(next).some(Boolean) ? next : null, width: Math.round(w * part(next, 'left', 'right') / part(crop, 'left', 'right') * 10) / 10, height: Math.round(h * part(next, 'top', 'bottom') / part(crop, 'top', 'bottom') * 10) / 10 })
  }} />
  return <Modal title={image ? 'Format Picture' : 'Format Shape'} width={640} onOk={ok} okDisabled={!obj}>
    <Tabs tabs={tabs} value={tab} onChange={setTab} />
    <div className="dlg-side" style={{ minHeight: 300, gridTemplateColumns: 'minmax(0, 1fr) auto' }}>
      <div className="col gap">
        {tab === 'picture' && <>
          <Range label="Brightness (%)" value={(e.brightness ?? 100) - 100} min={-100} max={100} onChange={v => fx({ brightness: v + 100 })} />
          <Range label="Contrast (%)" value={(e.contrast ?? 100) - 100} min={-100} max={100} onChange={v => fx({ contrast: v + 100 })} />
          <Range label="Saturation (%)" value={e.saturation ?? 100} min={0} max={200} onChange={v => fx({ saturation: v })} />
          <Range label="Transparency (%)" value={Math.round((1 - (e.opacity ?? 1)) * 100)} min={0} max={100} onChange={v => fx({ opacity: (100 - v) / 100 })} />
          <Row label="Recolor"><select aria-label="Recolor" value={e.grayscale ? 'grayscale' : e.sepia ? 'sepia' : e.recolor ? 'custom' : 'none'} onChange={x => { const v = x.target.value; fx({ grayscale: v === 'grayscale', sepia: v === 'sepia', recolor: v === 'custom' ? e.recolor ?? { dark: '#0e2841', light: '#ffffff' } : null }) }}><option value="none">None</option><option value="grayscale">Grayscale</option><option value="sepia">Sepia</option><option value="custom">Two colors</option></select>
            {e.recolor && <><ColorField label="Dark parts" value={e.recolor.dark} onChange={c => c && fx({ recolor: { ...e.recolor!, dark: c } })} /><ColorField label="Light parts" value={e.recolor.light} onChange={c => c && fx({ recolor: { ...e.recolor!, light: c } })} /></>}</Row>
          <button type="button" className="btn small-btn" style={{ alignSelf: 'flex-start' }} onClick={() => fx({ brightness: 100, contrast: 100, saturation: 100, opacity: 1, grayscale: false, sepia: false, recolor: null })}>Reset picture colors</button>
        </>}
        {tab === 'fill' && !image && !open && <fieldset className="box"><legend>Fill</legend>
          <Row label="Fill"><select aria-label="Fill" value={e.gradient ? 'gradient' : solid ? 'solid' : 'none'} onChange={x => { const v = x.target.value, base = solid ? flat : e.gradient?.to ?? '#156082'; set({ fill: v === 'none' ? 'none' : base, effects: core.mergeEffects(e, { gradient: v === 'gradient' ? core.gradientPresets(base)[0].gradient : null }) }) }}><option value="none">No fill</option><option value="solid">Solid fill</option><option value="gradient">Gradient fill</option></select>
            {!e.gradient && solid && <ColorField label="Fill color" value={flat} onChange={c => c && set({ fill: c })} />}
            {e.gradient && <><ColorField label="First color" value={e.gradient.from} onChange={c => c && fx({ gradient: { ...e.gradient!, from: c } })} /><ColorField label="Second color" value={e.gradient.to} onChange={c => c && fx({ gradient: { ...e.gradient!, to: c } })} /></>}</Row>
          {e.gradient && <Range label="Angle (°)" value={(e.gradient.angle % 360 + 360) % 360} min={0} max={345} step={15} onChange={v => fx({ gradient: { ...e.gradient!, angle: v } })} />}
          {(solid || e.gradient) && <Range label="Transparency (%)" value={Math.round((1 - (e.opacity ?? 1)) * 100)} min={0} max={100} onChange={v => fx({ opacity: (100 - v) / 100 })} />}
        </fieldset>}
        {tab === 'fill' && <fieldset className="box"><legend>{image ? 'Border' : 'Line'}</legend>
          {image ? <Row label="Color"><ColorField label="Border color" noneLabel="No Outline" value={border?.color ?? null} onChange={c => set({ border: c ? { width: 1, ...border, color: c } : null })} /></Row>
            : <Row label="Color"><ColorField label="Line color" noneLabel={open ? undefined : 'No Outline'} value={/^#/.test(String(a.stroke)) ? String(a.stroke) : null} onChange={c => set({ stroke: c ?? 'none', ...(c && !a.strokeWidth ? { strokeWidth: 1 } : {}) })} /></Row>}
          <Row label="Width (pt)"><input type="number" aria-label="Line width" min={0} max={100} step={0.25} disabled={image && !border} value={image ? border?.width ?? 0 : Number(a.strokeWidth)} onChange={x => { const v = Math.min(100, Math.max(0, Number(x.target.value) || 0)); set(image ? { border: { ...border!, width: v } } : { strokeWidth: v }) }} /></Row>
          <Row label="Dash type">{image ? <select aria-label="Dash type" disabled={!border} value={border?.style ?? 'solid'} onChange={x => set({ border: { ...border!, style: x.target.value } })}><option value="solid">Solid</option><option value="dashed">Dashed</option><option value="dotted">Dotted</option></select>
            : <select aria-label="Dash type" value={o.dash ?? 'solid'} onChange={x => opt({ dash: x.target.value as ShapeOptions['dash'] })}><option value="solid">Solid</option><option value="dot">Round dot</option><option value="dash">Dash</option><option value="dashDot">Dash dot</option><option value="longDash">Long dash</option><option value="longDashDot">Long dash dot</option></select>}</Row>
          {open && (['headEnd', 'tailEnd'] as const).map(k => <Row key={k} label={k === 'headEnd' ? 'Begin arrow' : 'End arrow'}><select aria-label={k === 'headEnd' ? 'Begin arrow' : 'End arrow'} value={o[k] ?? (k === 'tailEnd' && a.kind === 'arrow' ? 'triangle' : 'none')} onChange={x => opt({ [k]: x.target.value as ArrowEnd })}><option value="none">None</option><option value="triangle">Arrow</option><option value="arrow">Open arrow</option><option value="stealth">Stealth arrow</option><option value="diamond">Diamond</option><option value="oval">Oval</option></select></Row>)}
          {image && <Range label="Rounded corners (pt)" value={e.cornerRadius ?? 0} min={0} max={Math.round(Math.min(w, h) / 2)} onChange={v => fx({ cornerRadius: v, shape: null })} />}
        </fieldset>}
        {tab === 'effects' && <>
          <fieldset className="box"><legend>Shadow</legend>
            <Row label="Preset"><select aria-label="Shadow preset" value={core.SHADOW_PRESETS.find(p => JSON.stringify(p.shadow) === JSON.stringify(sh ?? null))?.id ?? 'custom'} onChange={x => { const p = core.SHADOW_PRESETS.find(k => k.id === x.target.value); if (p) fx({ shadow: p.shadow }) }}>{core.SHADOW_PRESETS.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}{sh && <option value="custom">Custom</option>}</select>{sh && <ColorField label="Shadow color" value={sh.color} onChange={c => c && fx({ shadow: { ...sh, color: c } })} />}</Row>
            {sh && <><Range label="Transparency (%)" value={Math.round((1 - sh.opacity) * 100)} min={0} max={100} onChange={v => fx({ shadow: { ...sh, opacity: (100 - v) / 100 } })} /><Range label="Blur (pt)" value={sh.blur} min={0} max={50} step={0.5} onChange={v => fx({ shadow: { ...sh, blur: v } })} />
              <Range label="Across (pt)" value={sh.x} min={-30} max={30} step={0.5} onChange={v => fx({ shadow: { ...sh, x: v } })} /><Range label="Down (pt)" value={sh.y} min={-30} max={30} step={0.5} onChange={v => fx({ shadow: { ...sh, y: v } })} /></>}</fieldset>
          <fieldset className="box"><legend>Glow and soft edges</legend>
            <Range label="Glow size (pt)" value={e.glow?.radius ?? 0} min={0} max={50} onChange={v => fx({ glow: v ? { color: '#156082', ...e.glow, radius: v } : null })} />{e.glow && <Row label="Glow color"><ColorField label="Glow color" value={e.glow.color} onChange={c => c && fx({ glow: { ...e.glow!, color: c } })} /></Row>}
            <Range label="Soft edges (pt)" value={e.softEdges ?? 0} min={0} max={50} onChange={v => fx({ softEdges: v })} /></fieldset>
          <label className="check"><input type="checkbox" checked={!!e.reflection} onChange={x => fx({ reflection: x.target.checked })} />Reflection</label>
        </>}
        {tab === 'size' && <>
          {length('Height', h, v => set({ height: v, ...(lock ? { width: Math.round(v * w / h * 10) / 10 } : {}) }), 1)}{length('Width', w, v => set({ width: v, ...(lock ? { height: Math.round(v * h / w * 10) / 10 } : {}) }), 1)}
          <label className="check"><input type="checkbox" checked={lock} onChange={x => setLock(x.target.checked)} />Lock aspect ratio</label>
          <Range label="Rotation (°)" value={Math.round(Number(a.rotation) || 0)} min={0} max={359} onChange={v => set({ rotation: v })} />
          <Row label="Flip"><label className="check"><input type="checkbox" checked={!!e.flipH} onChange={x => fx({ flipH: x.target.checked })} />Horizontal</label><label className="check"><input type="checkbox" checked={!!e.flipV} onChange={x => fx({ flipV: x.target.checked })} />Vertical</label></Row>
          {image && <fieldset className="box"><legend>Crop (% of the picture)</legend>{cropSide('left', 'Left')}{cropSide('right', 'Right')}{cropSide('top', 'Top')}{cropSide('bottom', 'Bottom')}</fieldset>}
        </>}
        {tab === 'text' && <>
          <Row label="Vertical alignment"><select aria-label="Vertical alignment" value={t.vAlign ?? (a.kind === 'textBox' ? 'top' : 'center')} onChange={x => txt({ vAlign: x.target.value as 'top' })}><option value="top">Top</option><option value="center">Middle</option><option value="bottom">Bottom</option></select></Row>
          <Row label="Alignment"><select aria-label="Alignment" value={t.align ?? (a.kind === 'textBox' ? 'left' : 'center')} onChange={x => txt({ align: x.target.value as 'left' })}><option value="left">Left</option><option value="center">Center</option><option value="right">Right</option></select></Row>
          <fieldset className="box"><legend>Text margins</legend>{(['left', 'right', 'top', 'bottom'] as const).map(k => { const m = o.margins ?? { left: 7.2, right: 7.2, top: 3.6, bottom: 3.6 }; return <div key={k}>{length(k[0].toUpperCase() + k.slice(1), m[k], v => opt({ margins: { ...m, [k]: v } }), 0, 288)}</div> })}</fieldset>
          <Row label="Text color"><ColorField label="Text color" noneLabel="Automatic" value={t.color ?? null} onChange={c => { const { color: _c, ...rest } = t; set({ textStyle: c ? { ...rest, color: c } : rest }) }} /></Row>
          <Row label="Text outline"><ColorField label="Text outline" noneLabel="No Outline" value={t.outline ?? null} onChange={c => txt({ outline: c })} /></Row>
        </>}
      </div>
      <div className="dlg-paper fmt-preview" aria-label="Preview">{image ? <PictureThumb attrs={a} w={190} h={165} k={Math.min(1, 140 / Math.max(w, h))} /> : <ShapePreview a={a} line={line} />}</div>
    </div>
  </Modal>
}
function ShapePreview({ a, line }: { a: Attrs; line: boolean }): JSX.Element {
  const w = Number(a.width) || 100, h = Number(a.height) || 75, k = Math.min(1.2, 115 / w, 100 / h)
  return <div style={{ zoom: k }}><ShapeThumb attrs={{ ...a, text: a.text || line ? a.text : 'Text' } as ShapeRenderAttrs} /></div>
}
