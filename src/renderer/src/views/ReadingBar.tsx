/** Read Mode's options: column width, page colour, text spacing and size. Display only. */
import type { JSX, ReactNode } from 'react'
import { X } from 'lucide-react'
import { useEditorView } from '@renderer/editor/viewState'
import { stepZoom } from '@renderer/commands/actions/view'
import { setPrefs, usePrefs } from '@renderer/state/prefs'

function Choice<T extends string>(props: { label: string; value: T; options: [T, string, ReactNode?][]; onChange: (v: T) => void }): JSX.Element {
  return <div className="reading-group" role="radiogroup" aria-label={props.label}><span>{props.label}</span>
    {props.options.map(([v, label, face]) => <button type="button" key={v} role="radio" aria-checked={props.value === v} aria-label={label} title={label} className={props.value === v ? 'active' : ''} onClick={() => props.onChange(v)}>{face ?? label}</button>)}
  </div>
}
const swatch = (c: string): JSX.Element => <i className="reading-swatch" style={{ background: c }} />

export function ReadingBar(): JSX.Element | null {
  const mode = useEditorView(s => s.mode), zoom = useEditorView(s => s.zoom), p = usePrefs()
  if (mode !== 'read') return null
  const set = (z: number): void => useEditorView.getState().set({ zoom: z })
  return <div className="reading-bar" role="toolbar" aria-label="Reading options">
    <Choice label="Column width" value={p.readWidth} options={[['narrow', 'Narrow'], ['normal', 'Default'], ['wide', 'Wide']]} onChange={readWidth => setPrefs({ readWidth })} />
    <Choice label="Page color" value={p.readColor} options={[['white', 'White', swatch('#ffffff')], ['sepia', 'Sepia', swatch('#f4ecd8')], ['dark', 'Dark', swatch('#262626')]]} onChange={readColor => setPrefs({ readColor })} />
    <Choice label="Text spacing" value={p.readSpacing} options={[['normal', 'Default'], ['wide', 'Wide'], ['veryWide', 'Very wide']]} onChange={readSpacing => setPrefs({ readSpacing })} />
    <div className="reading-group" role="group" aria-label="Text size"><span>Text size</span>
      <button type="button" aria-label="Smaller text" title="Smaller text" onClick={() => set(stepZoom(zoom, -1))}>A−</button><button type="button" aria-label="Larger text" title="Larger text" onClick={() => set(stepZoom(zoom, 1))}>A+</button></div>
    <button type="button" className="icon-btn" aria-label="Close Read Mode" title="Close Read Mode (Esc)" onClick={() => useEditorView.getState().set({ mode: 'print' })}><X size={14} /></button>
  </div>
}
