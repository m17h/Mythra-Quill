/**
 * DOM renderers for inline objects, shared by node views (live editor) and the static renderer
 * (headers, footers, footnote areas). Only touch the DOM when called.
 */
import katex from 'katex'
import { chartSvg, contrastText, shapeSvg, type ChartAttrs, type ShapeAttrs } from './layout/chart'

const PX = 96 / 72

export function renderEquation(el: HTMLElement, latex: string, display: boolean): void {
  el.classList.add('q-equation')
  el.classList.toggle('q-equation-display', display)
  try {
    katex.render(latex || '\\square', el, { throwOnError: false, displayMode: display, output: 'htmlAndMathml', strict: 'ignore' })
  } catch {
    el.textContent = latex
  }
}

export function renderShape(el: HTMLElement, attrs: ShapeAttrs & { width?: number; height?: number; wrap?: string; align?: string | null }): void {
  const W = (attrs.width ?? 144) * PX, H = (attrs.height ?? 72) * PX
  el.className = `q-shape q-shape-${attrs.kind ?? 'rect'}`
  el.style.width = `${W}px`
  el.style.height = `${H}px`
  applyWrap(el, attrs.wrap, attrs.align)
  el.innerHTML = shapeSvg(attrs, W, H)
  if (attrs.text && attrs.kind !== 'line' && attrs.kind !== 'arrow') {
    const t = document.createElement('span')
    t.className = 'q-shape-text'
    t.textContent = attrs.text
    t.style.color = attrs.kind === 'textBox' ? '#000000' : contrastText(attrs.fill)
    if (attrs.kind === 'textBox') t.style.justifyContent = 'flex-start'
    el.appendChild(t)
  }
}

export function renderChart(el: HTMLElement, attrs: ChartAttrs & { wrap?: string }): void {
  const W = (attrs.width ?? 360) * PX, H = (attrs.height ?? 216) * PX
  el.className = 'q-chart'
  el.style.width = `${W}px`
  el.style.height = `${H}px`
  el.innerHTML = chartSvg(attrs, W, H)
}

/** CSS float approximation of Word wrap modes. */
export function applyWrap(el: HTMLElement, wrap: string | undefined | null, align: string | undefined | null): void {
  el.classList.remove('q-float-left', 'q-float-right', 'q-block-left', 'q-block-center', 'q-block-right', 'q-wrap-behind', 'q-wrap-front')
  if (!wrap || wrap === 'inline') return
  if (wrap === 'topBottom') { el.classList.add(`q-block-${align === 'center' ? 'center' : align === 'right' ? 'right' : 'left'}`); return }
  el.classList.add(align === 'right' ? 'q-float-right' : 'q-float-left')
  if (wrap === 'behind') el.classList.add('q-wrap-behind')
  if (wrap === 'inFront' || wrap === 'front') el.classList.add('q-wrap-front')
}

export function applyImageAttrs(img: HTMLImageElement, attrs: Record<string, unknown>): void {
  const src = String(attrs.src ?? '')
  if (img.getAttribute('src') !== src) img.src = src
  img.alt = String(attrs.alt ?? '')
  if (attrs.title) img.title = String(attrs.title); else img.removeAttribute('title')
  img.style.width = typeof attrs.width === 'number' ? `${attrs.width * PX}px` : ''
  img.style.height = typeof attrs.height === 'number' ? `${attrs.height * PX}px` : ''
  img.style.transform = attrs.rotation ? `rotate(${attrs.rotation}deg)` : ''
  const border = attrs.border as { width?: number; color?: string; style?: string } | null
  img.style.border = border ? `${border.width ?? 0.75}pt ${border.style === 'dashed' ? 'dashed' : border.style === 'dotted' ? 'dotted' : 'solid'} ${border.color ?? '#000'}` : ''
  img.draggable = false
}
