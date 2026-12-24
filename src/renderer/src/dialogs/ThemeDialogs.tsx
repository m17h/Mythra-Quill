/** Design > Colors > Customize Colors and Fonts > Customize Fonts. */
import { useState, type JSX } from 'react'
import * as core from '@core/commands'
import { accentsOf, SLOT_LABELS, THEMES, type ThemeSlot } from '@core/model/themes'
import { fontStack } from '@core/model/styles'
import type { DocTheme } from '@core/model/schema'
import { currentTheme } from '@renderer/commands/actions/visual'
import { useFonts } from '@renderer/toolbar/fonts'
import { ColorField } from './ColorField'
import { tryExec } from './LayoutDialogs'
import { Field, Modal } from './Modal'

const ORDER: ThemeSlot[] = ['dark1', 'accent1', 'light1', 'accent2', 'dark2', 'accent3', 'light2', 'accent4', 'hyperlink', 'accent5', 'followedHyperlink', 'accent6']
function Preview({ theme }: { theme: DocTheme }): JSX.Element {
  const c = theme.colors
  return <div className="dlg-paper theme-preview" style={{ background: c.light1 }} aria-label="Preview">
    <b style={{ font: `600 20px ${fontStack(theme.fonts.heading)}`, color: c.accent1 }}>Heading</b>
    <span style={{ font: `13px ${fontStack(theme.fonts.body)}`, color: c.dark1 }}>Body text with a <u style={{ color: c.hyperlink }}>link</u>.</span>
    <div className="bars">{accentsOf(theme).map((a, i) => <i key={i} style={{ background: a, height: `${[55, 90, 40, 70, 100, 62][i]}%` }} />)}</div>
    <span style={{ background: c.dark2, color: c.light2, padding: '4px 8px', fontSize: 12 }}>Text on dark</span>
  </div>
}
const nameFor = (t: DocTheme) => THEMES.some(x => x.name === t.name) ? 'Custom' : t.name
export function ThemeColorsDialog(): JSX.Element {
  const [t, setT] = useState(currentTheme), [name, setName] = useState(nameFor(t))
  return <Modal title="Customize Theme Colors" width={560} okDisabled={!name.trim()} onOk={() => tryExec(core.applyTheme({ name: name.trim(), colors: t.colors }))}>
    <div className="dlg-side">
      <div className="theme-slots">{ORDER.map(s => [<span key={s}>{SLOT_LABELS[s]}</span>, <ColorField key={s + 'c'} label={SLOT_LABELS[s]} value={t.colors[s]} onChange={c => c && setT({ ...t, colors: { ...t.colors, [s]: c } })} />])}</div>
      <Preview theme={t} />
    </div>
    <div className="row gap"><Field label="Name:"><input value={name} maxLength={60} onChange={e => setName(e.target.value)} /></Field>
      <Field label="Start from:"><select value="" onChange={e => { const x = THEMES.find(k => k.name === e.target.value); if (x) setT({ ...t, colors: x.colors }) }}><option value="">Choose a theme…</option>{THEMES.map(x => <option key={x.name}>{x.name}</option>)}</select></Field></div>
  </Modal>
}
export function ThemeFontsDialog(): JSX.Element {
  const [t, setT] = useState(currentTheme), fonts = useFonts(s => s.fonts), ok = t.fonts.heading.trim() && t.fonts.body.trim()
  const input = (k: 'heading' | 'body', label: string) => <Field label={label}><input list="theme-font-list" value={t.fonts[k]} onChange={e => setT({ ...t, fonts: { ...t.fonts, [k]: e.target.value } })} /></Field>
  return <Modal title="Customize Theme Fonts" width={520} okDisabled={!ok} onOk={() => tryExec(core.applyTheme({ fonts: { heading: t.fonts.heading.trim(), body: t.fonts.body.trim() } }))}>
    <div className="dlg-side"><div className="col gap">{input('heading', 'Heading font:')}{input('body', 'Body font:')}<datalist id="theme-font-list">{fonts.map(f => <option key={f} value={f} />)}</datalist></div><Preview theme={t} /></div>
  </Modal>
}
