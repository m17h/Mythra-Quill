/** Themes, page borders, covers, WordArt, icons, diagrams and Picture/Shape Format commands. */
import type { Command } from 'prosemirror-state'
import { NodeSelection } from 'prosemirror-state'
import type { Node as PMNode } from 'prosemirror-model'
import * as core from '@core/commands'
import { docAttrs } from '@core/model/document'
import type { DocTheme, ObjectEffects, ObjectPosition, ShapeOptions, ShapeTextStyle } from '@core/model/schema'
import { FONT_PAIRS, THEMES, themeOf } from '@core/model/themes'
import { isLineKind, isOpenKind, SHAPES } from '@core/model/shapeGeometry'
import { drawSource } from '@core/model/generated'
import { toast, useUi } from '@renderer/state/ui'
import { finishCrop, flushShapeText, ImageView, selectedObjectView, ShapeView, useObjectMode } from '@renderer/editor/nodeviews/objects'
import { alignSelection, type AlignHow } from '@renderer/editor/arrange'
import { hasShapeText } from '@renderer/editor/picture'
import { choosePictures, readPicture } from '@renderer/pictures/readPicture'
import type { CommandDef } from '../registry'
import { can, docState, editingState, exec, target } from '../focus'
import { dialogCmd, docCmd, readOnly, selectedObject } from './common'

export const currentTheme = (): DocTheme => themeOf(docAttrs(docState().doc).settings)
type Attrs = Record<string, unknown>
type Kind = 'image' | 'shape' | 'chart'
/** A command on the selected object: `make` returns the attribute changes, or null when it does not apply. */
const onObject = (kinds: Kind[], make: (attrs: Attrs, node: PMNode) => Attrs | null): Command => (state, dispatch) => {
  const o = selectedObject(state); if (!o || !kinds.includes(o.node.type.name as Kind)) return false
  return core.patchObject(o.pos, a => make(a, o.node))(state, dispatch)
}
const effects = (kinds: Kind[], make: (attrs: Attrs) => ObjectEffects | null): Command => onObject(kinds, a => { const patch = make(a); return patch && { effects: core.mergeEffects(a.effects as ObjectEffects | null, patch) } })
const effectsNow = (): ObjectEffects => (selectedObject(editingState())?.node.attrs.effects as ObjectEffects | null) ?? {}
const options = (make: (o: ShapeOptions, a: Attrs) => ShapeOptions | null): Command => onObject(['shape'], a => { const next = make((a.options as ShapeOptions | null) ?? {}, a); return next && { options: Object.keys(next).length ? next : null } })
const textStyle = (make: (t: ShapeTextStyle, a: Attrs) => ShapeTextStyle | null): Command => onObject(['shape'], a => { const next = hasShapeText(String(a.kind)) ? make((a.textStyle as ShapeTextStyle | null) ?? {}, a) : null; return next && { textStyle: next } })
const objectIs = (...kinds: Kind[]) => () => { const o = selectedObject(editingState()); return !readOnly() && !!o && kinds.includes(o.node.type.name as Kind) }
const shapeWithText = () => { const o = selectedObject(editingState()); return !readOnly() && o?.node.type.name === 'shape' && hasShapeText(o.node.attrs.kind) }
const textView = () => target('text').view
const objectView = () => { const v = textView(); return v ? selectedObjectView(v) : null }

/** Keep a picture, shape or chart selected after inserting it, so its tab opens and typing goes into a shape. */
export const selectInserted = (cmd: Command): Command => (state, dispatch, view) => cmd(state, dispatch && (tr => {
  const $p = tr.selection.$from, node = $p.nodeBefore
  dispatch(node && ['image', 'shape', 'chart'].includes(node.type.name) ? tr.setSelection(NodeSelection.create(tr.doc, $p.pos - node.nodeSize)) : tr)
}), view)

/** Where an inline object is shown now, as an anchored position: floating it leaves it in place. */
export function anchoredPosition(pos: number, behindText: boolean): ObjectPosition {
  const base: ObjectPosition = { h: { relative: 'column', offset: 0 }, v: { relative: 'paragraph', offset: 0 }, behindText }, view = textView()
  try {
    const dom = view?.nodeDOM(pos), para = view?.nodeDOM(view.state.doc.resolve(pos).before()); if (!(dom instanceof HTMLElement) || !(para instanceof HTMLElement)) return base
    const a = dom.getBoundingClientRect(), b = para.getBoundingClientRect(), k = (b.width / (para.offsetWidth || b.width) || 1) * 96 / 72, r = (n: number) => Math.round(n * 10) / 10
    if (a.width) { base.h.offset = r((a.left - b.left) / k + (parseFloat(getComputedStyle(para).marginLeft) || 0) * 0.75); base.v.offset = r((a.top - b.top) / k) }
  } catch { /* detached */ }
  return base
}

/** Text effects on ordinary text, or on the text of a selected shape. */
export function textEffect(arg: unknown): Command {
  const preset = typeof arg === 'string' ? core.textEffectPresets(currentTheme()).find(p => p.id === arg)?.attrs : arg as { shadow?: boolean; outline?: string | null; glow?: string | null } | null
  return (state, dispatch) => {
    if (selectedObject(state)?.node.type.name === 'shape') return textStyle(t => ({ ...t, outline: preset?.outline ?? null }))(state, dispatch)
    return preset && (preset.shadow || preset.outline || preset.glow) ? core.setFormat('text_effect', { shadow: !!preset.shadow, outline: preset.outline ?? null, glow: preset.glow ?? null })(state, dispatch) : core.removeFormat('text_effect')(state, dispatch)
  }
}

async function changePicture(): Promise<void> {
  const o = selectedObject(editingState()); if (!o) return
  const [file] = await choosePictures(false); if (!file) return
  const img = await readPicture(file)
  // Word keeps the width and lets the height follow the new picture.
  exec((state, dispatch) => { const n = state.doc.nodeAt(o.pos); if (n?.type.name !== 'image' || n.attrs.src !== o.node.attrs.src) return false; const width = Number(n.attrs.width) || img.width; return core.patchObject(o.pos, () => ({ src: img.src, alt: img.alt, title: '', source: null, crop: null, width, height: Math.round(width * img.height / img.width * 10) / 10 }))(state, dispatch) }, true, 'text')
}

/** Home tab formatting for the text of a selected shape. Null: the command does not apply to shapes. */
export function shapeTextFormat(id: string, arg: unknown): Command | null {
  switch (id) {
    case 'format.bold': return textStyle(t => ({ ...t, bold: !t.bold }))
    case 'format.italic': return textStyle(t => ({ ...t, italic: !t.italic }))
    case 'format.fontFamily': return textStyle(t => typeof arg === 'string' && arg.trim() ? { ...t, font: arg } : null)
    case 'format.fontSize': return textStyle(t => Number(arg) >= 1 && Number(arg) <= 1638 ? { ...t, size: Number(arg) } : null)
    case 'format.growFont': return textStyle(t => ({ ...t, size: core.nextFontSize(t.size ?? 11, 1) }))
    case 'format.shrinkFont': return textStyle(t => ({ ...t, size: core.nextFontSize(t.size ?? 11, -1) }))
    case 'format.fontColor': return textStyle(t => { const { color: _c, gradient: _g, ...rest } = t; return typeof arg === 'string' ? { ...rest, color: arg.toLowerCase() } : rest })
    case 'format.alignLeft': return textStyle(t => ({ ...t, align: 'left' }))
    case 'format.alignCenter': return textStyle(t => ({ ...t, align: 'center' }))
    case 'format.alignRight': return textStyle(t => ({ ...t, align: 'right' }))
    case 'format.clear': return onObject(['shape'], () => ({ textStyle: null }))
    default: return null
  }
}
/** Route the Home tab's text commands to a selected shape, and store text being typed in it before any other change. */
export function withShapeText(defs: CommandDef[]): CommandDef[] {
  return defs.map(d => {
    const shape = () => selectedObject(editingState())?.node.type.name === 'shape', formats = shapeTextFormat(d.id, undefined) !== null, edits = /^(format|picture)\./.test(d.id)
    if (!formats && !edits) return d
    const { run, enabled } = d
    // Changed in place: a command reads its own scope when it runs.
    return Object.assign(d, {
      run: (arg?: unknown) => {
        const typing = edits && useObjectMode.getState().editingText && flushShapeText(textView())
        const cmd = formats && shape() ? shapeTextFormat(d.id, arg) : null
        const result = cmd ? void exec(cmd, !typing, 'text') : run(arg)
        if (typing) setTimeout(() => { const v = objectView(); if (v instanceof ShapeView && !useUi.getState().dialog) v.editText('') }, 0)
        return result
      },
      ...(formats ? { enabled: (arg?: unknown) => shape() ? !readOnly() && can(shapeTextFormat(d.id, arg)!, 'text') : enabled ? enabled(arg) : true } : {})
    })
  })
}

const ratios: Record<string, number> = { '1:1': 1, '2:3': 2 / 3, '3:4': 3 / 4, '4:5': 4 / 5, '3:2': 3 / 2, '4:3': 4 / 3, '16:9': 16 / 9, '16:10': 1.6 }
export const CROP_RATIOS = Object.keys(ratios)

export function visualCommands(): CommandDef[] {
  const docWide = () => !readOnly() && can(core.setSettings({}))
  return [
    // ----- Design -----
    { ...docCmd('design.theme', 'Themes', arg => typeof arg === 'string' ? core.applyTheme(core.themeByName(arg)) : core.applyTheme(arg as Partial<DocTheme>)), enabled: docWide, choices: () => THEMES.map(t => ({ label: t.name, arg: t.name })) },
    { ...docCmd('design.themeColors', 'Colors', arg => core.applyTheme({ colors: typeof arg === 'string' ? core.themeByName(arg).colors : arg as DocTheme['colors'] })), enabled: docWide },
    { ...docCmd('design.themeFonts', 'Fonts', arg => { const p = typeof arg === 'string' ? FONT_PAIRS.find(f => f.name === arg) : arg as { heading: string; body: string }; if (!p) throw new Error('Unknown theme fonts.'); return core.applyTheme({ fonts: { heading: p.heading, body: p.body } }) }), enabled: docWide },
    dialogCmd('design.customColors', 'Customize Colors…', { type: 'themeColors' }, { enabled: docWide }),
    dialogCmd('design.customFonts', 'Customize Fonts…', { type: 'themeFonts' }, { enabled: docWide }),
    dialogCmd('design.pageBorders', 'Page Borders…', { type: 'pageBorders' }, { enabled: docWide }),
    // ----- Insert -----
    { ...docCmd('insert.coverPage', 'Cover Page', arg => core.insertCover(typeof arg === 'string' ? arg : core.COVERS[0].id)), enabled: () => !readOnly(), choices: () => core.COVERS.map(c => ({ label: c.label, arg: c.id })) },
    docCmd('insert.removeCover', 'Remove Current Cover Page', () => core.removeCover),
    { id: 'insert.wordArt', label: 'WordArt', doc: true, scope: 'text', run: arg => { exec(selectInserted(core.insertWordArt(typeof arg === 'string' ? arg : 'fillAccent1', 'Your text here')), true, 'text'); setTimeout(() => { const v = objectView(); if (v instanceof ShapeView) v.editText() }, 0) }, enabled: () => !readOnly() && can(core.insertShape('textBox', {}), 'text') },
    dialogCmd('insert.icons', 'Icons…', { type: 'icons' }, { enabled: () => !readOnly() && can(core.insertShape('rect', {}), 'text') }),
    dialogCmd('insert.diagram', 'Diagram…', { type: 'diagram' }, { enabled: () => !readOnly() && can(core.insertShape('rect', {}), 'text') }),
    docCmd('format.textEffect', 'Text Effects', textEffect),
    // ----- Pictures -----
    { id: 'picture.crop', label: 'Crop', doc: true, enabled: objectIs('image'), checked: () => useObjectMode.getState().cropping, run: () => { const v = objectView(); if (v instanceof ImageView) { if (v.cropping) finishCrop(true); else v.startCrop() } } },
    { id: 'picture.cropRatio', label: 'Aspect Ratio', doc: true, enabled: objectIs('image'), run: arg => { const v = objectView(); if (v instanceof ImageView) v.setCropRatio(ratios[String(arg)] ?? null) } },
    docCmd('picture.cropShape', 'Crop to Shape', arg => effects(['image'], () => ({ shape: typeof arg === 'string' && SHAPES[arg] && !['rect'].includes(arg) ? arg : null, cornerRadius: 0 }))),
    docCmd('picture.resetCrop', 'Remove Crop', () => onObject(['image'], a => { const c = a.crop as { top?: number; right?: number; bottom?: number; left?: number } | null; return c ? { crop: null, width: Math.round(Number(a.width) / (1 - ((c.left ?? 0) + (c.right ?? 0)) / 100) * 10) / 10, height: Math.round(Number(a.height) / (1 - ((c.top ?? 0) + (c.bottom ?? 0)) / 100) * 10) / 10 } : null })),
    docCmd('picture.effects', 'Effects', arg => effects(['image', 'shape'], () => (arg ?? {}) as ObjectEffects)),
    docCmd('picture.recolor', 'Color', arg => effects(['image'], () => core.recolorPresets(currentTheme()).find(p => p.id === (arg ?? 'none'))?.effects ?? null)),
    docCmd('picture.style', 'Picture Styles', arg => onObject(['image'], a => core.pictureStylePatch(a, String(arg ?? 'plain'), currentTheme()))),
    docCmd('picture.flip', 'Flip', arg => effects(['image', 'shape'], () => arg === 'v' ? { flipV: !effectsNow().flipV } : { flipH: !effectsNow().flipH })),
    { id: 'picture.change', label: 'Change Picture…', doc: true, enabled: objectIs('image'), run: changePicture },
    dialogCmd('picture.compress', 'Compress Pictures…', () => ({ type: 'compress', pos: selectedObject(docState())?.node.type.name === 'image' ? selectedObject(docState())!.pos : undefined }), { enabled: () => !readOnly() }),
    dialogCmd('picture.format', 'Format Object…', arg => ({ type: 'formatObject', tab: typeof arg === 'string' ? arg : undefined }), { enabled: objectIs('image', 'shape') }),
    { id: 'picture.editSource', label: 'Edit…', doc: true, enabled: () => { const o = selectedObject(editingState()); return !readOnly() && !!o && (o.node.type.name === 'chart' || !!o.node.attrs.source) }, run: () => {
      const o = selectedObject(editingState()); if (!o) return
      const kind = o.node.type.name === 'chart' ? 'chart' : (o.node.attrs.source as { kind?: string } | null)?.kind
      if (kind === 'chart' || kind === 'diagram') useUi.getState().openDialog({ type: kind, pos: o.pos })
      else if (kind === 'icon') useUi.getState().openDialog({ type: 'icons', pos: o.pos })
      else toast('This object cannot be edited here.')
    } },
    docCmd('picture.iconColor', 'Icon Color', arg => onObject(['image'], a => { const s = a.source as Attrs | null; if (s?.kind !== 'icon') return null; const source = { ...s, color: typeof arg === 'string' ? arg.toLowerCase() : currentTheme().colors.dark1 }, src = drawSource(source); return src ? { source, src } : null })),
    docCmd('picture.iconWeight', 'Line Weight', arg => onObject(['image'], a => { const s = a.source as Attrs | null; if (s?.kind !== 'icon') return null; const source = { ...s, strokeWidth: Number(arg ?? 2) }, src = drawSource(source); return src ? { source, src } : null })),
    // ----- Shapes -----
    docCmd('picture.shapeStyle', 'Shape Styles', arg => onObject(['shape'], a => core.shapeStylePatch(a, String(arg ?? '2-1'), currentTheme()))),
    docCmd('picture.changeShape', 'Change Shape', arg => onObject(['shape'], a => ({ kind: typeof arg === 'string' ? arg : a.kind, options: (() => { const { adjust: _a, preset: _p, path: _d, ...rest } = (a.options ?? {}) as ShapeOptions; return Object.keys(rest).length ? rest : null })() })), { enabled: () => { const o = selectedObject(editingState()); return !readOnly() && o?.node.type.name === 'shape' && !isLineKind(o.node.attrs.kind) } }),
    { id: 'picture.editText', label: 'Edit Text', doc: true, enabled: shapeWithText, run: () => { setTimeout(() => { const v = objectView(); if (v instanceof ShapeView) v.editText('') }, 0) } },
    docCmd('picture.gradient', 'Gradient', arg => effects(['shape'], a => isOpenKind(String(a.kind)) ? null : { gradient: (arg ?? null) as ObjectEffects['gradient'] })),
    docCmd('picture.borderWidth', 'Weight', arg => onObject(['image', 'shape'], (a, n) => { const width = Number(arg ?? 1), old = a.border as Attrs | null; return n.type.name === 'image' ? { border: { color: '#000000', ...old, width } } : { strokeWidth: width, stroke: a.stroke === 'none' ? currentTheme().colors.dark1 : a.stroke } })),
    docCmd('picture.borderDash', 'Dashes', arg => (s, d) => selectedObject(s)?.node.type.name === 'image' ? onObject(['image'], a => ({ border: { color: '#000000', width: 1, ...(a.border as Attrs | null), style: arg === 'dot' ? 'dotted' : arg === 'solid' || !arg ? 'solid' : 'dashed' } }))(s, d) : options(o => { const { dash: _d, ...rest } = o; return arg && arg !== 'solid' ? { ...rest, dash: arg as ShapeOptions['dash'] } : rest })(s, d)),
    docCmd('picture.arrows', 'Arrows', arg => options((o, a) => { if (!isOpenKind(String(a.kind))) return null; const [head, tail] = (arg ?? ['none', 'none']) as [ShapeOptions['headEnd'], ShapeOptions['tailEnd']]; return { ...o, headEnd: head, tailEnd: tail } })),
    docCmd('picture.textArt', 'WordArt Styles', arg => onObject(['shape'], a => hasShapeText(String(a.kind)) ? core.textStylePatch(a, String(arg ?? 'fillAccent1'), currentTheme()) : null)),
    docCmd('picture.textStyle', 'Shape Text', arg => textStyle(t => ({ ...t, ...(arg as ShapeTextStyle | undefined) }))),
    // ----- Arrange -----
    docCmd('picture.stack', 'Arrange', arg => (s, d) => { const o = selectedObject(s); return !!o && core.stackObject(o.pos, (arg ?? 'forward') as core.StackMove)(s, d) }),
    docCmd('picture.alignObjects', 'Align', arg => { const [how, to] = String(arg ?? 'left').split(' '); return alignSelection(how as AlignHow, to === 'page' ? 'page' : 'margin') })
  ]
}
