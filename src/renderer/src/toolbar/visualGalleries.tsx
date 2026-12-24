/** Galleries for themes, cover pages, shapes, WordArt, text effects and Picture/Shape Format. Tiles draw the real thing. */
import { useLayoutEffect, useMemo, useRef, useState, type JSX, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import * as core from '@core/commands'
import { docAttrs, defaultSectionAttrs } from '@core/model/document'
import type { DocTheme, ObjectEffects, SectionAttrs } from '@core/model/schema'
import { fontStack } from '@core/model/styles'
import { accentsOf, FONT_PAIRS, PALETTE_SLOTS, themeOf, THEMES } from '@core/model/themes'
import { SHAPE_GROUPS, SHAPES, shapePaths } from '@core/model/shapeGeometry'
import { docState, editingState, focusEditor } from '@renderer/commands/focus'
import { run } from '@renderer/commands/registry'
import { currentTheme } from '@renderer/commands/actions/visual'
import { selectedObject } from '@renderer/commands/actions/common'
import { renderPicture, renderShape, type ShapeRenderAttrs } from '@renderer/editor/picture'
import { renderBlocks } from '@renderer/editor/staticRender'
import { selectedObjectView } from '@renderer/editor/nodeviews/objects'
import { target } from '@renderer/commands/focus'
import { useDoc } from '@renderer/state/doc'
import { closePopup, openPopupAt } from '@renderer/state/ui'
import { stableDocAttrs } from './commandState'

const keep = (e: { preventDefault(): void }) => e.preventDefault()
/** Run a command from a gallery and close it. */
const pick = (command: string, arg?: unknown) => () => { closePopup(); run(command, arg); focusEditor() }
const Tile = (p: { label: string; active?: boolean; className?: string; onClick: () => void; children: ReactNode }): JSX.Element =>
  <button type="button" role="option" aria-selected={!!p.active} aria-label={p.label} title={p.label} className={`vg-tile ${p.active ? 'active' : ''} ${p.className ?? ''}`} onMouseDown={keep} onClick={p.onClick}>{p.children}</button>
const Title = ({ children }: { children: ReactNode }): JSX.Element => <div className="cp-title">{children}</div>
const Actions = ({ items }: { items: [label: string, command: string, arg?: unknown][] }): JSX.Element => <div className="gallery-actions vertical">{items.map(([l, c, a]) => <button key={l} type="button" onMouseDown={keep} onClick={() => { closePopup(); run(c, a) }}>{l}</button>)}</div>

// ----- themes -----
const sameColors = (a: DocTheme, b: DocTheme) => JSON.stringify(a.colors).toLowerCase() === JSON.stringify(b.colors).toLowerCase()
const sameFonts = (a: { heading: string; body: string }, b: { heading: string; body: string }) => a.heading === b.heading && a.body === b.body
export function ThemesPopup(): JSX.Element {
  const cur = currentTheme()
  return <div className="gallery-popup vg-themes"><Title>Themes</Title>
    <div className="vg-grid" style={{ gridTemplateColumns: 'repeat(4, 104px)' }} role="listbox" aria-label="Themes">{THEMES.map(t => <Tile key={t.name} label={t.name} active={sameColors(t, cur) && sameFonts(t.fonts, cur.fonts)} className="vg-theme" onClick={pick('design.theme', t.name)}>
      <span className="vg-theme-page" style={{ background: t.colors.light1 }}>
        <b style={{ fontFamily: fontStack(t.fonts.heading), color: t.colors.accent1 }}>Aa</b><span style={{ fontFamily: fontStack(t.fonts.body), color: t.colors.dark2 }}>Body text</span>
        <i>{accentsOf(t).map(c => <em key={c} style={{ background: c }} />)}</i>
      </span><small>{t.name}</small></Tile>)}</div>
    <Actions items={[['Customize Colors…', 'design.customColors'], ['Customize Fonts…', 'design.customFonts'], ['Reset to Office Theme', 'design.theme', 'Office']]} />
  </div>
}
export function ThemeColorsPopup(): JSX.Element {
  const cur = currentTheme(), own = !THEMES.some(t => sameColors(t, cur))
  return <div className="gallery-popup"><Title>Theme Colors</Title>
    <div className="vg-list" role="listbox" aria-label="Theme Colors">{[...(own ? [{ ...cur, name: `${cur.name} (current)` }] : []), ...THEMES].map(t => <Tile key={t.name} label={t.name} active={sameColors(t, cur)} className="vg-row" onClick={pick('design.themeColors', t.colors)}>
      <span className="vg-strip">{PALETTE_SLOTS.map(s => <i key={s} style={{ background: t.colors[s] }} />)}</span><span>{t.name}</span></Tile>)}</div>
    <Actions items={[['Customize Colors…', 'design.customColors']]} />
  </div>
}
export function ThemeFontsPopup(): JSX.Element {
  const cur = currentTheme()
  return <div className="gallery-popup"><Title>Theme Fonts</Title>
    <div className="vg-list" role="listbox" aria-label="Theme Fonts">{FONT_PAIRS.map(p => <Tile key={p.name} label={`${p.name}: ${p.heading}, ${p.body}`} active={sameFonts(p, cur.fonts)} className="vg-row vg-fonts" onClick={pick('design.themeFonts', p)}>
      <b style={{ fontFamily: fontStack(p.heading) }}>Aa</b><span><span style={{ fontFamily: fontStack(p.heading) }}>{p.heading}</span><small style={{ fontFamily: fontStack(p.body) }}>{p.body}</small></span></Tile>)}</div>
    <Actions items={[['Customize Fonts…', 'design.customFonts']]} />
  </div>
}

// ----- cover pages -----
/** A cover drawn from its real content, scaled down. */
function CoverThumb({ id, width }: { id: string; width: number }): JSX.Element {
  const ref = useRef<HTMLSpanElement>(null), doc = docState().doc, attrs = docAttrs(doc), body = (doc.child(core.hasCover(doc) ? 1 : 0).attrs ?? defaultSectionAttrs()) as SectionAttrs, k = width / (body.pageWidth * 96 / 72)
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return
    const section = core.buildCover(id, body, themeOf(attrs.settings), core.coverText(attrs.metadata, new Date(), attrs.settings.language)), m = (section.attrs as SectionAttrs).margins, page = document.createElement('span'), text = document.createElement('div')
    page.className = 'vg-cover-page'; Object.assign(page.style, { width: `${body.pageWidth}pt`, height: `${body.pageHeight}pt`, transform: `scale(${k})` })
    const nodes = section.content.content, shapes = nodes[0].content.content.filter(n => n.type.name === 'shape')
    for (const s of shapes) { const box = document.createElement('span'), p = s.attrs.position; Object.assign(box.style, { position: 'absolute', left: `${p.h.offset}pt`, top: `${p.v.offset}pt` }); const inner = document.createElement('span'); renderShape(inner, s.attrs as ShapeRenderAttrs); box.appendChild(inner); page.appendChild(box) }
    Object.assign(text.style, { position: 'absolute', left: `${m.left}pt`, right: `${m.right}pt`, top: `${m.top}pt` })
    const plain = nodes.map((n, i) => i ? n : n.copy(n.type.schema.nodes.paragraph.create(null, n.content.content.filter(c => c.isText || c.type.name === 'tab')).content))
    renderBlocks(text, plain, { sheet: attrs.styles, defaultTab: 36, doc }); page.appendChild(text); el.replaceChildren(page)
  }, [id])
  return <span ref={ref} className="vg-cover ProseMirror-static" style={{ width, height: width * body.pageHeight / body.pageWidth }} />
}
export function CoversPopup(): JSX.Element {
  return <div className="gallery-popup"><Title>Cover Pages</Title>
    <div className="vg-grid" style={{ gridTemplateColumns: 'repeat(4, 118px)' }} role="listbox" aria-label="Cover Pages">{core.COVERS.map(c => <Tile key={c.id} label={c.label} className="vg-cover-tile" onClick={pick('insert.coverPage', c.id)}><CoverThumb id={c.id} width={106} /><small>{c.label}</small></Tile>)}</div>
    {core.hasCover(docState().doc) && <Actions items={[['Remove Current Cover Page', 'insert.removeCover']]} />}
  </div>
}

// ----- shapes -----
export function ShapeIcon({ kind, size = 22 }: { kind: string; size?: number }): JSX.Element {
  const [w, h] = SHAPES[kind]?.size ?? [120, 84], line = kind === 'arrow' || kind === 'line' || kind === 'straightConnector1', k = 18 / Math.max(w, h), W = line ? 18 : Math.max(9, w * k), H = line ? 18 : Math.max(9, h * k)
  const paths = line ? [{ d: 'M2 16L16 2', fill: false }, ...(kind === 'arrow' ? [{ d: 'M9 2H16V9', fill: false }] : [])] : kind === 'textBox' ? [{ d: 'M1 3H17V15H1Z' }, { d: 'M6 7H12M9 7V12', fill: false }] : shapePaths(kind, W, H)
  return <svg viewBox="-1.5 -1.5 21 21" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.2} strokeLinejoin="round" aria-hidden="true"><g transform={line || kind === 'textBox' ? undefined : `translate(${(18 - W) / 2} ${(18 - H) / 2})`}>{paths.map((p, i) => <path key={i} d={p.d} fill={p.fill === false ? 'none' : 'currentColor'} fillOpacity={0.08} />)}</g></svg>
}
const GROUPS: [string, string[]][] = [['Text Box and Lines', ['textBox', 'line', 'arrow', ...Object.keys(SHAPES).filter(k => SHAPES[k].group === 'Lines' && k !== 'straightConnector1')]], ...SHAPE_GROUPS.filter(g => g !== 'Lines').map((g): [string, string[]] => [g, Object.keys(SHAPES).filter(k => SHAPES[k].group === g)])]
const LABELS: Record<string, string> = { textBox: 'Text Box', line: 'Line', arrow: 'Arrow' }
/** Every shape by group. `command` gets the shape kind; `closed` leaves out lines and text boxes. */
export function ShapesGallery({ command = 'insert.shape', closed = false }: { command?: string; closed?: boolean }): JSX.Element {
  return <div className="gallery-popup vg-shapes">{GROUPS.filter((_, i) => !closed || i > 0).map(([g, kinds]) => <div key={g}><Title>{g}</Title>
    <div className="shape-grid">{kinds.map(k => <button type="button" key={k} title={LABELS[k] ?? SHAPES[k].label} aria-label={LABELS[k] ?? SHAPES[k].label} onMouseDown={keep} onClick={() => { closePopup(); run(command, k) }}><ShapeIcon kind={k} /></button>)}</div></div>)}</div>
}

// ----- WordArt and text effects -----
export function WordArtPopup({ command = 'insert.wordArt' }: { command?: string }): JSX.Element {
  const theme = currentTheme()
  return <div className="gallery-popup"><Title>WordArt</Title>
    <div className="vg-grid" style={{ gridTemplateColumns: 'repeat(6, 58px)' }} role="listbox" aria-label="WordArt styles">{core.wordArtStyles(theme).map(s => <Tile key={s.id} label={s.label} className="vg-paper" onClick={pick(command, s.id)}>
      <ShapeThumb attrs={{ kind: 'textBox', width: 40, height: 34, fill: 'none', stroke: 'none', strokeWidth: 0, text: 'A', textStyle: { ...s.textStyle, size: 25 }, effects: scaleEffects(s.effects, 0.7), options: { margins: { top: 0, right: 0, bottom: 0, left: 0 } } }} /></Tile>)}</div></div>
}
export function TextEffectsPopup(): JSX.Element {
  const theme = currentTheme()
  const css = (a: { shadow: boolean; outline: string | null; glow: string | null }) => ({ color: a.outline ? '#fff' : theme.colors.accent1, WebkitTextStroke: a.outline ? `0.8px ${a.outline}` : undefined, textShadow: [a.shadow ? '1.5px 1.5px 2px rgba(0,0,0,.45)' : '', a.glow ? `0 0 5px ${a.glow}, 0 0 5px ${a.glow}` : ''].filter(Boolean).join(', ') || undefined })
  return <div className="gallery-popup"><Title>Text Effects</Title>
    <div className="vg-grid" style={{ gridTemplateColumns: 'repeat(5, 48px)' }} role="listbox" aria-label="Text Effects">{core.textEffectPresets(theme).map(p => <Tile key={p.id} label={p.label} className="vg-paper vg-letter" onClick={pick('format.textEffect', p.id)}><span style={css(p.attrs)}>A</span></Tile>)}</div>
    <Actions items={[['Remove Text Effects', 'format.textEffect', 'none']]} />
  </div>
}

// ----- picture and shape formats -----
export function scaleEffects(e: ObjectEffects | null | undefined, k: number): ObjectEffects | null {
  if (!e) return null
  return { ...e, ...(e.cornerRadius ? { cornerRadius: e.cornerRadius * k } : {}), ...(e.softEdges ? { softEdges: e.softEdges * k } : {}), ...(e.shadow ? { shadow: { ...e.shadow, x: e.shadow.x * k, y: e.shadow.y * k, blur: e.shadow.blur * k } } : {}), ...(e.glow ? { glow: { ...e.glow, radius: e.glow.radius * k } } : {}) }
}
export function ShapeThumb({ attrs }: { attrs: ShapeRenderAttrs }): JSX.Element {
  const ref = useRef<HTMLSpanElement>(null), key = JSON.stringify(attrs)
  useLayoutEffect(() => { if (ref.current) renderShape(ref.current, attrs) }, [key])
  return <span className="vg-shape"><span ref={ref} /></span>
}
/** The selected picture drawn small with other settings. */
export function PictureThumb({ attrs, w = 46, h = 38, k = 0.3 }: { attrs: Record<string, unknown>; w?: number; h?: number; k?: number }): JSX.Element {
  const ref = useRef<HTMLSpanElement>(null), W = Number(attrs.width) || 100, H = Number(attrs.height) || 75, fit = Math.min(w / W, h / H) * 0.75, border = attrs.border as { width?: number } | null, key = JSON.stringify([attrs.effects, border, attrs.crop, W, H])
  useLayoutEffect(() => { if (ref.current) renderPicture(ref.current, { ...attrs, alt: '', title: '', width: W * fit, height: H * fit, rotation: 0, wrap: 'front', border: border ? { ...border, width: Math.max(0.5, (border.width ?? 1) * k) } : null, effects: scaleEffects(attrs.effects as ObjectEffects | null, k) }) }, [key, attrs.src])
  return <span className="vg-pic" style={{ width: w, height: h }}><span ref={ref} /></span>
}
const objectAttrs = () => selectedObject(editingState())?.node.attrs as Record<string, unknown> | undefined

const PictureStyleTiles = ({ attrs, theme }: { attrs: Record<string, unknown>; theme: DocTheme }) => <>{core.PICTURE_STYLES.map(s => <Tile key={s.id} label={s.label} className="vg-paper" onClick={pick('picture.style', s.id)}><PictureThumb attrs={{ ...attrs, ...core.pictureStylePatch({}, s.id, theme) }} /></Tile>)}</>
const ShapeStyleTiles = ({ theme, kind }: { theme: DocTheme; kind: string }) => <>{core.shapeStyles(theme).map(s => <Tile key={s.id} label={s.label} className="vg-paper vg-small" onClick={pick('picture.shapeStyle', s.id)}><ShapeThumb attrs={{ kind: SHAPES[kind] && !SHAPES[kind].open ? kind : 'rect', width: 30, height: 19, fill: s.fill, stroke: s.stroke, strokeWidth: s.strokeWidth * 0.7, text: 'Abc', textStyle: { size: 7, color: s.textColor }, effects: scaleEffects(s.effects, 0.5), options: { margins: { top: 0, right: 0, bottom: 0, left: 0 } } }} /></Tile>)}</>

/** Picture Styles / Shape Styles strip in the ribbon with the whole gallery behind its arrow. */
export function ObjectStylesGallery({ type }: { type: 'image' | 'shape' }): JSX.Element {
  const theme = themeOf(useDoc(s => stableDocAttrs(s.state.doc).settings)), src = useDoc(() => String((objectAttrs()?.src as string | undefined) ?? '')), kind = useDoc(() => String(objectAttrs()?.kind ?? 'rect'))
  // Tiles only depend on the picture itself, not on the settings being changed.
  const attrs = useMemo(() => { const a = objectAttrs(); return { src, width: a?.width, height: a?.height, crop: a?.crop } }, [src])
  const label = type === 'image' ? 'Picture Styles' : 'Shape Styles'
  const all = () => <div className="gallery-popup"><Title>{label}</Title><div className="vg-grid" role="listbox" aria-label={label} style={{ gridTemplateColumns: type === 'image' ? 'repeat(5, 62px)' : 'repeat(7, 50px)' }}>{type === 'image' ? <PictureStyleTiles attrs={{ ...attrs, crop: objectAttrs()?.crop }} theme={theme} /> : <ShapeStyleTiles theme={theme} kind={kind} />}</div></div>
  return <div className={`rb-gallery vg-strip-gallery ${type}`} role="listbox" aria-label={label}>
    <div className="rb-gallery-items">{type === 'image' ? <PictureStyleTiles attrs={attrs} theme={theme} /> : <ShapeStyleTiles theme={theme} kind={kind} />}</div>
    <div className="rb-gallery-scroll"><button type="button" className="rb-gallery-more" aria-label={`More ${label.toLowerCase()}`} title={`More ${label.toLowerCase()}`} onMouseDown={keep} onClick={e => openPopupAt(e.currentTarget.closest('.rb-gallery')!, `styles-${type}`, all)}><ChevronDown size={10} /><span className="rb-more-bar" /></button></div>
  </div>
}

/** Slider with a live preview on the page; the document changes once, on release. */
function EffectSlider({ label, name, min, max, base = 0, unit = '%' }: { label: string; name: 'brightness' | 'contrast' | 'saturation' | 'opacity'; min: number; max: number; base?: number; unit?: string }): JSX.Element {
  const read = () => { const e = (objectAttrs()?.effects ?? {}) as ObjectEffects; return name === 'opacity' ? Math.round((1 - (e.opacity ?? 1)) * 100) : (e[name] ?? 100) - base }
  const [v, setV] = useState(read), start = useRef(v)
  const patch = (n: number): ObjectEffects => name === 'opacity' ? { opacity: Math.round(100 - n) / 100 } : { [name]: n + base }
  const show = (n: number) => { setV(n); const view = target('text').view, o = view && selectedObjectView(view); o?.render({ effects: core.mergeEffects(objectAttrs()?.effects as ObjectEffects | null, patch(n)) }) }
  const commit = () => { if (v !== start.current) { start.current = v; run('picture.effects', patch(v)) } }
  return <label className="vg-slider"><span>{label}</span><input type="range" min={min} max={max} step={1} value={v} onChange={e => show(Number(e.target.value))} onPointerUp={commit} onKeyUp={commit} onBlur={commit} /><output>{v > 0 && min < 0 ? '+' : ''}{v}{unit}</output></label>
}
export function CorrectionsPopup(): JSX.Element {
  const a = objectAttrs(); if (!a) return <div className="gallery-popup" />
  const steps = [-40, -20, 0, 20, 40]
  return <div className="gallery-popup"><Title>Brightness and Contrast</Title>
    <div className="vg-grid" style={{ gridTemplateColumns: 'repeat(5, 62px)' }} role="listbox" aria-label="Brightness and contrast">{steps.slice(1, 4).flatMap(c => steps.map(b => <Tile key={`${b}${c}`} label={`Brightness: ${b > 0 ? '+' : ''}${b}%, Contrast: ${c > 0 ? '+' : ''}${c}%`} className="vg-paper" active={((a.effects as ObjectEffects | null)?.brightness ?? 100) === 100 + b && ((a.effects as ObjectEffects | null)?.contrast ?? 100) === 100 + c} onClick={pick('picture.effects', { brightness: 100 + b, contrast: 100 + c })}><PictureThumb attrs={{ ...a, border: null, effects: { brightness: 100 + b, contrast: 100 + c } }} /></Tile>))}</div>
    <div className="vg-sliders"><EffectSlider label="Brightness" name="brightness" min={-100} max={100} base={100} /><EffectSlider label="Contrast" name="contrast" min={-100} max={100} base={100} /></div>
    <Actions items={[['Picture Corrections Options…', 'picture.format', 'picture']]} />
  </div>
}
export function RecolorPopup(): JSX.Element {
  const a = objectAttrs(); if (!a) return <div className="gallery-popup" />
  const presets = core.recolorPresets(currentTheme()), sat = [0, 33, 66, 100, 150, 200]
  return <div className="gallery-popup"><Title>Color Saturation</Title>
    <div className="vg-grid" style={{ gridTemplateColumns: 'repeat(6, 62px)' }} role="listbox" aria-label="Color saturation">{sat.map(s => <Tile key={s} label={`Saturation: ${s}%`} className="vg-paper" onClick={pick('picture.effects', { saturation: s })}><PictureThumb attrs={{ ...a, border: null, effects: { saturation: s } }} /></Tile>)}</div>
    <Title>Recolor</Title>
    <div className="vg-grid" style={{ gridTemplateColumns: 'repeat(6, 62px)' }} role="listbox" aria-label="Recolor">{presets.map(p => <Tile key={p.id} label={p.label} className="vg-paper" onClick={pick('picture.recolor', p.id)}><PictureThumb attrs={{ ...a, border: null, effects: p.effects }} /></Tile>)}</div>
    <div className="vg-sliders"><EffectSlider label="Saturation" name="saturation" min={0} max={200} /></div>
  </div>
}
export function TransparencyPopup(): JSX.Element {
  const a = objectAttrs(); if (!a) return <div className="gallery-popup" />
  const image = 'src' in a
  return <div className="gallery-popup"><Title>Transparency</Title>
    <div className="vg-grid" style={{ gridTemplateColumns: 'repeat(6, 62px)' }} role="listbox" aria-label="Transparency">{[0, 15, 30, 50, 65, 80].map(t => <Tile key={t} label={`Transparency: ${t}%`} className="vg-checker" onClick={pick('picture.effects', { opacity: 1 - t / 100 })}>{image ? <PictureThumb attrs={{ ...a, border: null, effects: { opacity: 1 - t / 100 } }} /> : <ShapeThumb attrs={{ kind: 'rect', width: 30, height: 22, fill: String(a.fill), stroke: 'none', strokeWidth: 0, effects: { opacity: 1 - t / 100 }, options: {} }} />}</Tile>)}</div>
    <div className="vg-sliders"><EffectSlider label="Transparency" name="opacity" min={0} max={100} /></div>
  </div>
}
const effectRows = (theme: DocTheme): [string, { label: string; effects: ObjectEffects }[]][] => [
  ['Shadow', core.SHADOW_PRESETS.map(s => ({ label: s.label, effects: { shadow: s.shadow } }))],
  ['Glow', [{ label: 'No Glow', effects: { glow: null } }, ...accentsOf(theme).map((color, i) => ({ label: `Glow: Accent ${i + 1}`, effects: { glow: { radius: 8, color } } }))]],
  ['Soft Edges', [0, 2.5, 5, 10, 25].map(softEdges => ({ label: softEdges ? `Soft Edges: ${softEdges} pt` : 'No Soft Edges', effects: { softEdges } }))],
  ['Reflection', [{ label: 'No Reflection', effects: { reflection: false } }, { label: 'Reflection', effects: { reflection: true } }]]
]
export function EffectsPopup(): JSX.Element {
  const a = objectAttrs(), theme = currentTheme(); if (!a) return <div className="gallery-popup" />
  const image = 'src' in a
  return <div className="gallery-popup vg-effects">{effectRows(theme).map(([title, list]) => <div key={title}><Title>{title}</Title>
    <div className="vg-grid" style={{ gridTemplateColumns: 'repeat(7, 50px)' }} role="listbox" aria-label={title}>{list.map(x => <Tile key={x.label} label={x.label} className="vg-paper vg-effect" onClick={pick('picture.effects', x.effects)}>
      <ShapeThumb attrs={{ kind: 'rect', width: 21, height: 15, fill: theme.colors.accent1, stroke: 'none', strokeWidth: 0, effects: scaleEffects(x.effects, x.effects.softEdges ? 0.35 : 0.8), options: {} }} /></Tile>)}</div></div>)}
    <Actions items={[[image ? 'Format Picture…' : 'Format Shape…', 'picture.format', 'effects']]} />
  </div>
}
export function GradientPopup(): JSX.Element {
  const theme = currentTheme(), fill = String(objectAttrs()?.fill ?? ''), base = /^#[0-9a-f]{6}$/i.test(fill) ? fill : theme.colors.accent1
  return <div className="gallery-popup"><Title>Gradient Fill</Title>{[base, ...accentsOf(theme).filter(c => c !== base.toLowerCase())].slice(0, 5).map(c => <div key={c} className="vg-grid" style={{ gridTemplateColumns: 'repeat(6, 44px)' }} role="listbox" aria-label="Gradient">{core.gradientPresets(c).map(g => <Tile key={g.label} label={g.label} className="vg-gradient" onClick={pick('picture.gradient', g.gradient)}><span style={{ background: `linear-gradient(${g.gradient.angle + 90}deg, ${g.gradient.from}, ${g.gradient.to})` }} /></Tile>)}</div>)}
    <Actions items={[['No Gradient', 'picture.gradient', null], ['More Gradients…', 'picture.format', 'fill']]} /></div>
}
