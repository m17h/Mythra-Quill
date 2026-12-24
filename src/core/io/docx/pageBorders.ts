/** Section page borders <-> w:pgBorders. */
import { child, tag, type X } from './xml'
import { rgb } from './properties'
import type { PageBorders, PageBorderSide } from '../../model/schema'
export const BORDER_SIDES = ['top', 'left', 'bottom', 'right'] as const
export function pageBordersXml(b: PageBorders | null | undefined): string {
  if (!b) return ''
  const body = BORDER_SIDES.map(side => { const s = b[side]; return s && s.style !== 'none' ? tag('w:' + side, { 'w:val': s.style, 'w:sz': Math.min(96, Math.max(2, Math.round(s.width * 8))), 'w:space': Math.min(31, Math.round(s.space)), 'w:color': rgb(s.color), 'w:shadow': b.shadow ? 1 : undefined }) : '' }).join('')
  return body ? tag('w:pgBorders', { 'w:offsetFrom': b.offsetFrom, 'w:display': b.display === 'allPages' ? undefined : b.display }, body) : ''
}
export function readPageBorders(x?: X): PageBorders | null {
  if (!x) return null
  const out: PageBorders = { offsetFrom: x.attrs.offsetFrom === 'page' ? 'page' : 'text', display: x.attrs.display === 'firstPage' || x.attrs.display === 'notFirstPage' ? x.attrs.display : 'allPages' }
  let any = false
  for (const side of BORDER_SIDES) {
    const e = child(x, side); if (!e || ['none', 'nil'].includes(e.attrs.val)) continue
    // Art borders (apples, stars ...) have no drawing here: keep the frame as a plain line of a similar weight.
    const known = /^(single|thick|double|dotted|dashed|dotDash|dotDotDash|triple|thinThick\w*|thickThin\w*|wave|doubleWave|dashSmallGap|dashDotStroked|threeDEmboss|threeDEngrave|outset|inset)$/.test(e.attrs.val), color = e.attrs.color && e.attrs.color !== 'auto' ? '#' + e.attrs.color.toLowerCase() : '#000000'
    const s: PageBorderSide = { style: known ? e.attrs.val : 'single', width: known ? Number(e.attrs.sz ?? 4) / 8 : 3, color, space: Number(e.attrs.space ?? 0) }
    out[side] = s; any = true; if (['1', 'true', 'on'].includes(e.attrs.shadow)) out.shadow = true
  }
  return any ? out : null
}
