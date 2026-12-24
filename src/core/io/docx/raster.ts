/** PNG fallbacks for SVG (and WebP) pictures. The renderer registers a canvas rasteriser; core itself has no DOM. */
import type { Node as PMNode } from 'prosemirror-model'
import type { BlockJSON, SectionAttrs } from '../../model/schema'
export interface RasterRequest { src: string; width: number; height: number; saturation?: number }
export type Rasterizer = (r: RasterRequest) => Promise<string | null>
let rasterizer: Rasterizer | null = null
export function setRasterizer(r: Rasterizer | null): void { rasterizer = r }
/** A transparent pixel, used when no rasteriser is available (Word then still shows the SVG). */
export const EMPTY_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
const needs = (a: Record<string, unknown>) => /^data:image\/(svg\+xml|webp|avif)/i.test(String(a.src))
const saturationOf = (a: Record<string, unknown>) => { const s = (a.effects as { saturation?: number } | null)?.saturation; return typeof s === 'number' && s !== 100 && s !== 0 ? s : undefined }
export const rasterKey = (a: Record<string, unknown>) => `${saturationOf(a) ?? ''}|${a.src}`
/** PNG data by picture for every image in the document that needs one. */
export async function rasterize(doc: PMNode): Promise<Map<string, string>> {
  const jobs = new Map<string, RasterRequest>(), out = new Map<string, string>()
  const add = (a: Record<string, unknown>) => { const sat = saturationOf(a); if (needs(a) || sat !== undefined) { const key = rasterKey(a), w = Number(a.width) || 144, h = Number(a.height) || 108, old = jobs.get(key); if (!old || old.width < w) jobs.set(key, { src: String(a.src), width: w, height: h, ...(sat !== undefined ? { saturation: sat } : {}) }) } }
  const json = (blocks: BlockJSON[] | undefined) => { const visit = (n: BlockJSON) => { if (n.type === 'image') add(n.attrs as Record<string, unknown>); if (Array.isArray(n.content)) (n.content as BlockJSON[]).forEach(visit) }; blocks?.forEach(visit) }
  doc.descendants(n => { if (n.type.name === 'image') add(n.attrs); else if (n.type.name === 'footnote') json(n.attrs.content); else if (n.type.name === 'section') { const a = n.attrs as SectionAttrs; for (const set of [a.headers, a.footers]) for (const v of Object.values(set ?? {})) json(v) } return true })
  if (rasterizer) for (const [key, job] of jobs) { try { const png = await rasterizer(job), m = png && /^data:image\/png;base64,([\s\S]+)$/.exec(png); if (m) out.set(key, m[1]) } catch { /* the SVG itself is still written */ } }
  return out
}
