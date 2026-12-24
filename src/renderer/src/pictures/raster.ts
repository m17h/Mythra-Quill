/** Draws pictures to PNG on a canvas: fallbacks for SVG/WebP pictures and baked saturation in .docx files. */
import { setRasterizer, type RasterRequest } from '@core/io/docx/raster'

const load = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = () => reject(new Error('The picture could not be read.')); i.src = src })
export async function rasterizePicture(r: RasterRequest): Promise<string | null> {
  const img = await load(r.src), vector = /^data:image\/svg/i.test(r.src)
  // Vector pictures get about 290 dpi; photos keep their own pixels.
  const w = vector || !img.naturalWidth ? Math.min(4000, Math.max(16, Math.round(r.width * 4))) : Math.min(8000, img.naturalWidth), h = vector || !img.naturalWidth ? Math.max(1, Math.round(w * r.height / r.width)) : Math.round(w * img.naturalHeight / img.naturalWidth)
  const c = document.createElement('canvas'); c.width = w; c.height = h
  const g = c.getContext('2d'); if (!g) return null
  g.imageSmoothingQuality = 'high'; if (r.saturation !== undefined) g.filter = `saturate(${r.saturation / 100})`
  g.drawImage(img, 0, 0, w, h)
  const blob = await new Promise<Blob | null>(done => c.toBlob(done, 'image/png')); if (!blob) return null
  return new Promise((resolve, reject) => { const f = new FileReader(); f.onload = () => resolve(String(f.result)); f.onerror = () => reject(f.error); f.readAsDataURL(blob) })
}
setRasterizer(rasterizePicture)
