/** Pictures and charts for formats that can't hold what the document does: drawn once in the browser as PNG. */
import { schema } from '@core/model/schema'
import type { Node as PMNode } from 'prosemirror-model'
import { readDataUrl } from '@core/io/binary'
import { chartSvg, type ChartAttrs } from '@renderer/editor/layout/chart'

interface Crop { left?: number; right?: number; top?: number; bottom?: number }
interface JSONNode { type: string; attrs?: Record<string, any>; content?: JSONNode[] }
/** A picture is drawn once per session, however often the document is saved. */
const drawn = new Map<string, Promise<string | null>>()
const MAX_KEPT = 200

async function load(src: string): Promise<HTMLImageElement> {
  const img = new Image(); img.src = src
  await img.decode()
  return img
}
async function draw(src: string, width: number, height: number, crop?: Crop | null, rotation = 0): Promise<string | null> {
  try {
    const img = await load(src), svg = src.startsWith('data:image/svg')
    // Vector pictures are drawn at three times their size on the page, so they stay sharp in print.
    const nw = svg ? Math.max(1, width * 4 / 3 * 3) : img.naturalWidth || width, nh = svg ? Math.max(1, height * 4 / 3 * 3) : img.naturalHeight || height
    const c = { left: crop?.left ?? 0, right: crop?.right ?? 0, top: crop?.top ?? 0, bottom: crop?.bottom ?? 0 }
    const sx = nw * c.left / 100, sy = nh * c.top / 100, sw = Math.max(1, nw - sx - nw * c.right / 100), sh = Math.max(1, nh - sy - nh * c.bottom / 100)
    const limit = Math.min(1, 4096 / Math.max(sw, sh)), w = sw * limit, h = sh * limit, angle = rotation * Math.PI / 180
    const canvas = document.createElement('canvas')
    // Turned pictures keep their page size; the box they sit in is the unturned one, as on the page.
    canvas.width = Math.round(w); canvas.height = Math.round(h)
    const g = canvas.getContext('2d'); if (!g) return null
    g.imageSmoothingQuality = 'high'; g.translate(w / 2, h / 2); g.rotate(angle)
    g.drawImage(img, -(sx * limit) - w / 2, -(sy * limit) - h / 2, nw * limit, nh * limit)
    return canvas.toDataURL('image/png')
  } catch { return null }
}
function cached(key: string, make: () => Promise<string | null>): Promise<string | null> {
  let p = drawn.get(key)
  if (!p) { if (drawn.size >= MAX_KEPT) drawn.delete(drawn.keys().next().value!); p = make(); drawn.set(key, p) }
  return p
}

/** Every inline object in the document, including those in notes, headers and footers. */
function mapNodes(node: JSONNode, change: (n: JSONNode) => JSONNode): JSONNode {
  let next = change(node)
  if (next.content) { const content = next.content.map(c => mapNodes(c, change)); if (content.some((c, i) => c !== next.content![i])) next = { ...next, content } }
  if (next.type === 'footnote' && Array.isArray(next.attrs?.content)) next = { ...next, attrs: { ...next.attrs, content: (next.attrs.content as JSONNode[]).map(c => mapNodes(c, change)) } }
  if (next.type === 'section') for (const key of ['headers', 'footers']) if (next.attrs?.[key]) next = { ...next, attrs: { ...next.attrs, [key]: Object.fromEntries(Object.entries(next.attrs[key] as Record<string, JSONNode[]>).map(([k, v]) => [k, Array.isArray(v) ? v.map(c => mapNodes(c, change)) : v])) } }
  return next
}
const sizeOf = (a: Record<string, any>): [number, number] => [a.width ?? 144, a.height ?? 108]

/** PNG stand-ins for SVG and WebP pictures, which Word shows only with one (docx export). */
export async function pictureRasters(doc: PMNode): Promise<Map<string, string>> {
  const wanted = new Map<string, [number, number]>(), out = new Map<string, string>()
  const see = (n: { type: string; attrs?: Record<string, any> }) => { if (n.type === 'image' && /^data:image\/(svg\+xml|webp|avif)/.test(n.attrs!.src) && !wanted.has(n.attrs!.src)) wanted.set(n.attrs!.src, sizeOf(n.attrs!)) }
  const deep = (n: JSONNode) => { see(n); n.content?.forEach(deep); if (Array.isArray(n.attrs?.content)) n.attrs.content.forEach(deep) }
  doc.descendants(n => {
    if (n.type.name === 'image') see({ type: 'image', attrs: n.attrs })
    else if (n.type.name === 'footnote') (n.attrs.content as JSONNode[] ?? []).forEach(deep)
    else if (n.type.name === 'section') for (const set of [n.attrs.headers, n.attrs.footers]) for (const blocks of Object.values(set ?? {})) if (Array.isArray(blocks)) (blocks as JSONNode[]).forEach(deep)
  })
  for (const [src, [w, h]] of wanted) { const png = await cached(`${w}x${h}|${src}`, () => draw(src, w, h)); if (png) out.set(src, png) }
  return out
}

export interface PlainPictureOptions { keep: RegExp; charts?: boolean; crop?: boolean; rotation?: boolean }
/** The document with charts and pictures turned into kinds a simpler format can hold. */
export async function withPlainPictures(doc: PMNode, options: PlainPictureOptions): Promise<PMNode> {
  const json = doc.toJSON() as JSONNode, jobs: { node: JSONNode; made: Promise<string | null> }[] = []
  mapNodes(json, n => {
    const a = n.attrs ?? {}
    if (n.type === 'chart' && options.charts) {
      const [w, h] = [a.width ?? 360, a.height ?? 216], svg = chartSvg(a as ChartAttrs, w * 4 / 3, h * 4 / 3)
      const src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(/\sxmlns=/.test(svg.slice(0, 300)) ? svg : svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"'))
      jobs.push({ node: n, made: cached(src, () => draw(src, w, h)) })
    } else if (n.type === 'image') {
      const mime = readDataUrl(a.src ?? '')?.mime ?? '', crop = options.crop && a.crop && Object.values(a.crop).some(Boolean) ? a.crop : null, turn = options.rotation ? a.rotation || 0 : 0
      if (!mime || (options.keep.test(mime) && !crop && !turn) || /emf|wmf|tiff/.test(mime)) return n
      const [w, h] = sizeOf(a)
      jobs.push({ node: n, made: cached(`${w}x${h}|${JSON.stringify(crop)}|${turn}|${a.src}`, () => draw(a.src, w, h, crop, turn)) })
    }
    return n
  })
  if (!jobs.length) return doc
  const done = new Map<JSONNode, string>()
  for (const j of jobs) { const png = await j.made; if (png) done.set(j.node, png) }
  const next = mapNodes(json, n => {
    const png = done.get(n); if (!png) return n
    if (n.type !== 'chart') return { ...n, attrs: { ...n.attrs, src: png, ...(options.crop ? { crop: null } : {}), ...(options.rotation ? { rotation: 0 } : {}) } }
    const text = [n.attrs!.title, ...(n.attrs!.series ?? []).map((s: { name?: string }) => s.name)].filter(Boolean).join(', ')
    return { ...n, type: 'image', attrs: { src: png, alt: `Chart${text ? ': ' + text : ''}`, width: n.attrs!.width ?? 360, height: n.attrs!.height ?? 216 } }
  })
  return schema.nodeFromJSON(next)
}
