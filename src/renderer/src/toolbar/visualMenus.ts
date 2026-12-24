/** Menus of the Picture/Shape Format tab, Layout > Arrange and the context menu. */
import type { MenuItem } from '@renderer/state/ui'
import type { ShapeOptions, ShapeTextStyle } from '@core/model/schema'
import { SHAPES } from '@core/model/shapeGeometry'
import { editingState } from '@renderer/commands/focus'
import { selectedObject } from '@renderer/commands/actions/common'
import { CROP_RATIOS } from '@renderer/commands/actions/visual'
import { groupKey } from '@renderer/editor/arrange'

const m = (label: string, command: string, arg?: unknown, extra: Partial<MenuItem> = {}): MenuItem => ({ label, command, arg, ...extra }), sep: MenuItem = { separator: true }
const attrs = (): Record<string, unknown> => selectedObject(editingState())?.node.attrs ?? {}
export const stackMenu = (dir: 'forward' | 'backward'): MenuItem[] => dir === 'forward'
  ? [m('Bring Forward', 'picture.stack', 'forward'), m('Bring to Front', 'picture.stack', 'toFront'), m('Bring in Front of Text', 'picture.order', 'front')]
  : [m('Send Backward', 'picture.stack', 'backward'), m('Send to Back', 'picture.stack', 'toBack'), m('Send Behind Text', 'picture.order', 'back')]
export function alignMenu(): MenuItem[] {
  const many = (groupKey.getState(editingState())?.extra.length ?? 0) > 0, a = (l: string, v: string) => m(l, 'picture.alignObjects', v)
  const six = (to = '') => [a('Align Left', 'left' + to), a('Align Center', 'center' + to), a('Align Right', 'right' + to), sep, a('Align Top', 'top' + to), a('Align Middle', 'middle' + to), a('Align Bottom', 'bottom' + to)]
  return [{ label: many ? 'Align Selected Objects' : 'Align to Margin', heading: true }, ...six(), sep, a('Distribute Horizontally', 'distributeH'), a('Distribute Vertically', 'distributeV'), ...(many ? [] : [sep, { label: 'Align to Page', submenu: six(' page') }])]
}
export const rotateMenu = (): MenuItem[] => [m('Rotate Right 90°', 'picture.rotate', 90), m('Rotate Left 90°', 'picture.rotate', -90), m('Flip Vertical', 'picture.flip', 'v'), m('Flip Horizontal', 'picture.flip', 'h'), sep, m('More Rotation Options…', 'picture.format', 'size')]
export function cropMenu(): MenuItem[] {
  const shapes: [string, string[]][] = [['Basic', ['ellipse', 'roundRect', 'triangle', 'diamond', 'hexagon', 'octagon', 'heart', 'teardrop', 'cloud']], ['Stars and Arrows', ['star5', 'star6', 'star8', 'rightArrow', 'chevron', 'homePlate']], ['Rectangles', ['snip1Rect', 'snip2DiagRect', 'round2SameRect', 'round2DiagRect', 'parallelogram', 'trapezoid']]]
  const cur = (attrs().effects as { shape?: string } | null)?.shape
  return [m('Crop', 'picture.crop'), { label: 'Crop to Shape', submenu: [m('Rectangle (None)', 'picture.cropShape', null, { checked: !cur }), ...shapes.flatMap(([, list]) => [sep, ...list.filter(k => SHAPES[k]).map(k => m(SHAPES[k].label, 'picture.cropShape', k, { checked: cur === k }))])] },
    { label: 'Aspect Ratio', submenu: CROP_RATIOS.map(r => m(r, 'picture.cropRatio', r)) }, sep, m('Remove Crop', 'picture.resetCrop')]
}
export const iconWeightMenu = (): MenuItem[] => [1, 1.5, 2, 2.5, 3].map(w => m(`${w} pt`, 'picture.iconWeight', w, { checked: (attrs().source as { strokeWidth?: number } | null)?.strokeWidth === w }))
export function outlineMenu(arrows: boolean): MenuItem[] {
  const a = attrs(), border = a.border as { width?: number; style?: string } | null | undefined, width = border !== undefined ? border?.width : a.strokeWidth, o = (a.options ?? {}) as ShapeOptions
  const dashes: [string, string][] = border !== undefined ? [['solid', 'Solid'], ['dash', 'Dashed'], ['dot', 'Dotted']] : [['solid', 'Solid'], ['dot', 'Round Dot'], ['dash', 'Dash'], ['dashDot', 'Dash Dot'], ['longDash', 'Long Dash'], ['longDashDot', 'Long Dash Dot']]
  const dash = border !== undefined ? ({ dashed: 'dash', dotted: 'dot' } as Record<string, string>)[border?.style ?? ''] ?? 'solid' : o.dash ?? 'solid'
  const ends: [string, [string, string]][] = [['No Arrows', ['none', 'none']], ['Arrow at End', ['none', 'triangle']], ['Arrow at Start', ['triangle', 'none']], ['Arrows at Both Ends', ['triangle', 'triangle']], ['Open Arrow at End', ['none', 'arrow']], ['Stealth Arrow at End', ['none', 'stealth']], ['Dot to Arrow', ['oval', 'triangle']], ['Dots at Both Ends', ['oval', 'oval']], ['Diamonds at Both Ends', ['diamond', 'diamond']]]
  return [{ label: 'Weight', submenu: [0.25, 0.5, 0.75, 1, 1.5, 2.25, 3, 4.5, 6].map(w => m(`${w} pt`, 'picture.borderWidth', w, { checked: width === w })) }, { label: 'Dashes', submenu: dashes.map(([v, l]) => m(l, 'picture.borderDash', v, { checked: dash === v })) },
    ...(arrows ? [{ label: 'Arrows', submenu: ends.map(([l, v]) => m(l, 'picture.arrows', v, { checked: (o.headEnd ?? 'none') === v[0] && (o.tailEnd ?? 'none') === v[1] })) }] : []), sep, m('More Lines…', 'picture.format', 'fill')]
}
export function textAlignMenu(): MenuItem[] {
  const t = (attrs().textStyle ?? {}) as ShapeTextStyle, box = attrs().kind === 'textBox', v = t.vAlign ?? (box ? 'top' : 'center'), h = t.align ?? (box ? 'left' : 'center'), s = (l: string, patch: ShapeTextStyle, on: boolean) => m(l, 'picture.textStyle', patch, { checked: on })
  return [s('Top', { vAlign: 'top' }, v === 'top'), s('Middle', { vAlign: 'center' }, v === 'center'), s('Bottom', { vAlign: 'bottom' }, v === 'bottom'), sep, s('Left', { align: 'left' }, h === 'left'), s('Center', { align: 'center' }, h === 'center'), s('Right', { align: 'right' }, h === 'right'), sep, m('Text Options…', 'picture.format', 'text')]
}
/** Context menu entries of the selected picture, shape or chart. */
export function objectItems(type: string): MenuItem[] {
  const a = attrs(), source = (a.source as { kind?: string } | null)?.kind, floating = !!a.position
  return [
    ...(source ? [m(source === 'icon' ? 'Change Icon…' : 'Edit Diagram…', 'picture.editSource')] : []),
    ...(type === 'image' ? [m('Crop', 'picture.crop'), m('Change Picture…', 'picture.change')] : []),
    ...(type === 'shape' ? [m('Edit Text', 'picture.editText')] : []),
    ...(floating ? [{ label: 'Bring to Front', submenu: stackMenu('forward') }, { label: 'Send to Back', submenu: stackMenu('backward') }, { label: 'Align', submenu: alignMenu() }] : []),
    ...(type !== 'chart' ? [{ label: 'Rotate', submenu: rotateMenu() }, m(type === 'image' ? 'Format Picture…' : 'Format Shape…', 'picture.format')] : [])
  ]
}
