/**
 * Real font metrics for Word "single" line spacing: the browser's `line-height: normal` for a font is
 * ascent + descent + line gap from the font's tables — the same quantity Word uses for "auto" spacing
 * (e.g. Calibri 1.22, Times New Roman 1.15, Arial 1.15, Aptos ~1.2). Measured once per family at 100px
 * and cached; the cache is cleared when web fonts finish loading. Installed by Editor.tsx.
 */
import { fontStack } from '@core/model/styles'
import { bumpLineMetrics, setLineFactorResolver } from './layout/props'

const cache = new Map<string, number>()
let probe: HTMLElement | null = null

function measure(family: string): number {
  if (typeof document === 'undefined' || !document.body) return 0
  if (!probe) {
    probe = document.createElement('div')
    probe.setAttribute('aria-hidden', 'true')
    probe.style.cssText = 'position:absolute;left:-10000px;top:0;visibility:hidden;white-space:nowrap;line-height:normal;font-size:100px;padding:0;margin:0;border:0'
    const span = document.createElement('span')
    span.style.cssText = 'display:inline-block;line-height:normal'
    span.textContent = 'Hgjy'
    probe.appendChild(span)
    document.body.appendChild(probe)
  }
  probe.style.fontFamily = fontStack(family)
  const h = (probe.firstChild as HTMLElement).getBoundingClientRect().height
  return h > 0 ? h / 100 : 0
}

export function lineFactorFor(family: string | undefined): number {
  const key = family || ''
  let f = cache.get(key)
  if (f === undefined) { f = measure(key); cache.set(key, f) }
  return f
}

/** Install the resolver; returns an uninstaller. `onChange` runs when fonts load and metrics changed. */
export function installFontMetrics(onChange: () => void): () => void {
  setLineFactorResolver(lineFactorFor)
  const fonts = (document as Document & { fonts?: FontFaceSet }).fonts
  const refresh = () => {
    const before = new Map(cache)
    cache.clear()
    let changed = false
    for (const [k, v] of before) if (Math.abs(lineFactorFor(k) - v) > 0.001) changed = true
    if (changed) { bumpLineMetrics(); onChange() }
  }
  void fonts?.ready.then(refresh)
  fonts?.addEventListener?.('loadingdone', refresh)
  return () => { fonts?.removeEventListener?.('loadingdone', refresh); setLineFactorResolver(null); probe?.remove(); probe = null; cache.clear() }
}
