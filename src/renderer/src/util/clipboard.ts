/**
 * Clipboard reading for Paste Special / Paste Options. Uses the async Clipboard API (granted to the app
 * window by Electron) and falls back to readText. Insertion goes through the active ProseMirror view's
 * pasteHTML/pasteText so paste rules (schema parsing, track changes, transformPasted) apply as for Ctrl+V.
 */
import * as core from '@core/commands'
import { pxToPt } from '@core/model/units'
import { exec, target } from '@renderer/commands/focus'
import { insertRtf, looksLikeWord } from '@renderer/editor/pasteRtf'
import { appExtras } from '@renderer/util/native'

export interface ClipboardData { html?: string; text?: string; rtf?: string; image?: Blob }
export type PasteKind = 'html' | 'merge' | 'text' | 'unicode' | 'picture'

export async function readClipboard(): Promise<ClipboardData> {
  const out: ClipboardData = {}
  // Preferred: Electron's clipboard through the preload (no web permission needed).
  const native = appExtras().readClipboard
  if (native) {
    try {
      const d = await native()
      if (d.html) out.html = d.html
      if (d.text) out.text = d.text
      if (d.rtf) out.rtf = d.rtf
      if (d.image) out.image = dataUrlToBlob(d.image)
      if (out.html || out.text || out.image) return out
    } catch { /* fall back to the web Clipboard API */ }
  }
  const cb = typeof navigator !== 'undefined' ? navigator.clipboard : undefined
  try {
    const items = await cb?.read?.()
    for (const item of items ?? []) {
      for (const type of item.types) {
        if (type === 'text/html' && out.html === undefined) out.html = await (await item.getType(type)).text()
        else if (type === 'text/plain' && out.text === undefined) out.text = await (await item.getType(type)).text()
        else if (type.startsWith('image/') && !out.image) out.image = await item.getType(type)
      }
    }
  } catch { /* permission denied or unsupported: fall back to text */ }
  if (out.text === undefined) { try { const t = await cb?.readText?.(); if (t) out.text = t } catch { /* ignore */ } }
  return out
}

/** Paste options available for the current clipboard contents (Word lists only what can be pasted). */
export function availableKinds(d: ClipboardData): PasteKind[] {
  const k: PasteKind[] = []
  if (d.html) k.push('html', 'merge')
  if (d.text || d.html) k.push('text', 'unicode')
  if (d.image) k.push('picture')
  return k
}

const RUN_STYLE = /^(font|font-family|font-size|color|background|background-color|line-height|letter-spacing|text-shadow|mso-.*)$/i
/**
 * Merge Formatting: keep structure (paragraphs, lists, tables, links) and emphasis (bold, italic,
 * underline), drop fonts, sizes, colours and classes so the text takes the destination formatting.
 */
export function mergeFormattingHtml(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  doc.querySelectorAll('style, meta, link, script, title').forEach(el => el.remove())
  doc.body.querySelectorAll('*').forEach(el => {
    el.removeAttribute('class'); el.removeAttribute('face'); el.removeAttribute('size'); el.removeAttribute('color'); el.removeAttribute('bgcolor')
    const style = (el as HTMLElement).style
    if (style) for (const prop of [...Array.from(style)]) if (RUN_STYLE.test(prop)) style.removeProperty(prop)
    if (el.getAttribute('style') === '') el.removeAttribute('style')
    if (el.tagName === 'FONT') el.replaceWith(...Array.from(el.childNodes))
  })
  return doc.body.innerHTML
}

/** Decode a base64 data URL (no fetch: the CSP restricts connect-src to self). */
export function dataUrlToBlob(url: string): Blob {
  const m = /^data:([^;,]+)(;base64)?,(.*)$/s.exec(url)
  if (!m) throw new Error('Not a data URL')
  const bytes = m[2] ? Uint8Array.from(atob(m[3]), c => c.charCodeAt(0)) : new TextEncoder().encode(decodeURIComponent(m[3]))
  return new Blob([bytes], { type: m[1] })
}
export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => { const r = new FileReader(); r.onerror = () => reject(r.error); r.onload = () => resolve(String(r.result)); r.readAsDataURL(blob) })
}
function imageSize(src: string): Promise<{ width: number; height: number }> {
  return new Promise(resolve => { const img = new Image(); img.onload = () => resolve({ width: pxToPt(img.naturalWidth || 300), height: pxToPt(img.naturalHeight || 200) }); img.onerror = () => resolve({ width: 225, height: 150 }); img.src = src })
}

/** Insert clipboard data as `kind` into the active editor (body, or the open header/footer/footnote). */
export async function pasteAs(kind: PasteKind, data?: ClipboardData): Promise<boolean> {
  const d = data ?? await readClipboard()
  const view = target('text').view
  if (!view || view.isDestroyed) return false
  view.focus()
  if (kind === 'picture') {
    if (!d.image) return false
    const src = await blobToDataUrl(d.image)
    const size = await imageSize(src)
    // Scale to the text width at most (Word's behaviour for large clipboard pictures).
    const k = Math.min(1, 468 / Math.max(1, size.width))
    return exec(core.insertImage({ src, width: size.width * k, height: size.height * k, alt: 'Pasted picture' }), true, 'text')
  }
  if (kind === 'html' && d.rtf && d.html && looksLikeWord(d.html) && !view.dom.classList.contains('q-nested') && await insertRtf(view, d.rtf, d.html)) return true
  if ((kind === 'html' || kind === 'merge') && d.html) {
    const pasteHTML = (view as unknown as { pasteHTML?: (html: string) => boolean }).pasteHTML
    if (pasteHTML) return pasteHTML.call(view, kind === 'merge' ? mergeFormattingHtml(d.html) : d.html)
  }
  const text = d.text ?? (d.html ? new DOMParser().parseFromString(d.html, 'text/html').body.textContent ?? '' : '')
  if (!text) return false
  if (kind === 'unicode') return exec(core.insertText(text), true, 'text')
  const pasteText = (view as unknown as { pasteText?: (text: string) => boolean }).pasteText
  return pasteText ? pasteText.call(view, text) : exec(core.insertText(text), true, 'text')
}
