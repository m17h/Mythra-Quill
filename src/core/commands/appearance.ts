/** Picture, shape and WordArt appearance: styles built from the theme, corrections, stacking order (PURE). */
import type { Command, EditorState } from 'prosemirror-state'
import { NodeSelection } from 'prosemirror-state'
import { schema, type DocTheme, type ObjectEffects, type ObjectPosition, type PageBorders, type ShapeTextStyle } from '../model/schema'
import { docAttrs, newId } from '../model/document'
import { accentsOf, applyVariant, colorVariants, luminance, mixColor, readableOn, shadeColor, themeOf, tintColor } from '../model/themes'
import { isLineKind } from '../model/shapeGeometry'
import { assertObjectAttrs } from './objects'
import { insertInline, setAllSectionAttrs, setSectionAttrs } from './insert'

// ----- effects -----
const NEUTRAL: Partial<Record<keyof ObjectEffects, unknown>> = { brightness: 100, contrast: 100, saturation: 100, opacity: 1, cornerRadius: 0, softEdges: 0, grayscale: false, sepia: false, reflection: false, flipH: false, flipV: false }
/** Merge effect settings; null, undefined or neutral values remove a setting. Returns null when nothing is left. */
export function mergeEffects(old: ObjectEffects | null | undefined, patch: ObjectEffects): ObjectEffects | null {
  const out: Record<string, unknown> = { ...old }
  for (const [k, v] of Object.entries(patch)) if (v == null || NEUTRAL[k as keyof ObjectEffects] === v) delete out[k]; else out[k] = v
  return Object.keys(out).length ? out as ObjectEffects : null
}
/** Patch attributes of the picture/shape at `pos` and keep it selected. */
export const patchObject = (pos: number, make: (attrs: Record<string, unknown>) => Record<string, unknown> | null): Command => (state, dispatch) => {
  const node = state.doc.nodeAt(pos), patch = node && ['image', 'shape', 'chart'].includes(node.type.name) ? make(node.attrs) : null
  if (!node || !patch) return false
  const attrs = { ...node.attrs, ...Object.fromEntries(Object.entries(patch).filter(([k]) => k in node.attrs)) }
  assertObjectAttrs(node.type.create(attrs))
  if (dispatch) { const tr = state.tr.setNodeMarkup(pos, undefined, attrs); if (state.selection instanceof NodeSelection && state.selection.from === pos) tr.setSelection(NodeSelection.create(tr.doc, pos)); dispatch(tr) }
  return true
}
export const setEffectsAt = (pos: number, patch: ObjectEffects): Command => patchObject(pos, a => 'effects' in a ? { effects: mergeEffects(a.effects as ObjectEffects | null, patch) } : null)

// ----- picture styles -----
export interface PictureStyle { id: string; label: string; border: { width: number; color: string; style?: string } | null; effects: ObjectEffects }
const soft = { x: 2, y: 2, blur: 6, color: '#000000', opacity: 0.4 }
export const PICTURE_STYLES: PictureStyle[] = [
  { id: 'plain', label: 'No Style', border: null, effects: {} },
  { id: 'simpleFrameWhite', label: 'Simple Frame, White', border: { width: 7, color: '#ffffff' }, effects: { shadow: { x: 0, y: 1, blur: 5, color: '#000000', opacity: 0.45 } } },
  { id: 'dropShadow', label: 'Drop Shadow Rectangle', border: null, effects: { shadow: { x: 3, y: 3, blur: 8, color: '#000000', opacity: 0.5 } } },
  { id: 'rounded', label: 'Rounded Rectangle', border: null, effects: { cornerRadius: 14 } },
  { id: 'roundedShadow', label: 'Rounded, Soft Shadow', border: null, effects: { cornerRadius: 10, shadow: { x: 0, y: 4, blur: 14, color: '#000000', opacity: 0.35 } } },
  { id: 'reflected', label: 'Reflected Rounded Rectangle', border: null, effects: { cornerRadius: 8, reflection: true } },
  { id: 'softEdges', label: 'Soft Edge Rectangle', border: null, effects: { softEdges: 12 } },
  { id: 'softOval', label: 'Soft Edge Oval', border: null, effects: { shape: 'ellipse', softEdges: 14 } },
  { id: 'thinBlack', label: 'Simple Frame, Black', border: { width: 1, color: '#000000' }, effects: {} },
  { id: 'thickBlack', label: 'Thick Frame, Black', border: { width: 6, color: '#000000' }, effects: { shadow: soft } },
  { id: 'oval', label: 'Oval', border: null, effects: { shape: 'ellipse' } },
  { id: 'ovalFrame', label: 'Oval with White Frame', border: { width: 5, color: '#ffffff' }, effects: { shape: 'ellipse', shadow: { x: 0, y: 1, blur: 6, color: '#000000', opacity: 0.45 } } },
  { id: 'snipped', label: 'Snip Diagonal Corner, White', border: { width: 5, color: '#ffffff' }, effects: { shape: 'snip2DiagRect', shadow: { x: 0, y: 1, blur: 6, color: '#000000', opacity: 0.45 } } },
  { id: 'glow', label: 'Glow', border: null, effects: { glow: { radius: 8, color: '#156082' } } }
]
const STYLE_KEYS = ['cornerRadius', 'softEdges', 'shadow', 'glow', 'reflection', 'shape'] as const
/** Apply a picture style: frame, outline and effects change, colour corrections stay. */
export function pictureStylePatch(attrs: Record<string, unknown>, id: string, theme: DocTheme): Record<string, unknown> {
  const s = PICTURE_STYLES.find(x => x.id === id); if (!s) throw new Error(`Unknown picture style: ${id}. Use ${PICTURE_STYLES.map(x => x.id).join(', ')}.`)
  const effects = s.effects.glow ? { ...s.effects, glow: { ...s.effects.glow, color: theme.colors.accent1 } } : s.effects
  return { border: s.border, effects: mergeEffects(attrs.effects as ObjectEffects | null, { ...Object.fromEntries(STYLE_KEYS.map(k => [k, null])), ...effects }) }
}
/** Picture Format > Color presets. */
export function recolorPresets(theme: DocTheme): { id: string; label: string; effects: ObjectEffects }[] {
  const none: ObjectEffects = { grayscale: false, sepia: false, recolor: null, saturation: 100, brightness: 100, contrast: 100 }
  return [
    { id: 'none', label: 'No Recolor', effects: none }, { id: 'grayscale', label: 'Grayscale', effects: { ...none, grayscale: true } }, { id: 'sepia', label: 'Sepia', effects: { ...none, sepia: true } }, { id: 'washout', label: 'Washout', effects: { ...none, brightness: 170, contrast: 30 } },
    ...accentsOf(theme).flatMap((c, i) => [{ id: `accent${i + 1}Dark`, label: `Accent ${i + 1}, Dark`, effects: { ...none, recolor: { dark: shadeColor(c, 0.3), light: '#ffffff' } } }, { id: `accent${i + 1}Light`, label: `Accent ${i + 1}, Light`, effects: { ...none, recolor: { dark: c, light: tintColor(c, 0.15) } } }])
  ]
}
export const SHADOW_PRESETS: { id: string; label: string; shadow: ObjectEffects['shadow'] }[] = [
  { id: 'none', label: 'No Shadow', shadow: null }, { id: 'bottomRight', label: 'Offset: Bottom Right', shadow: { x: 2.1, y: 2.1, blur: 4, color: '#000000', opacity: 0.4 } }, { id: 'bottom', label: 'Offset: Bottom', shadow: { x: 0, y: 3, blur: 5, color: '#000000', opacity: 0.4 } }, { id: 'bottomLeft', label: 'Offset: Bottom Left', shadow: { x: -2.1, y: 2.1, blur: 4, color: '#000000', opacity: 0.4 } },
  { id: 'center', label: 'Offset: Center', shadow: { x: 0, y: 0, blur: 8, color: '#000000', opacity: 0.45 } }, { id: 'soft', label: 'Soft, Below', shadow: { x: 0, y: 6, blur: 16, color: '#000000', opacity: 0.3 } }, { id: 'top', label: 'Offset: Top', shadow: { x: 0, y: -3, blur: 5, color: '#000000', opacity: 0.4 } }
]

// ----- shape styles -----
export interface ShapeStyle { id: string; label: string; fill: string; stroke: string; strokeWidth: number; effects: ObjectEffects; textColor: string }
const SHAPE_ROWS = ['Colored Outline', 'Colored Fill', 'Light Outline, Colored Fill', 'Subtle Effect', 'Moderate Effect', 'Intense Effect']
/** Word's theme style matrix: six looks in the text colour and every accent. */
export function shapeStyles(theme: DocTheme): ShapeStyle[] {
  const cols: [string, string][] = [['Black', theme.colors.dark1], ...accentsOf(theme).map((c, i): [string, string] => [`Accent ${i + 1}`, c])]
  return SHAPE_ROWS.flatMap((row, r) => cols.map(([name, c], i): ShapeStyle => {
    const base = { id: `${r + 1}-${i}`, label: `${row} - ${name}`, effects: {} as ObjectEffects }, dark = luminance(c) < 0.004, light = dark ? '#d9d9d9' : tintColor(c, 0.35), mid = dark ? '#404040' : mixColor(c, '#ffffff', 0.25)
    switch (r) {
      case 0: return { ...base, fill: theme.colors.light1, stroke: c, strokeWidth: 1.5, textColor: theme.colors.dark1 }
      case 1: return { ...base, fill: c, stroke: dark ? '#404040' : shadeColor(c, 0.5), strokeWidth: 1, textColor: readableOn(c) }
      case 2: return { ...base, fill: c, stroke: theme.colors.light1, strokeWidth: 2.25, effects: { shadow: { x: 0, y: 1, blur: 3, color: '#000000', opacity: 0.35 } }, textColor: readableOn(c) }
      case 3: return { ...base, fill: light, stroke: c, strokeWidth: 0.75, effects: { gradient: { from: dark ? '#f2f2f2' : tintColor(c, 0.2), to: light, angle: 90 } }, textColor: theme.colors.dark1 }
      case 4: return { ...base, fill: c, stroke: 'none', strokeWidth: 0, effects: { gradient: { from: mid, to: c, angle: 90 } }, textColor: readableOn(c) }
      default: return { ...base, fill: c, stroke: 'none', strokeWidth: 0, effects: { gradient: { from: mid, to: dark ? '#000000' : shadeColor(c, 0.75), angle: 90 }, shadow: { x: 0, y: 2.5, blur: 6, color: '#000000', opacity: 0.45 } }, textColor: readableOn(c) }
    }
  }))
}
export function shapeStylePatch(attrs: Record<string, unknown>, id: string, theme: DocTheme): Record<string, unknown> {
  const s = shapeStyles(theme).find(x => x.id === id); if (!s) throw new Error(`Unknown shape style: ${id}.`)
  const line = isLineKind(String(attrs.kind)), old = attrs.textStyle as ShapeTextStyle | null
  if (line) return { stroke: s.fill === theme.colors.light1 ? s.stroke : s.fill, strokeWidth: Math.max(1, s.strokeWidth || 1.5), effects: mergeEffects(attrs.effects as ObjectEffects | null, { shadow: s.effects.shadow ?? null, glow: null }) }
  return { fill: s.fill, stroke: s.stroke, strokeWidth: s.strokeWidth, effects: mergeEffects(attrs.effects as ObjectEffects | null, { shadow: null, gradient: null, glow: null, softEdges: 0, opacity: 1, ...s.effects }), textStyle: { ...old, color: s.textColor, gradient: null, outline: null } }
}
/** Gradient fills offered for a colour. */
export function gradientPresets(color: string): { label: string; gradient: NonNullable<ObjectEffects['gradient']> }[] {
  const light = mixColor(color, '#ffffff', 0.55), dark = shadeColor(color, 0.6)
  return [['Linear Down', light, color, 90], ['Linear Right', light, color, 0], ['Diagonal', light, color, 45], ['Dark, Linear Down', color, dark, 90], ['Dark, Linear Right', color, dark, 0], ['Dark, Diagonal', color, dark, 45]].map(([label, from, to, angle]) => ({ label: String(label), gradient: { from: String(from), to: String(to), angle: Number(angle) } }))
}

// ----- WordArt and text effects -----
export interface WordArtStyle { id: string; label: string; textStyle: ShapeTextStyle; effects: ObjectEffects }
export function wordArtStyles(theme: DocTheme): WordArtStyle[] {
  const [a1, a2, a3, a4, a5, a6] = accentsOf(theme), { dark1, dark2, light1 } = theme.colors, shadow = { x: 1.5, y: 1.5, blur: 2, color: '#000000', opacity: 0.4 }
  const s = (id: string, label: string, textStyle: ShapeTextStyle, effects: ObjectEffects = {}): WordArtStyle => ({ id, label, textStyle: { font: theme.fonts.heading, size: 36, align: 'center', vAlign: 'center', ...textStyle }, effects })
  return [
    s('fillBlack', 'Fill: Black, Text 1; Shadow', { color: dark1 }, { shadow }), s('fillAccent1', 'Fill: Accent 1; Shadow', { color: a1 }, { shadow }), s('fillAccent2', 'Fill: Accent 2; Outline', { color: a2, bold: true, outline: shadeColor(a2, 0.55) }),
    s('fillWhiteOutline1', 'Fill: White; Outline: Accent 1', { color: light1, bold: true, outline: a1 }, { shadow: { x: 1.5, y: 1.5, blur: 0, color: a1, opacity: 0.45 } }), s('fillWhiteOutline2', 'Fill: White; Outline: Accent 2', { color: light1, bold: true, outline: a2 }, { shadow: { x: 1.5, y: 1.5, blur: 0, color: a2, opacity: 0.45 } }),
    s('gradient1', 'Gradient Fill: Accent 1', { bold: true, color: a1, gradient: { from: mixColor(a1, '#ffffff', 0.35), to: shadeColor(a1, 0.6), angle: 90 } }, { shadow }), s('gradientDuo', 'Gradient Fill: Accents 1 and 2', { bold: true, color: a1, gradient: { from: a1, to: a2, angle: 0 } }), s('gradientDuo2', 'Gradient Fill: Accents 4 and 5', { bold: true, color: a4, gradient: { from: a4, to: a5, angle: 0 } }),
    s('hardShadow', 'Fill: Accent 3; Hard Shadow', { color: a3, bold: true }, { shadow: { x: 2.5, y: 2.5, blur: 0, color: mixColor(a3, '#ffffff', 0.6), opacity: 1 } }), s('glow', 'Fill: White; Glow: Accent 1', { color: light1, bold: true, outline: a1 }, { glow: { radius: 7, color: mixColor(a1, '#ffffff', 0.35) } }),
    s('reflection', 'Fill: Accent 6; Reflection', { color: a6, bold: true }, { reflection: true }), s('outlineOnly', 'Fill: Light; Outline: Dark', { color: tintColor(dark2, 0.2), bold: true, outline: dark2 })
  ]
}
export function wordArtNode(id: string, text: string, theme: DocTheme, opts: Record<string, unknown> = {}, fontSize?: number) {
  const s = wordArtStyles(theme).find(x => x.id === id); if (!s) throw new Error(`Unknown WordArt style: ${id}. Use ${wordArtStyles(theme).map(x => x.id).join(', ')}.`)
  const lines = text.split('\n'), size = fontSize ?? s.textStyle.size ?? 36, width = Math.min(460, Math.max(96, Math.max(...lines.map(l => l.length)) * size * 0.6 + 28))
  return schema.nodes.shape.create({ kind: 'textBox', text, fill: 'none', stroke: 'none', strokeWidth: 0, width: Math.round(width), height: Math.round(lines.length * size * 1.25 + 16), textStyle: { ...s.textStyle, size }, effects: Object.keys(s.effects).length ? s.effects : null, ...opts, id: newId('shape') })
}
export const insertWordArt = (id: string, text: string, fontSize?: number): Command => (state, dispatch, view) => { const node = wordArtNode(id, text, themeOf(docAttrs(state.doc).settings), {}, fontSize); assertObjectAttrs(node); return insertInline(node)(state, dispatch, view) }
/** WordArt look for a shape's existing text (Shape Format > WordArt Styles). */
export function textStylePatch(attrs: Record<string, unknown>, id: string, theme: DocTheme): Record<string, unknown> {
  const s = wordArtStyles(theme).find(x => x.id === id); if (!s) throw new Error(`Unknown WordArt style: ${id}.`)
  const old = (attrs.textStyle ?? {}) as ShapeTextStyle, plain = attrs.fill === 'none' && !attrs.strokeWidth
  return { textStyle: { ...old, bold: s.textStyle.bold ?? false, color: s.textStyle.color, outline: s.textStyle.outline ?? null, gradient: s.textStyle.gradient ?? null }, ...(plain ? { effects: mergeEffects(attrs.effects as ObjectEffects | null, { shadow: null, glow: null, reflection: false, ...s.effects }) } : {}) }
}
/** Home > Text Effects presets (w14 effects on ordinary text). */
export function textEffectPresets(theme: DocTheme): { id: string; label: string; attrs: { shadow: boolean; outline: string | null; glow: string | null } }[] {
  const [a1, a2, , a4, , a6] = accentsOf(theme), glow = (c: string) => mixColor(c, '#ffffff', 0.35), e = (shadow = false, outline: string | null = null, g: string | null = null) => ({ shadow, outline, glow: g })
  return [{ id: 'shadow', label: 'Shadow', attrs: e(true) }, { id: 'outline', label: 'Outline: Black', attrs: e(false, '#000000') }, { id: 'outline1', label: 'Outline: Accent 1', attrs: e(false, a1) }, { id: 'outline2', label: 'Outline: Accent 2', attrs: e(false, a2) }, { id: 'glow1', label: 'Glow: Accent 1', attrs: e(false, null, glow(a1)) }, { id: 'glow2', label: 'Glow: Accent 2', attrs: e(false, null, glow(a2)) }, { id: 'glow4', label: 'Glow: Accent 4', attrs: e(false, null, glow(a4)) }, { id: 'glow6', label: 'Glow: Accent 6', attrs: e(false, null, glow(a6)) }, { id: 'outlineShadow', label: 'Outline and Shadow', attrs: e(true, a1) }]
}

// ----- arrange -----
const floats = (a: Record<string, unknown>) => !!a.position && !['inline', 'topBottom'].includes(String(a.wrap))
const isBehind = (a: Record<string, unknown>) => a.wrap === 'behind'
/** Floating objects of one layer (behind or in front of the text), bottom to top. */
export function floatingObjects(state: EditorState, behind?: boolean): { pos: number; attrs: Record<string, unknown> }[] {
  const out: { pos: number; attrs: Record<string, unknown>; z: number }[] = []
  state.doc.descendants((n, pos) => { if (['image', 'shape'].includes(n.type.name) && floats(n.attrs) && (behind === undefined || isBehind(n.attrs) === behind)) out.push({ pos, attrs: n.attrs, z: (n.attrs.position as ObjectPosition).z ?? 0 }) })
  return out.sort((a, b) => a.z - b.z || a.pos - b.pos)
}
export type StackMove = 'forward' | 'backward' | 'toFront' | 'toBack'
/** Bring Forward / Send Backward: renumbers the layer so the order is stored for every object in it. */
export const stackObject = (pos: number, move: StackMove): Command => (state, dispatch) => {
  const node = state.doc.nodeAt(pos); if (!node || !['image', 'shape'].includes(node.type.name) || !floats(node.attrs)) return false
  const list = floatingObjects(state, isBehind(node.attrs)), from = list.findIndex(o => o.pos === pos), to = move === 'toFront' ? list.length - 1 : move === 'toBack' ? 0 : from + (move === 'forward' ? 1 : -1)
  if (from < 0 || to < 0 || to >= list.length || to === from) return false
  if (dispatch) {
    list.splice(to, 0, ...list.splice(from, 1)); const tr = state.tr
    list.forEach((o, z) => { const position = o.attrs.position as ObjectPosition; if ((position.z ?? 0) !== z) tr.setNodeMarkup(o.pos, undefined, { ...o.attrs, position: { ...position, z } }) })
    if (state.selection instanceof NodeSelection) tr.setSelection(NodeSelection.create(tr.doc, state.selection.from))
    dispatch(tr)
  }
  return true
}
/** Move several objects in one step (align, distribute, group drag). */
export const placeObjects = (moves: { pos: number; position: ObjectPosition; wrap?: string }[]): Command => (state, dispatch) => {
  if (!moves.length || moves.some(m => !['image', 'shape'].includes(state.doc.nodeAt(m.pos)?.type.name ?? ''))) return false
  if (dispatch) { const tr = state.tr; for (const m of moves) { const n = state.doc.nodeAt(m.pos)!; tr.setNodeMarkup(m.pos, undefined, { ...n.attrs, position: m.position, ...(m.wrap ? { wrap: m.wrap } : {}) }) } if (state.selection instanceof NodeSelection) tr.setSelection(NodeSelection.create(tr.doc, state.selection.from)); dispatch(tr) }
  return true
}

// ----- page borders -----
export function checkPageBorders(b: PageBorders | null): PageBorders | null {
  if (b === null) return null
  const sides = (['top', 'right', 'bottom', 'left'] as const).filter(s => b[s])
  if (!['page', 'text'].includes(b.offsetFrom) || !['allPages', 'firstPage', 'notFirstPage'].includes(b.display)) throw new Error('Page borders need offsetFrom (page or text) and display (allPages, firstPage or notFirstPage).')
  for (const s of sides) { const x = b[s]!; if (!/^[a-zA-Z]{1,40}$/.test(x.style) || !(x.width >= 0.25 && x.width <= 12) || !/^#[0-9a-f]{6}$/i.test(x.color) || !(x.space >= 0 && x.space <= 31)) throw new Error('Each page border side needs a style, width 0.25-12 pt, #rrggbb color and space 0-31 pt.') }
  return sides.length ? b : null
}
export const setPageBorders = (borders: PageBorders | null, scope: 'document' | 'section' = 'document'): Command => { const pageBorders = checkPageBorders(borders); return scope === 'section' ? setSectionAttrs({ pageBorders }) : setAllSectionAttrs({ pageBorders }) }
export const boxBorders = (style: string, width: number, color: string, extra: Partial<PageBorders> = {}): PageBorders => { const s = { style, width, color, space: 24 }; return { offsetFrom: 'page', display: 'allPages', top: s, right: s, bottom: s, left: s, ...extra } }
export { applyVariant, colorVariants }
