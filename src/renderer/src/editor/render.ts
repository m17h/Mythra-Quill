/**
 * DOM renderers for inline objects, shared by node views (live editor) and the static renderer
 * (headers, footers, footnote areas). Only touch the DOM when called.
 */
import type Katex from 'katex'
import { chartSvg, type ChartAttrs } from './layout/chart'
import { renderPicture, renderShape } from './picture'
import { requestRelayout } from './events'

const PX = 96 / 72
/** OMML skewed / linear fractions imported from DOCX. */
export const KATEX_MACROS: Record<string, string> = { '\\sfrac': '{#1}/{#2}', '\\lfrac': '{#1}/{#2}' }

// KaTeX (~0.5 MB + CSS) is a lazy chunk: most documents have no equations, so it is fetched the first
// time one is rendered. Until then the equation shows its LaTeX source and re-renders once loaded.
let katex: typeof Katex | null = null
let katexLoad: Promise<typeof Katex> | null = null
const pendingEquations = new Map<HTMLElement, [latex: string, display: boolean]>()
export function loadKatex(): Promise<typeof Katex> {
  katexLoad ??= import('./katexChunk').then(m => {
    katex = m.default
    const pending = [...pendingEquations]
    pendingEquations.clear()
    for (const [el, [latex, display]] of pending) { el.textContent = ''; renderEquation(el, latex, display) }
    if (pending.length) requestRelayout()
    return m.default
  })
  return katexLoad
}
/** Resolves when every equation rendered so far shows typeset maths (print / PDF wait for this). */
export function whenEquationsReady(): Promise<void> {
  return pendingEquations.size ? loadKatex().then(() => undefined, () => undefined) : Promise.resolve()
}

export function renderEquation(el: HTMLElement, latex: string, display: boolean): void {
  el.classList.add('q-equation')
  el.classList.toggle('q-equation-display', display)
  if (!katex) {
    el.textContent = latex
    el.classList.add('q-equation-loading')
    pendingEquations.set(el, [latex, display])
    loadKatex().catch(() => { pendingEquations.clear() })
    return
  }
  pendingEquations.delete(el)
  el.classList.remove('q-equation-loading')
  try {
    katex.render(latex || '\\square', el, { macros: { ...KATEX_MACROS }, throwOnError: false, displayMode: display, output: 'htmlAndMathml', strict: 'ignore' })
  } catch {
    el.textContent = latex
  }
}

export { renderPicture, renderShape }

export function renderChart(el: HTMLElement, attrs: ChartAttrs & { wrap?: string }): void {
  const W = (attrs.width ?? 360) * PX, H = (attrs.height ?? 216) * PX
  el.className = 'q-chart'
  el.style.width = `${W}px`
  el.style.height = `${H}px`
  el.innerHTML = chartSvg(attrs, W, H)
}

export interface WrapDetails {
  /** Degrees; only used for objects in line with text. */
  rotation?: number | null
  /** ObjectPosition (absolute anchor) or null. */
  position?: { h?: { align?: string | null; offset?: number; relative?: string }; behindText?: boolean; z?: number; wrapPolygon?: { points: { kind: string; x: number; y: number }[] } } | null
  distance?: { top: number; right: number; bottom: number; left: number } | null
  /** Image data URL (tight/through wrap follows the picture's opaque pixels). */
  src?: string
  /** Shape kind (tight/through wrap follows the outline). */
  kind?: string
  width?: number | null
  height?: number | null
}

/** CSS shape-outside for tight / through wrapping. */
export function wrapShape(d: WrapDetails): string {
  const poly = d.position?.wrapPolygon?.points
  if (poly && poly.length >= 3) return `polygon(${poly.map(p => `${p.x}pt ${p.y}pt`).join(', ')})`
  if (d.src && /^data:image\/(png|gif|webp|svg)/i.test(d.src)) return `url("${d.src}")`
  switch (d.kind) {
    case 'ellipse': return 'ellipse(50% 50%)'
    case 'triangle': return 'polygon(50% 0, 100% 100%, 0 100%)'
    case 'roundRect': return 'inset(0 round 12%)'
    default: return ''
  }
}

/**
 * CSS float approximation of Word wrap modes. Anchored objects (`details.position`) are marked with
 * data-positioned ("absolute" for behind/in-front text, "float" for wrapping modes); the paginator moves
 * them to their page position.
 */
export function applyWrap(el: HTMLElement, wrap: string | undefined | null, align: string | undefined | null, details: WrapDetails = {}): void {
  el.classList.remove('q-float-left', 'q-float-right', 'q-block-left', 'q-block-center', 'q-block-right', 'q-wrap-behind', 'q-wrap-front')
  el.style.shapeOutside = ''; el.style.shapeMargin = ''; el.style.shapeImageThreshold = ''; el.style.margin = ''
  delete el.dataset.positioned
  el.style.position = ''; el.style.left = ''; el.style.top = ''; el.style.zIndex = ''
  if (!wrap || wrap === 'inline') {
    // As in Word, a turned object in line with text takes the room of its turned box.
    const w = Number(details.width) || 0, h = Number(details.height) || 0, t = (Number(details.rotation) || 0) * Math.PI / 180, sin = Math.abs(Math.sin(t)), cos = Math.abs(Math.cos(t)), dx = (w * cos + h * sin - w) / 2, dy = (w * sin + h * cos - h) / 2
    if (Math.abs(sin) > 0.001 && w && h) el.style.margin = `${dy.toFixed(2)}pt ${dx.toFixed(2)}pt`
    return
  }
  if (wrap === 'topBottom') { el.classList.add(`q-block-${align === 'center' ? 'center' : align === 'right' ? 'right' : 'left'}`); return }
  const pos = details.position
  const hAlign = pos?.h?.align ?? align
  el.classList.add(hAlign === 'right' ? 'q-float-right' : 'q-float-left')
  const behind = wrap === 'behind' || (!!pos?.behindText && (wrap === 'none' || wrap === 'behind'))
  if (behind) el.classList.add('q-wrap-behind')
  // Stacking order among floating objects (Bring Forward / Send Backward); the watermark stays below them all.
  if (pos?.z) el.style.zIndex = String(behind ? Math.min(-1, Math.max(-900, pos.z - 500)) : 3 + Math.min(900, Math.max(0, pos.z)))
  if (wrap === 'inFront' || wrap === 'front' || wrap === 'none') el.classList.add('q-wrap-front')
  const d = details.distance
  if (wrap === 'square' || wrap === 'tight' || wrap === 'through') {
    // Word default distance from text: 0 top/bottom, 0.13" (9pt) left/right.
    const m = d ?? { top: 0, right: 9, bottom: 0, left: 9 }
    el.style.margin = hAlign === 'right' ? `${m.top}pt 0 ${m.bottom}pt ${m.left}pt` : `${m.top}pt ${m.right}pt ${m.bottom}pt 0`
    if (wrap !== 'square') {
      const shape = wrapShape(details)
      if (shape) {
        el.style.shapeOutside = shape
        if (shape.startsWith('url(')) el.style.shapeImageThreshold = '0.5'
        el.style.shapeMargin = `${Math.max(m.left, m.right)}pt`
        el.style.margin = `${m.top}pt 0 ${m.bottom}pt 0`
      }
    }
  }
  if (pos) el.dataset.positioned = wrap === 'behind' || wrap === 'inFront' || wrap === 'front' || wrap === 'none' ? 'absolute' : 'float'
}
