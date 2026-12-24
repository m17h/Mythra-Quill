/** Reading picture files (Insert > Pictures, Change Picture, paste and drag & drop). */
import { svgFromDataUrl, svgSize } from '@core/model/svg'

export const PICTURE_TYPES = 'image/png,image/jpeg,image/gif,image/webp,image/bmp,image/svg+xml'
export interface PictureFile { src: string; width: number; height: number; alt: string }
const loaded = (src: string) => new Promise<{ w: number; h: number }>((resolve, reject) => { const i = new Image(); i.onload = () => resolve({ w: i.naturalWidth, h: i.naturalHeight }); i.onerror = () => reject(new Error('This picture is damaged or its format is not supported.')); i.src = src })
/** Data URL plus the picture's natural size in points. */
export async function readPicture(file: File): Promise<PictureFile> {
  if (!/^image\/(png|jpe?g|gif|webp|bmp|svg\+xml)$/i.test(file.type)) throw new Error('Unsupported picture format. Use PNG, JPEG, GIF, WebP, BMP or SVG.')
  const src = await new Promise<string>((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.onerror = () => reject(r.error ?? new Error('Could not read the picture.')); r.readAsDataURL(file) })
  const size = await loaded(src), svg = svgFromDataUrl(src), own = svg ? svgSize(svg) : null, w = own?.width || size.w * 0.75 || 225, h = own?.height || size.h * 0.75 || 150
  return { src, width: Math.round(w * 10) / 10, height: Math.round(h * 10) / 10, alt: file.name.replace(/\.[^.]+$/, '') }
}
export function choosePictures(multiple: boolean): Promise<File[]> {
  return new Promise(resolve => { const input = document.createElement('input'); input.type = 'file'; input.accept = PICTURE_TYPES; input.multiple = multiple; input.onchange = () => resolve(Array.from(input.files ?? [])); input.oncancel = () => resolve([]); input.click() })
}
