/** Compress Pictures: lower the resolution of pictures to what the page needs, one undo step. */
import type { EditorState, Transaction } from 'prosemirror-state'
import { NodeSelection } from 'prosemirror-state'
import { base64ToBytes } from '@core/model/svg'
import type { CompressJob, CompressResult } from './compress.worker'

export interface CompressOptions { ppi: number | null; deleteCropped: boolean; only?: number }
export interface CompressPlan { pos: number; src: string; job: Omit<CompressJob, 'id' | 'blob'> }
/** Pictures that can shrink. SVG drawings and GIF animations are left alone. */
export function planCompression(state: EditorState, o: CompressOptions): CompressPlan[] {
  const out: CompressPlan[] = []
  state.doc.descendants((n, pos) => {
    if (n.type.name !== 'image' || (o.only !== undefined && pos !== o.only) || !/^data:image\/(png|jpe?g|webp|bmp)/i.test(n.attrs.src)) return
    const c = n.attrs.crop as { top?: number; right?: number; bottom?: number; left?: number } | null, w = Math.max(0.01, 1 - ((c?.left ?? 0) + (c?.right ?? 0)) / 100), h = Math.max(0.01, 1 - ((c?.top ?? 0) + (c?.bottom ?? 0)) / 100), cut = o.deleteCropped && !!c
    const shown = typeof n.attrs.width === 'number' ? n.attrs.width / 72 / (cut ? 1 : w) : null
    out.push({ pos, src: n.attrs.src, job: { crop: cut ? { l: (c!.left ?? 0) / 100, t: (c!.top ?? 0) / 100, w, h } : null, maxWidth: o.ppi && shown ? Math.ceil(shown * o.ppi) : null } })
  })
  return out
}
export const dataUrlSize = (src: string): number => Math.round((src.length - src.indexOf(',') - 1) * 3 / 4)
const toBlob = (src: string) => { const m = /^data:([^;,]+)[^,]*,/.exec(src)!; return new Blob([base64ToBytes(src.slice(m[0].length)) as Uint8Array<ArrayBuffer>], { type: m[1] }) }
const toDataUrl = (b: Blob) => new Promise<string>((resolve, reject) => { const f = new FileReader(); f.onload = () => resolve(String(f.result)); f.onerror = () => reject(f.error); f.readAsDataURL(b) })

export async function compressPictures(state: EditorState, o: CompressOptions, progress?: (done: number, total: number) => void): Promise<{ apply(state: EditorState): Transaction | null; saved: number; count: number }> {
  const plan = planCompression(state, o), done = new Map<number, string>(); let saved = 0
  if (plan.length) {
    const worker = new Worker(new URL('./compress.worker.ts', import.meta.url), { type: 'module' })
    try {
      for (const [i, p] of plan.entries()) {
        const r = await new Promise<CompressResult>((resolve, reject) => { worker.onmessage = e => resolve(e.data as CompressResult); worker.onerror = e => reject(new Error(e.message || 'Compression failed.')); worker.postMessage({ id: i, blob: toBlob(p.src), ...p.job } satisfies CompressJob) })
        if (r.blob) { const url = await toDataUrl(r.blob); done.set(i, url); saved += Math.max(0, dataUrlSize(p.src) - r.blob.size) }
        progress?.(i + 1, plan.length)
      }
    } finally { worker.terminate() }
  }
  return {
    saved, count: done.size,
    // Positions are checked again: the document may have changed while the worker was busy.
    apply(now) {
      const tr = now.tr
      for (const [i, src] of done) { const p = plan[i], n = now.doc.nodeAt(p.pos); if (n?.type.name === 'image' && n.attrs.src === p.src) tr.setNodeMarkup(p.pos, undefined, { ...n.attrs, src, ...(p.job.crop ? { crop: null } : {}) }) }
      if (!tr.docChanged) return null
      if (now.selection instanceof NodeSelection) tr.setSelection(NodeSelection.create(tr.doc, now.selection.from))
      return tr
    }
  }
}
