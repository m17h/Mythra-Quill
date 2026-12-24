/** Icons are SVG pictures with a recolourable stroke (`source.kind = 'icon'`). PURE: the icon outlines come from the caller. */
import { escXml, sourceMetadata, svgDataUrl } from './svg'

export type IconNode = [tag: string, attrs: Record<string, string | number>][]
export interface IconSource { kind: 'icon'; name: string; color: string; strokeWidth: number; node: IconNode }
const TAGS = new Set(['path', 'circle', 'ellipse', 'line', 'rect', 'polyline', 'polygon', 'g'])

export function checkIcon(s: unknown): IconSource {
  const i = s as IconSource
  if (!i || i.kind !== 'icon' || typeof i.name !== 'string' || !/^#[0-9a-f]{6}$/i.test(i.color) || !(i.strokeWidth >= 0.25 && i.strokeWidth <= 6) || !Array.isArray(i.node) || i.node.length > 100 || i.node.some(n => !Array.isArray(n) || !TAGS.has(n[0]) || !n[1] || typeof n[1] !== 'object')) throw new Error('Invalid icon.')
  return i
}
export function iconSvg(i: IconSource): string {
  const body = i.node.map(([tag, attrs]) => `<${tag}${Object.entries(attrs).filter(([k]) => k !== 'key' && /^[a-zA-Z-]+$/.test(k) && !/^on/i.test(k)).map(([k, v]) => ` ${k}="${escXml(v === 'currentColor' ? i.color : v)}"`).join('')}/>`).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 24 24">${sourceMetadata(i)}<g fill="none" stroke="${i.color}" stroke-width="${i.strokeWidth}" stroke-linecap="round" stroke-linejoin="round">${body}</g></svg>`
}
export function iconImage(i: IconSource, size = 48): { src: string; alt: string; width: number; height: number; source: IconSource } {
  checkIcon(i)
  return { src: svgDataUrl(iconSvg(i)), alt: `${i.name.replace(/-/g, ' ')} icon`, width: size, height: size, source: i }
}
