/** Picture/Shape Format > Position / Wrap Text > More Layout Options… (Word's Layout dialog). */
import { useMemo, useState, type JSX } from 'react'
import type { ObjectPosition, WrapDistance } from '@core/model/schema'
import { docState } from '@renderer/commands/focus'
import { selectedObject } from '@renderer/commands/actions/common'
import { objectPatch, setObjectAttrs } from '@renderer/commands/actions/tables'
import { useSettings } from '@renderer/state/settings'
import { Field, LengthInput, Modal, Tabs } from './Modal'
import { tryExec } from './LayoutDialogs'

type HRel = ObjectPosition['h']['relative']
type VRel = ObjectPosition['v']['relative']
const WRAPS: [string, string][] = [['inline', 'In line with text'], ['square', 'Square'], ['tight', 'Tight'], ['topBottom', 'Top and bottom'], ['behind', 'Behind text'], ['front', 'In front of text']]

export function PictureLayoutDialog(): JSX.Element {
  const unit = useSettings.getState().unit
  const obj = useMemo(() => selectedObject(docState()), [])
  const a = (obj?.node.attrs ?? {}) as { wrap?: string; position?: ObjectPosition | null; distance?: WrapDistance | null }
  const hasPos = obj ? 'position' in obj.node.attrs : false
  const pos0: ObjectPosition = a.position ?? { h: { relative: 'column', offset: 0, align: 'left' }, v: { relative: 'paragraph', offset: 0, align: null }, behindText: a.wrap === 'behind' }
  const [tab, setTab] = useState<'position' | 'wrap'>(hasPos ? 'position' : 'wrap')
  const [wrap, setWrap] = useState(a.wrap ?? 'inline')
  const [hMode, setHMode] = useState<'align' | 'absolute'>(pos0.h.align ? 'align' : 'absolute')
  const [hAlign, setHAlign] = useState<'left' | 'center' | 'right'>(pos0.h.align ?? 'left')
  const [hRel, setHRel] = useState<HRel>(pos0.h.relative)
  const [hOff, setHOff] = useState(pos0.h.offset)
  const [vMode, setVMode] = useState<'align' | 'absolute'>(pos0.v.align ? 'align' : 'absolute')
  const [vAlign, setVAlign] = useState<'top' | 'center' | 'bottom'>(pos0.v.align ?? 'top')
  const [vRel, setVRel] = useState<VRel>(pos0.v.relative)
  const [vOff, setVOff] = useState(pos0.v.offset)
  const [dist, setDist] = useState<WrapDistance>(a.distance ?? { top: 0, bottom: 0, left: 9, right: 9 })
  const inline = wrap === 'inline'
  const ok = () => {
    if (!obj) return true
    const position: ObjectPosition | null = inline ? null : {
      h: { relative: hRel, offset: hMode === 'absolute' ? hOff : 0, align: hMode === 'align' ? hAlign : null },
      v: { relative: vRel, offset: vMode === 'absolute' ? vOff : 0, align: vMode === 'align' ? vAlign : null },
      behindText: wrap === 'behind'
    }
    return tryExec(setObjectAttrs(obj.pos, objectPatch(obj.node, { wrap, position, distance: inline ? null : dist })))
  }
  const L = (v: number, set: (n: number) => void, label: string, disabled = false) => <LengthInput unit={unit} value={v} min={-1584} max={1584} ariaLabel={label} onChange={n => { if (n !== null && !disabled) set(n) }} />
  return <Modal title="Layout" width={500} onOk={ok} okDisabled={!obj}>
    <Tabs tabs={[...(hasPos ? [['position', 'Position'] as ['position', string]] : []), ['wrap', 'Text Wrapping']]} value={tab} onChange={setTab} />
    {tab === 'position' && <>
      {inline && <div className="muted small" role="status">The object is in line with text. Choose a wrapping style on the Text Wrapping tab to position it freely; the settings below are applied with it.</div>}
      <fieldset className="box"><legend>Horizontal</legend>
        <div className="layout-row"><label className="check"><input type="radio" name="hmode" checked={hMode === 'align'} onChange={() => setHMode('align')} />Alignment</label>
          <select aria-label="Horizontal alignment" disabled={hMode !== 'align'} value={hAlign} onChange={e => setHAlign(e.target.value as typeof hAlign)}><option value="left">Left</option><option value="center">Centered</option><option value="right">Right</option></select>
          <span className="muted small">relative to</span>
          <select aria-label="Horizontal relative to" value={hRel} onChange={e => setHRel(e.target.value as HRel)}><option value="margin">Margin</option><option value="page">Page</option><option value="column">Column</option><option value="character">Character</option></select></div>
        <div className="layout-row"><label className="check"><input type="radio" name="hmode" checked={hMode === 'absolute'} onChange={() => setHMode('absolute')} />Absolute position</label>
          {L(hOff, setHOff, 'Horizontal offset', hMode !== 'absolute')}<span className="muted small">to the right of the {hRel}</span></div>
      </fieldset>
      <fieldset className="box"><legend>Vertical</legend>
        <div className="layout-row"><label className="check"><input type="radio" name="vmode" checked={vMode === 'align'} onChange={() => setVMode('align')} />Alignment</label>
          <select aria-label="Vertical alignment" disabled={vMode !== 'align'} value={vAlign} onChange={e => setVAlign(e.target.value as typeof vAlign)}><option value="top">Top</option><option value="center">Centered</option><option value="bottom">Bottom</option></select>
          <span className="muted small">relative to</span>
          <select aria-label="Vertical relative to" value={vRel} onChange={e => setVRel(e.target.value as VRel)}><option value="margin">Margin</option><option value="page">Page</option><option value="paragraph">Paragraph</option><option value="line">Line</option></select></div>
        <div className="layout-row"><label className="check"><input type="radio" name="vmode" checked={vMode === 'absolute'} onChange={() => setVMode('absolute')} />Absolute position</label>
          {L(vOff, setVOff, 'Vertical offset', vMode !== 'absolute')}<span className="muted small">below the {vRel}</span></div>
      </fieldset>
      <label className="check"><input type="checkbox" checked={vRel === 'paragraph' || vRel === 'line'} onChange={e => { setVRel(e.target.checked ? 'paragraph' : 'page'); if (e.target.checked && vMode === 'align') setVMode('absolute') }} />Move object with text</label>
    </>}
    {tab === 'wrap' && <>
      <fieldset className="box"><legend>Wrapping style</legend>
        <div className="wrap-grid" role="radiogroup" aria-label="Wrapping style">{WRAPS.map(([k, l]) => <label key={k} className="check block"><input type="radio" name="wrap" checked={wrap === k} onChange={() => setWrap(k)} />{l}</label>)}</div>
      </fieldset>
      <fieldset className="box" disabled={inline || wrap === 'behind' || wrap === 'front'}><legend>Distance from text</legend>
        <div className="grid2">
          <Field label="Top:">{L(dist.top, v => setDist({ ...dist, top: Math.max(0, v) }), 'Top distance')}</Field>
          <Field label="Left:">{L(dist.left, v => setDist({ ...dist, left: Math.max(0, v) }), 'Left distance')}</Field>
          <Field label="Bottom:">{L(dist.bottom, v => setDist({ ...dist, bottom: Math.max(0, v) }), 'Bottom distance')}</Field>
          <Field label="Right:">{L(dist.right, v => setDist({ ...dist, right: Math.max(0, v) }), 'Right distance')}</Field>
        </div>
      </fieldset>
    </>}
  </Modal>
}
