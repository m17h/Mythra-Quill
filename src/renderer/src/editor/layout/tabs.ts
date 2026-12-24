/**
 * Tab stop resolution (pure) and DOM tab layout.
 *
 * Positions are measured from the paragraph's text-area left edge (the section's left margin), like Word.
 * Default stops every `defaultTabStop` apply only to the right of the last custom stop (Word clears
 * default stops to the left of custom ones). In a paragraph with a hanging indent the left indent acts
 * as an implicit stop for the first line.
 */
import type { TabStop } from '@core/model/schema'

export interface ResolvedStop { pos: number; align: 'left' | 'center' | 'right' | 'decimal'; leader: TabStop['leader']; implicit?: boolean }

/** Next tab stop strictly to the right of `x` (all values in the same unit, usually pt). */
export function nextTabStop(x: number, stops: TabStop[], defaultTab: number, opts: { indentLeft?: number; hanging?: boolean; firstLine?: boolean } = {}): ResolvedStop {
  const eps = 0.01
  const custom = stops.filter(s => s.align !== 'clear' && s.align !== 'bar').sort((a, b) => a.pos - b.pos)
  const candidates: ResolvedStop[] = custom.map(s => ({ pos: s.pos, align: s.align as ResolvedStop['align'], leader: s.leader ?? 'none' }))
  if (opts.hanging && opts.firstLine && opts.indentLeft !== undefined && opts.indentLeft > x + eps) candidates.push({ pos: opts.indentLeft, align: 'left', leader: 'none', implicit: true })
  candidates.sort((a, b) => a.pos - b.pos)
  const hit = candidates.find(c => c.pos > x + eps)
  if (hit) return hit
  const lastCustom = custom.length ? custom[custom.length - 1].pos : 0
  const step = defaultTab > 0 ? defaultTab : 36
  const from = Math.max(x, lastCustom)
  const pos = (Math.floor(from / step + eps) + 1) * step
  return { pos, align: 'left', leader: 'none', implicit: true }
}

/**
 * Width of a tab given its start x, the stop and the width of the text segment that follows it
 * (up to the next tab or line end). For decimal tabs `beforeDecimal` is the width up to the decimal point.
 */
export function tabWidth(x: number, stop: ResolvedStop, segment: number, beforeDecimal = segment): number {
  let w: number
  switch (stop.align) {
    case 'right': w = stop.pos - x - segment; break
    case 'center': w = stop.pos - x - segment / 2; break
    case 'decimal': w = stop.pos - x - beforeDecimal; break
    default: w = stop.pos - x
  }
  return Math.max(0, w)
}

const PX = 96 / 72

export interface TabLayoutParams {
  stops: TabStop[]
  /** pt */
  defaultTab: number
  /** pt — paragraph left indent and first-line indent (negative = hanging). */
  indentLeft: number
  indentFirstLine: number
}

/**
 * Lay out every `.q-tab` element in a paragraph element. `originX` = viewport x (client px) of the text
 * area's left edge; `scale` = client px per CSS px (zoom). Writes widths in CSS px.
 * Tabs are processed in order (each width depends on the previous ones), so this reads layout per tab.
 */
export function layoutParagraphTabs(p: HTMLElement, params: TabLayoutParams, originX: number, scale: number): void {
  layoutTabsTogether([{ p, params, originX }], scale)
}

export interface TabParagraph { p: HTMLElement; params: TabLayoutParams; originX: number }

/**
 * The same for many paragraphs whose lines do not depend on each other's height (no floating objects beside
 * them). Works tab by tab: reads the position of every paragraph's n-th tab, then writes their widths, so the
 * browser lays the document out once per tab position instead of once per tab.
 */
export function layoutTabsTogether(paragraphs: TabParagraph[], scale: number): void {
  let open = paragraphs.map(x => ({ ...x, tabs: Array.from(x.p.querySelectorAll<HTMLElement>('.q-tab')).filter(t => t.closest('.q-p, p') === x.p) })).filter(x => x.tabs.length)
  for (const { tabs } of open) for (const t of tabs) t.style.width = '0px'
  for (let i = 0; open.length; i++) {
    const widths = open.map(({ p, params, originX, tabs }) => {
      const tab = tabs[i]
      const r = tab.getBoundingClientRect()
      const firstLine = isFirstLine(p, r, scale)
      const xPt = (r.left - originX) / scale / PX
      const stop = nextTabStop(xPt, params.stops, params.defaultTab, { indentLeft: params.indentLeft, hanging: params.indentFirstLine < 0, firstLine })
      let seg = 0, before = 0
      if (stop.align !== 'left') {
        const m = measureSegment(tab, tabs[i + 1] ?? null, stop.align === 'decimal')
        seg = m.width / scale / PX; before = m.beforeDecimal / scale / PX
      }
      return { tab, width: tabWidth(xPt, stop, seg, before), leader: stop.leader && stop.leader !== 'none' ? stop.leader : '' }
    })
    for (const { tab, width, leader } of widths) { tab.style.width = `${width * PX}px`; tab.dataset.leader = leader }
    open = open.filter(x => x.tabs.length > i + 1)
  }
}

function isFirstLine(p: HTMLElement, r: DOMRect, scale: number): boolean {
  const pr = p.getBoundingClientRect()
  const cs = getComputedStyle(p)
  const padTop = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.borderTopWidth) || 0)
  const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2
  return r.top - (pr.top + padTop * scale) < lh * scale * 0.9
}

/** Width of inline content between a tab and the next tab (same line only, approximated by a Range). */
function measureSegment(tab: HTMLElement, next: HTMLElement | null, decimal: boolean): { width: number; beforeDecimal: number } {
  const range = document.createRange()
  range.setStartAfter(tab)
  if (next) range.setEndBefore(next)
  else { const p = tab.closest('p, .q-p') ?? tab.parentElement!; range.setEnd(p, p.childNodes.length) }
  const rects = Array.from(range.getClientRects())
  const tr = tab.getBoundingClientRect()
  const sameLine = rects.filter(r => r.width > 0 && Math.abs(r.top - tr.top) < Math.max(4, tr.height))
  const width = sameLine.length ? Math.max(...sameLine.map(r => r.right)) - Math.min(...sameLine.map(r => r.left)) : 0
  let beforeDecimal = width
  if (decimal) {
    const text = range.toString()
    const idx = text.search(/[.,]\d|\.$/)
    if (idx >= 0) {
      // Walk text nodes to find the decimal character and measure up to it.
      const walker = document.createTreeWalker(range.commonAncestorContainer, NodeFilter.SHOW_TEXT)
      let remaining = idx
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (!range.intersectsNode(n)) continue
        const t = n as Text
        const start = n === range.startContainer ? range.startOffset : 0
        const len = t.length - start
        if (remaining <= len) {
          const r2 = document.createRange(); r2.setStart(range.startContainer, range.startOffset); r2.setEnd(t, start + remaining)
          const rr = Array.from(r2.getClientRects()).filter(r => Math.abs(r.top - tr.top) < Math.max(4, tr.height))
          beforeDecimal = rr.length ? Math.max(...rr.map(r => r.right)) - Math.min(...rr.map(r => r.left)) : 0
          break
        }
        remaining -= len
      }
    }
  }
  return { width, beforeDecimal }
}
