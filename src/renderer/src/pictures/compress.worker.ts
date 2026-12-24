/** Resamples and re-encodes one picture off the main thread. */
export interface CompressJob { id: number; blob: Blob; /** Part to keep, as fractions of the picture. */ crop: { l: number; t: number; w: number; h: number } | null; /** Largest useful width in px, or null to keep the resolution. */ maxWidth: number | null }
export interface CompressResult { id: number; blob: Blob | null; error?: string }
const scope = self as unknown as { onmessage: (e: MessageEvent<CompressJob>) => void; postMessage(r: CompressResult): void }
scope.onmessage = async ({ data: j }) => {
  try {
    const bmp = await createImageBitmap(j.blob), c = j.crop ?? { l: 0, t: 0, w: 1, h: 1 }, sw = Math.max(1, Math.round(bmp.width * c.w)), sh = Math.max(1, Math.round(bmp.height * c.h)), k = j.maxWidth ? Math.min(1, j.maxWidth / sw) : 1
    if (k > 0.95 && !j.crop && /jpe?g/.test(j.blob.type)) { scope.postMessage({ id: j.id, blob: null }); return }
    const w = Math.max(1, Math.round(sw * Math.min(1, k))), h = Math.max(1, Math.round(sh * Math.min(1, k))), canvas = new OffscreenCanvas(w, h), g = canvas.getContext('2d', { willReadFrequently: true })!
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(bmp, Math.round(bmp.width * c.l), Math.round(bmp.height * c.t), sw, sh, 0, 0, w, h); bmp.close()
    let opaque = /jpe?g/.test(j.blob.type)
    if (!opaque) { const px = g.getImageData(0, 0, w, h).data; opaque = true; for (let i = 3; i < px.length; i += 4) if (px[i] < 255) { opaque = false; break } }
    let out: Blob | null = null
    if (!/jpe?g/.test(j.blob.type)) out = await canvas.convertToBlob({ type: 'image/png' })
    // Opaque photos stored as PNG shrink a lot as JPEG; drawings and screenshots stay lossless.
    if (opaque) { const jpg = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.86 }); if (!out || jpg.size < out.size * 0.4) out = jpg }
    scope.postMessage({ id: j.id, blob: out && (out.size < j.blob.size || j.crop) ? out : null })
  } catch (e) { scope.postMessage({ id: j.id, blob: null, error: e instanceof Error ? e.message : String(e) }) }
}
