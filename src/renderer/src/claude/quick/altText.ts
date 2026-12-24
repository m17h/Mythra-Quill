/** Alt text for a picture, written by Claude from the picture and the text around it. */
import type { Node as PMNode } from 'prosemirror-model'
import { docAttrs } from '@core/model/document'
import { readAltText } from '@core/quick'
import { documentTitle, useDoc } from '@renderer/state/doc'
import { runQuick, type QuickRun } from './client'

const LONG_EDGE = 1200
/** The picture as a reasonably small PNG or JPEG, whatever its format (SVG, BMP…) and without its metadata. */
async function pictureData(src: string): Promise<{ mediaType: 'image/png' | 'image/jpeg'; data: string }> {
  if (!/^data:image\//i.test(src) && !/^blob:/i.test(src)) throw new Error('This picture isn’t stored in the document, so Claude can’t see it.')
  const image = new Image(); image.src = src
  try { await image.decode() } catch { throw new Error('This picture can’t be read.') }
  const w = image.naturalWidth || 800, h = image.naturalHeight || 600, scale = Math.min(1, LONG_EDGE / Math.max(w, h))
  const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(w * scale)); canvas.height = Math.max(1, Math.round(h * scale))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('This picture can’t be read.')
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
  const png = canvas.toDataURL('image/png'), url = png.length > 1_500_000 ? canvas.toDataURL('image/jpeg', 0.85) : png
  return { mediaType: url.startsWith('data:image/png') ? 'image/png' : 'image/jpeg', data: url.slice(url.indexOf(',') + 1) }
}
export const canDescribe = (node: PMNode | null | undefined): boolean => node?.type.name === 'image' && Boolean(window.api?.claude?.quickStart)

export function suggestAltText(node: PMNode, pos: number): { done: Promise<string>; cancel(): void } {
  let run: QuickRun | null = null, cancelled = false
  const done = (async () => {
    const image = await pictureData(String(node.attrs.src))
    if (cancelled) throw new Error('Cancelled')
    const { doc } = useDoc.getState().state, text = (a: number, b: number) => doc.textBetween(Math.max(0, a), Math.min(doc.content.size, b), '\n', ' ').trim() || undefined
    run = runQuick({ action: 'altText', image, context: { title: documentTitle().slice(0, 300), language: String(docAttrs(doc).settings.language ?? '').slice(0, 100) || undefined, before: text(pos - 800, pos), after: text(pos + node.nodeSize, pos + 600) } })
    return readAltText(await run.done)
  })()
  return { done, cancel: () => { cancelled = true; run?.cancel() } }
}
