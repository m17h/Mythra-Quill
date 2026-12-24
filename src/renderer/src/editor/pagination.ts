/**
 * Print-layout pagination (decoration approach).
 *
 * 1. After document/view changes (debounced, in rAF) the Paginator lays out tab stops, then measures the
 *    rendered blocks in "flow" coordinates: DOM positions at zoom 1 minus the space added by existing
 *    page-break widgets (each widget records its contribution in data-h / data-net), with column shifts
 *    switched off (class q-measuring), so measurements do not depend on the current breaks. Only blocks
 *    that changed are measured again (blockMeasure.ts).
 * 2. `planPages` (pure, layout/plan.ts) decides page and column breaks between blocks, inside paragraphs
 *    (line boundaries found from client rects), between and inside table rows, honouring keepNext /
 *    keepLines / widow control, pageBreakBefore, page_break nodes, column breaks, section break types,
 *    vertical alignment, footnote space and endnotes.
 * 3. Widgets are rendered as decorations: each shows the previous page's footnotes + footer, a grey gap,
 *    and the next page's header (+ repeated table header rows). Column regions after the first on a page
 *    are moved into place with relative shifts (node / inline decorations). A per-section overlay draws
 *    line numbers and column separators. Fields/TOC get node decorations with live page numbers. The plan
 *    is applied with a meta transaction (not undoable) only when it changed.
 * Headers/footers/footnotes are measured in an off-screen measurer and cached by content + width.
 */
import { bordersOnPage, pageClip } from './layout/pageBorders'
import { Plugin, PluginKey, type EditorState, type Transaction } from 'prosemirror-state'
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view'
import { TableMap } from 'prosemirror-tables'
import type { Node as PMNode } from 'prosemirror-model'
import { docAttrs } from '@core/model/document'
import { formatNumber } from '@core/model/numbering'
import type { BlockJSON, LineNumbering, ObjectPosition, SectionAttrs } from '@core/model/schema'
import { planPages, pageIndexOfPos, segmentOfPos, type PagePlan, type PlanBlock, type PlanColumn, type PlanLine, type PlanNote, type PlanSection, type PlanSegment, type PageGeometry, type PlannedBreak, type PlannedPage, type Variant } from './layout/plan'
import { isListPos, ListLayouts } from './layout/listLines'
import { resolveHeaderFooter, noteLabel, sectionColumns } from './layout/pure'
import { lineNumberLabels, type NumberLine } from './layout/lineNumbers'
import { layoutParagraphTabs, layoutTabsTogether, type TabParagraph } from './layout/tabs'
import { renderBlocks, layoutStaticTabs, type StaticContext } from './staticRender'
import { buildPageRest, buildWidget, finishStaticContent, noteBody, notesSeparatorEl, type WidgetNote, type WidgetPage, type WidgetSpec } from './widgets'
import { blockFormattingToken, effectiveOf, formattingKey } from './formatting'
import { blockFacts, forEachBlock } from './blockFacts'
import { BlockMeasurer, sectionBlocks, shownWidgets, takeFreshWidgets, topBlock, trackWidget, widgetsInside, type SectionBlock } from './blockMeasure'
import { FarWidgets } from './farWidgets'
import { buildDecorationTree, fastSet } from './decorationTree'
import { viewOptions, viewOptionsKey } from './options'
import { emitLayout, onRelayoutRequest, requestRelayout } from './events'

const PX = 96 / 72
export const PAGE_GAP = 24

export interface ObjectPlacement { top: number; left: number; section: number; clip?: string }
export interface PaginationState { plan: PagePlan | null; decorations: DecorationSet; pages: PlannedPage[]; geometry: PageGeometry[]; segments: PlanSegment[]; placements: Map<number, ObjectPlacement>; /** An edit removed one of the decorations: apply again even if the plan is the same. */ damaged?: boolean }
export const paginationKey = new PluginKey<PaginationState>('quill:pagination')
const EMPTY: PaginationState = { plan: null, decorations: DecorationSet.empty, pages: [], geometry: [], segments: [], placements: new Map() }

export interface PublishedLayout { pageCount: number; pageOfPos(pos: number): number | null; currentPage: number; displayPageOfPos(pos: number): string | null }
let publisher: ((l: PublishedLayout) => void) | null = null
/** Editor.tsx registers the doc store's setLayout here (keeps this module free of the store import). */
export function setLayoutPublisher(fn: ((l: PublishedLayout) => void) | null): void { publisher = fn }

let stableWaiters: (() => void)[] = []
/** Resolves after the next pagination pass settles (used by preparePrint). */
export function whenPaginated(timeoutMs = 3000): Promise<void> {
  return new Promise(resolve => {
    const t = setTimeout(() => { stableWaiters = stableWaiters.filter(w => w !== done); resolve() }, timeoutMs)
    const done = () => { clearTimeout(t); resolve() }
    stableWaiters.push(done)
    paginatorInstances.forEach(p => p.remeasure(0))
  })
}
const paginatorInstances = new Set<Paginator>()

/**
 * Live header/footer preview while a header/footer editing session is open: the paginator renders
 * `blocks` for (owner section index, kind, variant) instead of the stored content. Not undoable — the
 * session commits once when it ends.
 */
export interface HeaderFooterPreview { owner: number; kind: 'headers' | 'footers'; variant: Variant; blocks: BlockJSON[] }
let hfPreview: HeaderFooterPreview | null = null
export function setHeaderFooterPreview(p: HeaderFooterPreview | null): void {
  hfPreview = p
  paginatorInstances.forEach(x => x.schedule(p ? 40 : 0))
}

export function paginationPlugin(): Plugin<PaginationState> {
  return new Plugin<PaginationState>({
    key: paginationKey,
    state: {
      init: () => EMPTY,
      apply(tr: Transaction, value: PaginationState): PaginationState {
        const meta = tr.getMeta(paginationKey) as PaginationState | undefined
        if (meta) return meta
        if (!tr.docChanged || !value.plan) return value
        let damaged = value.damaged ?? false
        return {
          ...value,
          decorations: fastSet(value.decorations.map(tr.mapping, tr.doc, { onRemove: () => { damaged = true } })),
          damaged,
          pages: value.pages.map(p => ({ ...p, startPos: tr.mapping.map(p.startPos, -1) })),
          segments: value.segments.map(s => ({ ...s, startPos: tr.mapping.map(s.startPos, -1) })),
          placements: new Map([...value.placements].map(([k, v]) => [tr.mapping.map(k), v] as [number, ObjectPlacement]))
        }
      }
    },
    props: { decorations: state => paginationKey.getState(state)?.decorations ?? DecorationSet.empty },
    view: view => new Paginator(view)
  })
}

export function geometryOf(a: SectionAttrs): PageGeometry {
  const m = a.margins
  return { width: a.pageWidth * PX, height: a.pageHeight * PX, marginTop: m.top * PX, marginBottom: m.bottom * PX, marginLeft: (m.left + (m.gutter || 0)) * PX, marginRight: m.right * PX, headerDist: m.header * PX, footerDist: m.footer * PX }
}

/** Column boxes of a section in px (relative to the text-area left edge). */
export function columnsOf(a: SectionAttrs): PlanColumn[] {
  const g = geometryOf(a)
  return sectionColumns(a.columns, g.width - g.marginLeft - g.marginRight, PX)
}

/** Page (0-based physical index) info at a position, from the current plan. */
export function pageAt(state: EditorState, pos: number): PlannedPage | null {
  const st = paginationKey.getState(state)
  if (!st?.pages.length) return null
  const i = pageIndexOfPos(st.pages, pos)
  return i === null ? null : st.pages[i]
}

/** Views that only mirror the main view's pagination (split view): no planning, only DOM fix-ups. */
const isSecondary = (view: EditorView) => view.dom.getAttribute('data-secondary') === 'true'

const columnBreakCache = new WeakMap<PMNode, { inner: number[]; after: boolean }>()
/** Offsets (inside the paragraph content) right after column breaks, and whether one ends the paragraph. */
function columnBreaksOf(node: PMNode): { inner: number[]; after: boolean } {
  let c = columnBreakCache.get(node)
  if (c) return c
  const inner: number[] = []
  let after = false
  const size = node.content.size
  node.forEach((child, offset) => {
    if (child.type.name === 'hard_break' && child.attrs.type === 'column') {
      if (offset + child.nodeSize >= size) after = true
      else inner.push(offset + child.nodeSize)
    }
  })
  c = { inner, after }
  columnBreakCache.set(node, c)
  return c
}

class Paginator {
  private timer: ReturnType<typeof setTimeout> | null = null
  private raf = 0
  private fixRaf = 0
  private firstRequest = 0
  private lastSig = ''
  /** Size of each break shown now, by what it separates. */
  private shownBreaks = new Map<string, { height: number; fill: number }>()
  private verify = 0
  private measurer: HTMLElement
  private probe: HTMLElement | null = null
  private heightCache = new Map<string, number>()
  private blocks = new BlockMeasurer(() => this.view)
  private tabCache = new WeakMap<HTMLElement, { node: PMNode; width: number }>()
  /** Blocks whose tabs are laid out: token and section width they were laid out for. */
  private tabBlocks = new WeakMap<HTMLElement, { token: object; width: number }>()
  private styleKey: unknown[] = []
  private styleRev = 0
  private width = 0
  /** Widgets inside blocks are aligned again when the block changes. */
  private aligned = new WeakMap<HTMLElement, object>()
  private alignAll = true
  private far: FarWidgets
  /** Column regions are shown shifted. */
  private shifted = false
  private offRelayout: () => void
  private resize: ResizeObserver | null = null
  private lastPage = -1
  private lastCount = -1
  private published = false
  private destroyed = false
  private secondary: boolean

  constructor(private view: EditorView) {
    this.secondary = isSecondary(view)
    this.far = new FarWidgets(view)
    paginatorInstances.add(this)
    this.measurer = document.createElement('div')
    this.measurer.className = 'q-editor q-measure'
    this.measurer.setAttribute('aria-hidden', 'true')
    document.body.appendChild(this.measurer)
    this.offRelayout = onRelayoutRequest(() => this.remeasure(30))
    if (typeof ResizeObserver !== 'undefined') { this.resize = new ResizeObserver(list => this.onResize(list[list.length - 1].contentRect.width)); this.resize.observe(view.dom) }
    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts
    if (fonts) { void fonts.ready.then(() => { this.heightCache.clear(); this.remeasure(0) }); fonts.addEventListener?.('loadingdone', this.onFonts) }
    this.schedule(0)
  }
  private onFonts = () => { this.heightCache.clear(); this.tabCache = new WeakMap(); this.remeasure(30) }
  /** Typing changes the height all the time (measured blocks stay valid); a new width or zoom changes every line. */
  private onResize(width: number): void {
    if (Math.abs(width - this.width) > 0.5) { this.width = width; this.remeasure(60) } else this.schedule(60)
  }
  /** Paginate again with every block measured from scratch. */
  remeasure(delay: number): void {
    this.blocks.invalidate()
    this.tabBlocks = new WeakMap()
    this.alignAll = true
    this.schedule(delay)
    this.scheduleFix()
  }

  update(view: EditorView, prev: EditorState): void {
    this.view = view
    const st = view.state
    const docChanged = st.doc !== prev.doc
    const optsChanged = viewOptionsKey.getState(st) !== viewOptionsKey.getState(prev)
    const planChanged = paginationKey.getState(st) !== paginationKey.getState(prev) && !docChanged
    if (optsChanged) this.remeasure(0)
    if (viewOptions(st).hfEditing) this.far.showAll()
    if (st.selection !== prev.selection || planChanged) this.far.setCaretPage(pageAt(st, st.selection.head)?.index ?? 0)
    if (planChanged) this.alignAll = true
    if (this.secondary) { if (docChanged || optsChanged || planChanged) this.schedule(docChanged ? 60 : 0); this.scheduleFix(); return }
    if (docChanged || optsChanged) { this.verify = 0; this.schedule(docChanged ? 120 : 0) }
    else if (planChanged && this.verify < 3) { this.verify++; this.schedule(30) }
    if (st.selection !== prev.selection || docChanged) this.publish(false)
    this.scheduleFix()
  }

  destroy(): void {
    this.destroyed = true
    paginatorInstances.delete(this)
    if (this.timer) clearTimeout(this.timer)
    cancelAnimationFrame(this.raf); cancelAnimationFrame(this.fixRaf)
    this.offRelayout()
    this.resize?.disconnect()
    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts
    fonts?.removeEventListener?.('loadingdone', this.onFonts)
    this.measurer.remove()
    this.far.destroy()
    this.probe?.remove()
  }

  schedule(delay: number): void {
    if (this.destroyed) return
    const now = performance.now()
    if (!this.timer) this.firstRequest = now
    else clearTimeout(this.timer)
    // Debounce while typing, but never postpone more than ~500ms.
    const wait = Math.max(0, Math.min(delay, 500 - (now - this.firstRequest)))
    this.timer = setTimeout(() => {
      this.timer = null
      cancelAnimationFrame(this.raf)
      this.raf = requestAnimationFrame(() => this.run())
    }, wait)
  }

  private scheduleFix(): void {
    cancelAnimationFrame(this.fixRaf)
    this.fixRaf = requestAnimationFrame(() => this.alignWidgets())
  }

  /** Client px per CSS px inside the zoomed canvas. */
  private scale(): number {
    const host = this.view.dom.parentElement
    if (!host) return 1
    if (!this.probe || this.probe.parentElement !== host) {
      this.probe = document.createElement('div')
      this.probe.className = 'q-probe'
      host.appendChild(this.probe)
    }
    const w = this.probe.getBoundingClientRect().width
    return w > 0 ? w / 100 : 1
  }

  private run(): void {
    if (this.destroyed || this.view.isDestroyed) return
    const t0 = performance.now()
    try { this.runInner() } finally { if (!this.secondary) (window as unknown as { __quillPaginationMs?: number }).__quillPaginationMs = performance.now() - t0 }
  }

  private runInner(): void {
    const state = this.view.state
    const opts = viewOptions(state)
    try {
      const scale = this.scale()
      this.blocks.begin(scale)
      this.checkStyles()
      const sections = this.sectionList()
      this.layoutTabs(sections, scale)
      if (this.secondary) { this.alignWidgets(); this.settle(); return }
      if (opts.mode !== 'print') {
        if (paginationKey.getState(state)?.plan) this.apply(EMPTY)
        this.lastSig = ''
        this.shownBreaks = new Map()
        this.publish(true)
        this.settle()
        return
      }
      const built = this.paginate(sections, scale)
      if (!built) { this.settle(); return }
      if (built.sig !== this.lastSig || paginationKey.getState(state)?.damaged || this.pagesMoved(built.pages)) {
        this.lastSig = built.sig
        this.shownBreaks = built.breaks
        this.apply(built.state())
        emitLayout()
      }
      this.publish(true)
      this.settle()
    } catch (err) {
      console.error('Pagination failed', err)
      this.view.dom.classList.remove('q-measuring')
      this.settle()
    }
  }

  /** Moving a large part of the text can leave every break the same but at another position; mapping can't follow. */
  private pagesMoved(next: PlannedPage[]): boolean {
    const now = paginationKey.getState(this.view.state)?.pages ?? []
    return now.length !== next.length || next.some((p, i) => p.startPos !== now[i].startPos)
  }

  private settle(): void {
    if (this.timer) return
    const w = stableWaiters; stableWaiters = []
    w.forEach(f => f())
  }

  private apply(next: PaginationState): void {
    this.shifted = next.segments.some(x => x.shiftX || x.shiftY)
    const tr = this.view.state.tr.setMeta(paginationKey, next).setMeta('addToHistory', false)
    this.view.dispatch(tr)
  }

  private publish(force: boolean): void {
    if (!publisher || this.secondary) return
    const st = paginationKey.getState(this.view.state)
    const pages = st?.pages ?? []
    const idx = pages.length ? pageIndexOfPos(pages, this.view.state.selection.head) : 0
    const current = (idx ?? 0) + 1
    const count = Math.max(1, pages.length || 1)
    // pageOfPos reads the live plan, so only republish when the numbers shown to the user change.
    if (current === this.lastPage && count === this.lastCount && (!force || this.published)) return
    this.lastPage = current
    this.lastCount = count
    this.published = true
    const livePages = () => paginationKey.getState(this.view.state)?.pages ?? []
    publisher({
      pageCount: count,
      pageOfPos: (pos: number) => { const p = livePages(); if (!p.length) return 1; const i = pageIndexOfPos(p, pos); return i === null ? null : i + 1 },
      displayPageOfPos: (pos: number) => {
        const p = livePages()
        if (!p.length) return '1'
        const i = pageIndexOfPos(p, pos)
        if (i === null) return null
        const page = p[i]
        const sec = this.sectionAttrsAt(page.section)
        return formatNumber(page.number, sec?.pageNumberFormat ?? 'decimal') || String(page.number)
      },
      currentPage: current
    })
  }

  private sectionAttrsAt(index: number): SectionAttrs | null {
    let i = 0, found: SectionAttrs | null = null
    this.view.state.doc.forEach(n => { if (n.type.name === 'section') { if (i === index) found = n.attrs as SectionAttrs; i++ } })
    return found
  }

  /** Sections with their elements and blocks, or null when the DOM does not match the document (yet). */
  private sectionList(): SectionEl[] | null {
    const view = this.view
    const out: SectionEl[] = []
    const inside = widgetsInside(view)
    let failed = false
    view.state.doc.forEach((node, pos) => {
      if (failed || node.type.name !== 'section') return
      const el = view.nodeDOM(pos)
      if (!(el instanceof HTMLElement)) { failed = true; return }
      out.push({ node, pos, el, blocks: sectionBlocks(view, el, node, pos, inside) })
    })
    return failed ? null : out
  }

  /** Header, footer and note heights and the drawn widgets depend on the styles, not only on their content. */
  private checkStyles(): void {
    const a = this.view.state.doc.attrs
    const key = [a.styles, a.numbering, a.settings?.defaultTabStop]
    if (key.every((k, i) => k === this.styleKey[i])) return
    this.styleKey = key
    this.styleRev++
    this.heightCache.clear()
  }

  // ---------------- tab stops ----------------
  private layoutTabs(sections: SectionEl[] | null, s: number): void {
    if (!sections) return
    const view = this.view
    const defaultTab = docAttrs(view.state.doc).settings.defaultTabStop || 36
    const print = viewOptions(view.state).mode === 'print'
    sections.forEach(sec => {
      const columns = columnsOf(sec.node.attrs as SectionAttrs)
      // The width of a block is known without measuring in print layout, except in columns of different widths.
      const fixed = print && columns.every(c => Math.abs(c.width - columns[0].width) < 0.5)
      // Plain paragraphs do not affect each other's lines, so their tabs are laid out together.
      const independent = columns.length === 1 && !sec.blocks.some(b => blockFacts(b.node).floats)
      const together: (TabParagraph & { node: PMNode })[] = []
      for (const b of sec.blocks) {
        const facts = blockFacts(b.node)
        if (!facts.tabs.length) continue
        const done = this.tabBlocks.get(b.el)
        if (fixed && done && done.token === b.token && done.width === columns[0].width) continue
        const top = b.node.type.name === 'paragraph'
        for (const f of facts.tabs) {
          const p = top ? b.el : view.nodeDOM(b.pos + f.off) as HTMLElement | null
          if (!p || !(p instanceof HTMLElement)) continue
          const rect = p.getBoundingClientRect()
          const cached = this.tabCache.get(p)
          if (cached && cached.node === f.node && Math.abs(cached.width - rect.width) < 0.5) continue
          const eff = effectiveOf(f.node)
          const indentLeft = eff?.para.indentLeft ?? 0
          const origin = rect.left - indentLeft * PX * s
          const params = { stops: eff?.para.tabs ?? [], defaultTab, indentLeft, indentFirstLine: eff?.para.indentFirstLine ?? 0 }
          if (top && independent) { together.push({ p, params, originX: origin, node: f.node }); continue }
          layoutParagraphTabs(p, params, origin, s)
          this.tabCache.set(p, { node: f.node, width: p.getBoundingClientRect().width })
        }
        this.tabBlocks.set(b.el, { token: b.token, width: columns[0].width })
      }
      layoutTabsTogether(together, s)
      for (const { p, node } of together) this.tabCache.set(p, { node, width: p.getBoundingClientRect().width })
    })
  }

  // ---------------- measurement ----------------
  private measureHeight(key: string, width: number, render: (box: HTMLElement) => void): number {
    const k = `${Math.round(width)}|${key}`
    const hit = this.heightCache.get(k)
    if (hit !== undefined) return hit
    const box = this.measurer
    box.style.width = `${width}px`
    box.textContent = ''
    const inner = document.createElement('div')
    box.appendChild(inner)
    render(inner)
    layoutStaticTabs(inner, docAttrs(this.view.state.doc).settings.defaultTabStop || 36, 1)
    const h = inner.getBoundingClientRect().height
    box.textContent = ''
    if (this.heightCache.size > 2000) this.heightCache.clear()
    this.heightCache.set(k, h)
    return h
  }

  private staticCtx(extra: Partial<StaticContext> = {}): StaticContext {
    const a = docAttrs(this.view.state.doc)
    return { sheet: a.styles, defaultTab: a.settings.defaultTabStop || 36, doc: this.view.state.doc, now: new Date(), ...extra }
  }

  /** Section attrs with the live header/footer preview applied. */
  private sectionAttrList(): SectionAttrs[] {
    const out: SectionAttrs[] = []
    this.view.state.doc.forEach(n => { if (n.type.name === 'section') out.push(n.attrs as SectionAttrs) })
    const pv = hfPreview
    if (pv && out[pv.owner]) {
      const a = out[pv.owner]
      out[pv.owner] = { ...a, [pv.kind]: { ...(a[pv.kind] ?? {}), [pv.variant]: pv.blocks } }
    }
    return out
  }

  private paginate(list: SectionEl[] | null, s: number): Built | null {
    if (!list) return null
    const root = this.view.dom
    // Only column regions are shifted; the class makes the browser lay out the document again.
    const shifted = list.some(sec => ((sec.node.attrs as SectionAttrs).columns?.count ?? 1) > 1) || this.shifted
    if (!shifted) return this.paginateInner(list, s)
    root.classList.add('q-measuring')
    try { return this.paginateInner(list, s) } finally { root.classList.remove('q-measuring') }
  }

  private paginateInner(list: SectionEl[], s: number): Built | null {
    const view = this.view
    const state = view.state
    const doc = state.doc
    const attrs = docAttrs(doc)
    const settings = attrs.settings as typeof attrs.settings & { pageColor?: string | null; watermark?: WidgetSpec['watermark'] }
    const sectionAttrs = this.sectionAttrList()
    const notesInfo = formattingKey.getState(state)?.notes ?? new Map()
    const noteContent = new Map<string, WidgetNote>()
    const baseCtx = this.staticCtx()
    const sections: PlanSection[] = []
    const endnotes: WidgetNote[] = []
    const numberedParas: { si: number; pos: number; node: PMNode; lines: () => PlanLine[] }[] = []

    let failed = false
    list.forEach((sec, index) => {
      const a = sectionAttrs[index] ?? sec.node.attrs as SectionAttrs
      const g = geometryOf(a)
      const contentW = g.width - g.marginLeft - g.marginRight
      const cols = columnsOf(a)
      const colW = cols[0]?.width ?? contentW
      // Floating objects shape the lines of the blocks after them; columns of different widths shape the text
      // by where the breaks are. Those sections are measured from scratch.
      const reuse = !sec.blocks.some(b => blockFacts(b.node).floats) && cols.every(c => Math.abs(c.width - colW) < 0.5)
      const blocks = this.blocks.measure(sec.el, sec.blocks, colW, reuse).map((m): PlanBlock => {
        const { node, pos } = m.block
        const { padTop: _t, padBottom: _b, ...flags } = m.flags
        const block: PlanBlock = { pos, top: m.top, bottom: m.bottom, breakGap: m.breakGap, ...flags }
        if (node.type.name === 'toc') block.lines = m.lines
        else if (flags.kind === 'paragraph') {
          const cb = columnBreaksOf(node)
          let cached: PlanLine[] | null = null
          block.lines = () => {
            if (cached) return cached
            const ls = m.lines()
            if (cb.inner.length) for (const l of ls) if (cb.inner.some(o => pos + 1 + o === l.pos)) l.columnBreakBefore = true
            cached = ls
            return ls
          }
          if (cb.inner.length) block.hasColumnBreak = true
          if (cb.after) block.columnBreakAfter = true
          if (a.lineNumbers) numberedParas.push({ si: index, pos, node, lines: block.lines })
        }
        if (flags.kind === 'table') block.rows = m.rows
        if (blockFacts(node).notes.length) {
          const notes: PlanNote[] = []
          for (const { off, node: n, y } of m.notes()) {
            const rpos = pos + off
            const wn: WidgetNote = { id: n.attrs.id ?? `n${rpos}`, number: notesInfo.get(rpos)?.number ?? 1, kind: 'footnote', content: (n.attrs.content ?? []) as BlockJSON[] }
            noteContent.set(wn.id, wn)
            notes.push({ id: wn.id, y, height: this.measureHeight(`note|${wn.number}|${contentKey(wn.content)}`, cols.length > 1 ? cols[0].width : contentW, box => box.appendChild(noteBody(wn, baseCtx))) })
          }
          if (notes.length) block.notes = notes
        }
        return block
      })
      if (!blocks.length) { failed = true; return }
      const hf = (kind: 'headers' | 'footers', variant: Variant) => {
        const { blocks: content } = resolveHeaderFooter(sectionAttrs, index, kind, variant)
        if (!content || !content.length) return 0
        return this.measureHeight(`${kind}|${contentKey(content)}`, contentW, box => renderBlocks(box, content, baseCtx))
      }
      sections.push({
        pos: sec.pos, size: sec.node.nodeSize, geometry: g, breakType: a.breakType ?? 'nextPage', titlePage: !!a.titlePage, pageNumberStart: a.pageNumberStart ?? null, blocks,
        headerHeight: v => hf('headers', v), footerHeight: v => hf('footers', v), noteSeparator: 14,
        ...(cols.length > 1 ? { columns: cols } : {}), vAlign: a.vAlign ?? 'top'
      })
    })
    if (failed || !sections.length) return null

    // Endnotes at the end of the document (split between notes across pages).
    forEachBlock(doc, (block, at) => {
      for (const { off, node: n } of blockFacts(block).notes) {
        if (n.attrs.kind === 'endnote') endnotes.push({ id: n.attrs.id ?? `e${at + off}`, number: notesInfo.get(at + off)?.number ?? endnotes.length + 1, kind: 'endnote', content: (n.attrs.content ?? []) as BlockJSON[] })
      }
    })
    const lastSec = sections[sections.length - 1]
    if (endnotes.length) {
      const g = lastSec.geometry
      const w = g.width - g.marginLeft - g.marginRight
      const separator = this.measureHeight('endnotes-sep', w, box => box.appendChild(notesSeparatorEl(true)))
      lastSec.trailing = { separator, items: endnotes.map(n => ({ id: n.id, height: this.measureHeight(`endnote|${n.number}|${contentKey(n.content)}`, w, box => box.appendChild(noteBody(n, baseCtx))) })) }
    }

    const plan = planPages({ sections, evenAndOddHeaders: !!attrs.settings.evenAndOddHeaders, gap: PAGE_GAP })

    // Line numbers (needs every line of numbered sections; measured while shifts are off).
    const numberLines = new Map<number, NumberLine[]>()
    for (const np of numberedParas) {
      let ls: PlanLine[]
      try { ls = np.lines() } catch { continue }
      const list = numberLines.get(np.si) ?? []
      const suppressed = !!np.node.attrs.suppressLineNumbers
      for (const l of ls) list.push({ pos: l.pos, top: l.top, bottom: l.bottom, suppressed, page: segmentOfPos(plan.segments, l.pos)?.page ?? 0 })
      numberLines.set(np.si, list)
    }
    return this.buildDecorations(plan, sections, sectionAttrs, noteContent, endnotes, settings.pageColor ?? null, settings.watermark ?? null, numberLines)
  }

  private buildDecorations(plan: PagePlan, sections: PlanSection[], sectionAttrs: SectionAttrs[], notes: Map<string, WidgetNote>, endnotes: WidgetNote[], pageColor: string | null, watermark: WidgetSpec['watermark'], numberLines: Map<number, NumberLine[]>): Built {
    const doc = this.view.state.doc
    const opts = viewOptions(this.view.state)
    const numPages = plan.pages.length
    const sectionPages = new Map<number, number>()
    for (const p of plan.pages) if (!p.blank) sectionPages.set(p.section, (sectionPages.get(p.section) ?? 0) + 1)
    const pageLabel = (p: PlannedPage) => formatNumber(p.number, sectionAttrs[p.section]?.pageNumberFormat ?? 'decimal') || String(p.number)
    const endnoteById = new Map(endnotes.map(n => [n.id, n]))
    const wp = (p: PlannedPage | null): WidgetPage | null => {
      if (!p) return null
      const a = sectionAttrs[p.section]
      const header = resolveHeaderFooter(sectionAttrs, p.section, 'headers', p.variant)
      const footer = resolveHeaderFooter(sectionAttrs, p.section, 'footers', p.variant)
      return {
        page: p, geom: sections[p.section].geometry, header: p.blank ? null : header.blocks, footer: p.blank ? null : footer.blocks, headerSource: header.source, footerSource: footer.source,
        sectionId: String(a?.id ?? ''), notes: p.notes.map(id => notes.get(id)!).filter(Boolean), columns: sections[p.section].columns ?? null,
        borders: bordersOnPage(a?.pageBorders, p.pageInSection) ? a.pageBorders : null,
        endnotes: (p.endnotes ?? []).map(id => endnoteById.get(id)!).filter(Boolean),
        ctx: this.staticCtx({ page: p.number, numPages, sectionPages: sectionPages.get(p.section) ?? 1, pageLabel: pageLabel(p) } as Partial<StaticContext>)
      }
    }
    // Created only when the plan differs from the one shown (`sigParts`).
    const decos: (() => Decoration)[] = []
    const sigParts: string[] = []
    const lastSection = sections.length - 1
    const segs = plan.segments
    const sectionNodes: PMNode[] = []
    doc.forEach(n => { if (n.type.name === 'section') sectionNodes.push(n) })
    // The top-level block strictly containing a position (sections and blocks are in document order).
    const blockOf = (pos: number): { pos: number; end: number; node: PMNode; section: number } | null => {
      const si = sections.findIndex(sec => pos > sec.pos && pos < sec.pos + sec.size)
      const list = sections[si]?.blocks
      if (!list) return null
      let lo = 0, hi = list.length - 1
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (list[mid].pos < pos) lo = mid; else hi = mid - 1 }
      const node = list[lo] && list[lo].pos < pos ? sectionNodes[si].child(lo) : null
      return node && pos < list[lo].pos + node.nodeSize ? { pos: list[lo].pos, end: list[lo].pos + node.nodeSize, node, section: si } : null
    }
    const lists = new ListLayouts()
    // Relative shift of the block containing a position (multi-column regions), for counter-shifting widgets.
    const blockShiftAt = (pos: number): { x: number; y: number } => {
      const blk = blockOf(pos)
      if (!blk || !sections[blk.section].columns) return { x: 0, y: 0 }
      const seg = segmentOfPos(segs, blk.pos)
      return seg ? { x: seg.shiftX, y: seg.shiftY } : { x: 0, y: 0 }
    }
    // Page totals matter only to widgets that show them.
    const totals = (w: WidgetPage, content: BlockJSON[] | null) => showsPageTotals(content) ? `/${numPages}/${w.ctx.sectionPages}` : ''
    const geomKeys = sections.map(sec => Object.values(sec.geometry).join(','))
    const pageKey = (w: WidgetPage | null, side: 'before' | 'after') => !w ? '' : `${w.page.index},${w.page.number},${w.ctx.pageLabel},${w.page.variant},${geomKeys[w.page.section]},` + (side === 'before'
      ? `${w.page.notesHeight.toFixed(1)},${w.page.bottomZone.toFixed(1)},${w.notes.map(n => `${n.id}#${n.number}#${contentKey(n.content)}${totals(w, n.content)}`).join()},${w.page.noteAreas ? JSON.stringify(w.page.noteAreas) : ''},${contentKey(w.footer)}${totals(w, w.footer)},${w.endnotes.map(n => `${n.id}#${n.number}#${contentKey(n.content)}`).join()}`
      : `${w.page.topZone.toFixed(1)},${contentKey(w.header)}${totals(w, w.header)}${w.borders ? JSON.stringify([w.borders, !!w.footer]) : ''}`)
    // Widgets inside a block (line/row) that pull later content up (negative fill, multi-column pages): a block's
    // box cannot have a negative height, so the widget keeps its drawn height in the flow, is moved up with a
    // relative offset, later lines/rows of the block get the same offset and a zero-height widget after the
    // block applies the pull to everything that follows.
    const deferred = new Map<number, { pos: number; fill: number }[]>()
    for (const b of plan.breaks) {
      if ((b.kind === 'line' || b.kind === 'row') && b.fill < -0.5 && sections[b.section]?.columns) {
        const blk = blockOf(b.pos)
        if (blk) { const l = deferred.get(blk.pos) ?? []; l.push({ pos: b.pos, fill: Math.round(b.fill) }); deferred.set(blk.pos, l) }
      }
    }
    const deferredFill = (blockPos: number, pos: number) => (deferred.get(blockPos) ?? []).reduce((sum, d) => sum + (d.pos <= pos ? d.fill : 0), 0)
    // Measuring far down a long document is only exact to about 1/32 px. A break that differs by less than anyone
    // can see keeps its size, as long as the differences do not add up: otherwise the noise would redraw breaks,
    // which are then measured again, and so on.
    const sizes: Built['breaks'] = new Map()
    let kept = 0
    const steady = (key: string, height: number, fill: number): { height: number; fill: number } => {
      const old = this.shownBreaks.get(key)
      const keep = !!old && Math.abs(old.height - height) < 0.3 && Math.abs(old.fill - fill) < 0.3 && Math.abs(kept + old.height - height) < 0.5
      if (keep) kept += old.height - height
      const size = keep ? old : { height, fill }
      sizes.set(key, size)
      return size
    }
    for (const b of plan.breaks) {
      if (b.kind === 'sectionEnd' && b.pageBefore === null && Math.abs(b.height) < 0.01) continue
      if (b.kind === 'sectionStart' && b.pageAfter === null) continue
      if (b.kind === 'vspace') {
        const key = `v|${b.height.toFixed(1)}`
        sigParts.push(key)
        const h = b.height
        decos.push(() => Decoration.widget(b.pos, view => { const d = document.createElement('div'); d.className = 'q-pbw q-vspace'; d.contentEditable = 'false'; d.dataset.h = String(h); d.style.height = `${h}px`; return trackWidget(view, d) }, { side: -1, key: hash(key), ignoreSelection: true, marks: [] }))
        continue
      }
      const before = wp(b.pageBefore !== null ? plan.pages[b.pageBefore] : null)
      const after = wp(b.pageAfter !== null ? plan.pages[b.pageAfter] : null)
      const blanks = b.blankPages.map(i => wp(plan.pages[i])!).filter(Boolean)
      const trailing = (b.trailingPages ?? []).map(i => wp(plan.pages[i])!).filter(Boolean)
      const isLastEnd = b.kind === 'sectionEnd' && b.section === lastSection
      const nextSec = sectionAttrs[b.section + 1]
      const sectionLabel = b.kind === 'sectionEnd' && nextSec ? `Section Break (${({ nextPage: 'Next Page', continuous: 'Continuous', evenPage: 'Even Page', oddPage: 'Odd Page' } as Record<string, string>)[nextSec.breakType] ?? 'Next Page'})` : null
      const name = `${b.kind}|${b.section}|${b.pageBefore}|${b.pageAfter}`
      const placements: { brk: PlannedBreak; primary: boolean; net: number }[] = b.kind === 'cell' && b.cells
        ? b.cells.map((c, i) => ({ brk: { ...b, pos: c.pos, ...steady(`${name}|${i}`, c.height, c.fill) }, primary: c.primary, net: c.primary ? Math.round(b.height * 10) / 10 : 0 }))
        : [{ brk: { ...b, ...steady(name, b.height, b.fill) }, primary: true, net: 0 }]
      for (const pl of placements) {
        const brk = pl.brk
        const spec: WidgetSpec = { brk, before, after, blanks, trailing, gap: PAGE_GAP, pageColor, watermark, endnotesFirst: isLastEnd || (before?.endnotes.length ?? 0) > 0, columns: 1, showMarks: opts.showMarks, sectionLabel, blankSpacer: !pl.primary }
        let tag: 'div' | 'span' | 'tr' = 'div'
        const blk = b.kind === 'line' || b.kind === 'row' || b.kind === 'cell' ? blockOf(brk.pos) : null
        let parent = blk?.node ?? null
        const inList = isListPos(brk.pos)
        if (b.kind === 'line') tag = inList ? 'div' : 'span'
        else if (b.kind === 'row') {
          tag = 'tr'
          if (parent?.type.name !== 'table') tag = 'div'
          else { try { spec.columns = TableMap.get(parent).width } catch { spec.columns = 1 } }
        } else if (b.kind === 'cell') {
          parent = doc.resolve(brk.pos).parent
          tag = parent.type.name === 'paragraph' ? 'span' : 'div'
          spec.cell = { net: pl.net }
        }
        if (tag === 'span') {
          if (parent?.type.name === 'paragraph') {
            const eff = effectiveOf(parent)
            // Inline-block variant keeps the line before the break justified; it cannot carry a negative net
            // height (multi-column pages pulling stacked columns back), so those use the block variant.
            if (eff?.para.align === 'justify' && brk.height > 0 && !(blockShiftAt(brk.pos).x || blockShiftAt(brk.pos).y)) spec.inline = true
          }
        }
        if (b.kind === 'line' || b.kind === 'row') {
          const sh = blockShiftAt(brk.pos)
          if (Math.abs(sh.x) > 0.01 || Math.abs(sh.y) > 0.01) spec.counter = { x: -Math.round(sh.x), y: -Math.round(sh.y) }
          if (blk && deferred.get(blk.pos)?.some(d => d.pos === brk.pos)) spec.deferPull = Math.round(brk.fill)
          // Earlier pulls in the same block are only applied after it, so later widgets carry them too.
          const earlier = blk ? deferredFill(blk.pos, brk.pos) - (spec.deferPull ?? 0) : 0
          if (earlier) spec.counter = { x: spec.counter?.x ?? 0, y: (spec.counter?.y ?? 0) + earlier }
        }
        const key = [b.kind, Math.round(brk.height * 10), Math.round(brk.fill * 10), b.pageBefore, b.pageAfter, b.blankPages.join(','), b.gapAfter, Math.round((b.vOffset ?? 0) * 10),
          pageKey(before, 'before'), pageKey(after, 'after'), trailing.map(t => pageKey(t, 'before') + pageKey(t, 'after')).join(';'), b.trailingOffset ?? '',
          this.styleRev, b.repeatHeader ? this.repeatKey(b.repeatHeader, blk?.pos ?? 0) : '', pageColor, JSON.stringify(watermark), opts.showMarks && sectionLabel ? sectionLabel : '', tag, spec.columns,
          spec.inline ? 'i' : '', spec.counter ? `${spec.counter.x},${spec.counter.y}` : '', pl.primary ? 'p' : 's', pl.net, spec.deferPull ?? ''].join('|')
        sigParts.push(key)
        if (inList) { lists.addBreak(blk!.node, brk.pos, String(hash(key)), () => trackWidget(this.view, buildWidget(spec, tag))); continue }
        const side = b.kind === 'sectionEnd' ? 1 : -1
        decos.push(() => Decoration.widget(brk.pos, view => trackWidget(view, buildWidget(spec, tag)), { side, key: hash(key), ignoreSelection: true, marks: [], stopEvent: () => false }))
      }
    }

    // Column shifts, column widths, separators, line numbers.
    let sIndex = 0
    let lineCarry: number | null = null
    doc.forEach((section, secPos) => {
      if (section.type.name !== 'section') return
      const si = sIndex++
      const sec = sections[si]
      const a = sectionAttrs[si]
      if (!sec) return
      const overlay: { kind: 'num' | 'sep'; x: number; y: number; h: number; text?: string }[] = []
      const g = sec.geometry
      if (sec.columns) {
        const cols = sec.columns
        const secSegs = segs.filter(x => x.section === si)
        let offset = secPos + 1
        section.forEach((block, _o, bi) => {
          const bpos = offset
          const bend = bpos + block.nodeSize
          offset = bend
          const seg = segmentOfPos(secSegs, bpos) ?? secSegs[0]
          if (!seg) return
          const styles: string[] = []
          if (seg.shiftX || seg.shiftY) styles.push(`position:relative;left:${Math.round(seg.shiftX)}px;top:${Math.round(seg.shiftY)}px`)
          const dw = cols[0].width - seg.width
          if (Math.abs(dw) > 0.5) styles.push(block.type.name === 'paragraph' ? `--q-col-dr:${round(dw)}px` : `margin-right:${round(dw)}px`)
          if (styles.length) {
            decos.push(() => Decoration.node(bpos, bend, { style: styles.join(';'), ...(seg.shiftX || seg.shiftY ? { 'data-shift': '1' } : {}) }))
            sigParts.push(`s${bi}:${styles.join(';')}`)
          }
          // Regions starting inside the block.
          const isList = block.type.name === 'toc'
          const inner = secSegs.filter(x => x.startPos > bpos && x.startPos < (isList ? bend : bend - 1))
          for (let i = 0; i < inner.length; i++) {
            const r = inner[i]
            const dx = Math.round(r.shiftX) - Math.round(seg.shiftX), dy = Math.round(r.shiftY) - Math.round(seg.shiftY) + deferredFill(bpos, r.startPos)
            if (!dx && !dy) continue
            const to = i + 1 < inner.length ? inner[i + 1].startPos : isList ? bend : bend - 1
            const style = `position:relative;left:${dx}px;top:${dy}px`
            if (isList) lists.addShift(block, r.startPos, to, style)
            else if (block.type.name === 'paragraph') {
              if (to > r.startPos) decos.push(() => Decoration.inline(r.startPos, to, { style, 'data-shift': '1' }))
            } else if (block.type.name === 'table') {
              let rp = bpos + 1
              block.forEach(row => { const at = rp; if (at >= r.startPos && at < to) decos.push(() => Decoration.node(at, at + row.nodeSize, { style, 'data-shift': '1' })); rp += row.nodeSize })
            }
            sigParts.push(`i${bi}+${r.startPos - bpos}-${i + 1 < inner.length ? to - bpos : 'end'}:${style}`)
          }
          const pull = deferredFill(bpos, bend)
          if (pull) {
            const key = `pull|${pull}`
            sigParts.push(`${key}@${bi}`)
            decos.push(() => Decoration.widget(bend, view => { const d = document.createElement('div'); d.className = 'q-pbw q-pull'; d.contentEditable = 'false'; d.dataset.h = String(pull); d.style.marginTop = `${pull}px`; d.style.height = '0'; return trackWidget(view, d) }, { side: -1, key: hash(key), ignoreSelection: true, marks: [] }))
          }
        })
        // Column separators: one line per column gap on each page, as tall as the tallest column.
        if (a?.columns?.separator) {
          const byPage = new Map<number, PlanSegment[]>()
          for (const x of secSegs) { const l = byPage.get(x.page) ?? []; l.push(x); byPage.set(x.page, l) }
          for (const list of byPage.values()) {
            const first = list[0]
            const h = Math.max(...list.map(x => x.extent ?? 0))
            if (h <= 0) continue
            for (let c = 1; c < cols.length; c++) {
              const prevEnd = cols[c - 1].x + cols[c - 1].width
              const x = g.marginLeft + (prevEnd + cols[c].x) / 2
              overlay.push({ kind: 'sep', x, y: first.pageTop + first.base, h })
            }
          }
        }
      }
      // A continuous section covers the lower part of the page it starts on, with that page's border and watermark.
      const shared = si > 0 ? segs.find(x => x.section === si) : undefined, covered = shared && plan.pages[shared.page]
      if (shared && covered && covered.section !== si) {
        const page = wp(covered)!, down = covered.topZone - shared.pageTop
        if (page.borders || watermark?.text) {
          const key = `rest${si}|${round(down)}|${pageKey(page, 'after')}|${JSON.stringify(watermark)}`
          sigParts.push(key)
          decos.push(() => Decoration.widget(secPos + 1, view => trackWidget(view, buildPageRest(page, watermark, down)), { side: -2, key: hash(key), ignoreSelection: true, marks: [] }))
        }
      }
      // Line numbers.
      const ln = a?.lineNumbers as LineNumbering | null
      const lines = numberLines.get(si)
      if (ln && lines) {
        const res = lineNumberLabels(lines, ln, a.lineNumbers?.restart === 'continuous' ? lineCarry : null)
        lineCarry = res.last
        const dist = (ln.distance || 18) * PX
        for (const l of res.labels) {
          const seg = segmentOfPos(segs, l.pos)
          if (!seg) continue
          overlay.push({ kind: 'num', x: g.marginLeft + seg.x - dist, y: l.top + seg.dy, h: Math.max(4, l.bottom - l.top), text: String(l.number) })
        }
      } else lineCarry = null
      if (overlay.length) {
        const key = `o${si}|${overlay.map(o => `${o.kind}${round(o.x)},${round(o.y)},${round(o.h)},${o.text ?? ''}`).join(';')}`
        sigParts.push(key)
        decos.push(() => Decoration.widget(secPos + 1, view => trackWidget(view, buildOverlay(overlay)), { side: -2, key: hash(key), ignoreSelection: true, marks: [] }))
      }
    })

    // Positioned (absolutely anchored) floating objects: target placement in section coordinates.
    const placements = new Map<number, ObjectPlacement>()
    let ordinal = 0
    forEachBlock(doc, (block, at) => {
      for (const { off, node: n } of blockFacts(block).positioned) {
        const place = this.placeObject(n, at + off, plan, sections, sectionAttrs)
        if (place) { placements.set(at + off, place); sigParts.push(`p${ordinal}:${round(place.top)},${round(place.left)},${place.clip ?? ''}`) }
        ordinal++
      }
    })

    // Live field results and TOC page numbers.
    const pagesArr = plan.pages
    const pageOf = (pos: number) => { const i = pageIndexOfPos(pagesArr, pos); return i === null ? null : pagesArr[i] }
    let tocTargets: Map<string, number> | null = null
    ordinal = 0
    forEachBlock(doc, (block, at) => {
      const facts = blockFacts(block)
      for (const { off, node: n } of facts.fields) {
        const pos = at + off
        const t = String(n.attrs.fieldType).toUpperCase()
        if (t !== 'PAGE' && t !== 'NUMPAGES' && t !== 'SECTIONPAGES') continue
        const p = pageOf(pos)
        const fieldContext = { page: p?.number ?? 1, numPages, sectionPages: p ? sectionPages.get(p.section) ?? 1 : 1, pageLabel: p ? pageLabel(p) : '1' }
        decos.push(() => Decoration.node(pos, pos + 1, {}, { fieldContext }))
        sigParts.push(`f${ordinal++}:${JSON.stringify(fieldContext)}`)
      }
      for (const { off, node: n } of facts.tocs) {
        const pos = at + off
        if (!tocTargets) {
          tocTargets = new Map()
          const m = tocTargets
          doc.descendants((x, xp) => { if (x.type.name === 'paragraph') { if (x.attrs.id) m.set(x.attrs.id, xp); return false } return true })
        }
        const tocPages: Record<string, string> = {}
        for (const e of (n.attrs.entries ?? []) as { target?: string }[]) {
          if (!e.target) continue
          const tp = tocTargets.get(e.target)
          const p = tp !== undefined ? pageOf(tp) : null
          if (p) tocPages[e.target] = pageLabel(p)
        }
        const listLayout = lists.get(pos)
        decos.push(() => Decoration.node(pos, pos + n.nodeSize, {}, { tocPages, listLayout }))
        sigParts.push(`t${ordinal++}:${JSON.stringify(tocPages)}`)
      }
    })
    const state = (): PaginationState => ({ plan, decorations: buildDecorationTree(doc, decos.map(make => make())), pages: plan.pages, geometry: sections.map(sec => sec.geometry), segments: segs, placements })
    return { state, pages: plan.pages, breaks: sizes, sig: sigParts.join('\n') }
  }

  /** Repeated table header rows as a key: which rows of the table, and their content (they are shown as a copy). */
  private repeatKey(r: NonNullable<PlannedBreak['repeatHeader']>, blockPos: number): string {
    const doc = this.view.state.doc
    return `${r.height.toFixed(1)}:${r.rowPositions.map(p => { const n = doc.nodeAt(p); return `${p - blockPos}=${n ? nodeId(n) : 0}` }).join()}`
  }

  /** Where an anchored object goes (section-local visual coordinates of its top-left corner). */
  private placeObject(n: PMNode, pos: number, plan: PagePlan, sections: PlanSection[], sectionAttrs: SectionAttrs[]): ObjectPlacement | null {
    const seg = segmentOfPos(plan.segments, pos)
    if (!seg) return null
    const sec = sections[seg.section]
    const page = plan.pages[seg.page]
    if (!sec || !page) return null
    const g = sec.geometry
    const position = n.attrs.position as ObjectPosition | null
    const w = (Number(n.attrs.width) || 0) * PX, h = (Number(n.attrs.height) || 0) * PX
    const sheetTop = seg.pageTop - page.topZone
    // Paragraph top (visual) of the anchor paragraph.
    const $p = this.view.state.doc.resolve(pos)
    let paraTop = seg.pageTop
    const paraEl = $p.depth >= 1 ? this.view.nodeDOM($p.before()) as HTMLElement | null : null
    const secEl = this.view.nodeDOM(sec.pos) as HTMLElement | null
    if (paraEl && secEl) {
      const s = this.scale()
      const shifted = paraEl.closest('[data-shift]') ? seg.shiftY : 0
      paraTop = (paraEl.getBoundingClientRect().top - secEl.getBoundingClientRect().top) / s - shifted + seg.shiftY
    }
    const hp = position?.h ?? { relative: 'column' as const, offset: 0, align: (n.attrs.align as 'left' | 'center' | 'right' | null) ?? 'left' }
    const vp = position?.v ?? { relative: 'paragraph' as const, offset: 0, align: null }
    const off = (v: number) => (Number(v) || 0) * PX
    let hBox = { x: g.marginLeft + seg.x, w: seg.width }
    if (hp.relative === 'page') hBox = { x: 0, w: g.width }
    else if (hp.relative === 'margin') hBox = { x: g.marginLeft, w: g.width - g.marginLeft - g.marginRight }
    let vBox = { y: paraTop, h: 0 }
    if (vp.relative === 'page') vBox = { y: sheetTop, h: g.height }
    else if (vp.relative === 'margin') vBox = { y: sheetTop + g.marginTop, h: g.height - g.marginTop - g.marginBottom }
    const left = hp.align ? hBox.x + (hp.align === 'center' ? (hBox.w - w) / 2 : hp.align === 'right' ? hBox.w - w : 0) : hBox.x + off(hp.offset)
    const top = vp.align && vBox.h ? vBox.y + (vp.align === 'center' ? (vBox.h - h) / 2 : vp.align === 'bottom' ? vBox.h - h : 0) : vBox.y + off(vp.offset)
    void sectionAttrs
    return { top, left, section: seg.section, clip: pageClip(left, top - sheetTop, w, h, g, !!n.attrs.rotation) }
  }

  // ---------------- post-render fixups ----------------
  private alignWidgets(): void {
    if (this.destroyed || this.view.isDestroyed) return
    const fresh = takeFreshWidgets(this.view)
    const all = this.alignAll
    this.alignAll = false
    // After an edit only new widgets and those in changed blocks (indents, column widths) can be out of place.
    const todo = all ? [...shownWidgets(this.view)] : fresh
    const isFresh = new Set(fresh)
    for (const w of shownWidgets(this.view)) {
      if (w.parentElement?.tagName === 'SECTION') continue
      const node = (topBlock(w) as { pmViewDesc?: { node?: PMNode } } | null)?.pmViewDesc?.node
      const token = node ? blockFormattingToken(node) : w
      if (this.aligned.get(w) !== token) { this.aligned.set(w, token); if (!all && !isFresh.has(w)) todo.push(w) }
    }
    const positioned = hasPositioned(this.view.state.doc)
    if (!todo.length && !positioned) return
    const s = this.scale()
    const secLeft = new Map<Element, number>()
    const moves: { inner: HTMLElement; left: number }[] = []
    for (const w of todo) {
      for (const inner of Array.from(w.querySelectorAll<HTMLElement>('.q-pbw-inner'))) {
        const sec = inner.closest('section')
        const host = inner.parentElement
        if (!sec || !host) continue
        let sl = secLeft.get(sec)
        if (sl === undefined) { sl = sec.getBoundingClientRect().left; secLeft.set(sec, sl) }
        const want = (sl - host.getBoundingClientRect().left) / s
        const cur = parseFloat(inner.style.left || 'NaN')
        if (!(Math.abs(cur - want) < 0.5)) moves.push({ inner, left: want })
      }
    }
    for (const m of moves) m.inner.style.left = `${m.left}px`
    const headers = todo.flatMap(w => {
      const rep = w.querySelector<HTMLElement>('.q-repeat-header[data-pending]'), sec = rep?.closest('section')
      // The widget sits in the table whose first rows it repeats.
      const table = rep?.closest('table')
      return rep && sec && table ? [{ rep, table, box: table.getBoundingClientRect(), left: secLeft.get(sec) ?? sec.getBoundingClientRect().left }] : []
    })
    for (const h of headers) this.fillRepeatHeader(h.rep, h.table, h.box, h.left, s)
    for (const w of todo) finishStaticContent(w, s)
    if (all || fresh.length) this.far.update()
    if (positioned || all) this.placeObjects(s)
  }

  /** Move anchored objects to their planned page position (absolute) or float them there (wrapping). */
  private placeObjects(s: number): void {
    if (viewOptions(this.view.state).mode !== 'print') {
      for (const el of Array.from(this.view.dom.querySelectorAll<HTMLElement>('.q-object[data-positioned]'))) {
        el.style.position = ''; el.style.left = ''; el.style.top = ''; el.style.marginTop = ''; el.style.marginLeft = ''; el.style.clipPath = ''
        if (!el.closest('.q-cover')) continue
        // The shapes of a cover stay where they are on its page.
        let at: ObjectPosition | null = null
        try { at = this.view.state.doc.nodeAt(this.view.posAtDOM(el, 0))?.attrs.position ?? null } catch { /* being redrawn */ }
        if (at) { el.style.left = `${(at.h?.offset ?? 0) * PX}px`; el.style.top = `${(at.v?.offset ?? 0) * PX}px` }
      }
      return
    }
    let moved = false
    const placements = paginationKey.getState(this.view.state)?.placements
    for (const el of Array.from(this.view.dom.querySelectorAll<HTMLElement>('.q-object[data-positioned]'))) {
      let pos: number
      try { pos = this.view.posAtDOM(el, 0) } catch { continue }
      const place = placements?.get(pos)
      if (!place) continue
      const sec = el.closest('section')
      if (!sec) continue
      const sr = sec.getBoundingClientRect()
      const mode = el.dataset.positioned
      if (mode === 'absolute') {
        el.style.position = 'absolute'
        const parent = (el.offsetParent as HTMLElement | null) ?? sec
        const pr = parent.getBoundingClientRect()
        const left = (sr.left + place.left * s - pr.left) / s, top = (sr.top + place.top * s - pr.top) / s
        if (!(Math.abs(parseFloat(el.style.left) - left) <= 0.5)) el.style.left = `${left}px`
        if (!(Math.abs(parseFloat(el.style.top) - top) <= 0.5)) el.style.top = `${top}px`
        el.style.clipPath = place.clip ?? ''
      } else {
        // Float: adjust margins so the float lands on the planned position (natural position + margin).
        const r = el.getBoundingClientRect()
        const curMT = parseFloat(el.style.marginTop || '0') || 0
        const curML = parseFloat(el.dataset.ml || '0') || 0
        const naturalTop = (r.top - sr.top) / s - curMT
        const right = el.classList.contains('q-float-right')
        const naturalLeft = (r.left - sr.left) / s - (right ? -curML : curML)
        const wantMT = place.top - naturalTop
        const wantML = right ? naturalLeft - place.left : place.left - naturalLeft
        if (Math.abs(wantMT - curMT) > 1) { el.style.marginTop = `${wantMT}px`; moved = true }
        if (Math.abs(wantML - curML) > 1) {
          el.dataset.ml = String(wantML)
          if (right) el.style.marginRight = `${wantML}px`; else el.style.marginLeft = `${wantML}px`
          moved = true
        }
      }
    }
    if (moved) requestRelayout()
  }

  private fillRepeatHeader(rep: HTMLElement, table: HTMLTableElement, box: DOMRect, sectionLeft: number, s: number): void {
    let rows: number[] = []
    try { rows = JSON.parse(rep.dataset.rows ?? '[]') } catch { /* none */ }
    delete rep.dataset.pending
    const clone = document.createElement('table')
    clone.className = table.className
    clone.setAttribute('style', table.getAttribute('style') ?? '')
    const cg = table.querySelector('colgroup')
    if (cg) clone.appendChild(cg.cloneNode(true))
    const body = document.createElement('tbody')
    for (const tr of Array.from(table.tBodies[0]?.children ?? []).filter(r => !r.classList.contains('q-pbw')).slice(0, rows.length)) body.appendChild(tr.cloneNode(true))
    clone.appendChild(body)
    rep.appendChild(clone)
    clone.style.marginLeft = '0'
    clone.style.position = 'absolute'
    clone.style.left = `${(box.left - sectionLeft) / s}px`
    clone.style.width = `${box.width / s}px`
  }
}

const round = (n: number) => Math.round(n * 100) / 100

interface SectionEl { node: PMNode; pos: number; el: HTMLElement; blocks: SectionBlock[] }
/** A page plan; `sig` tells whether it looks different from the one shown, `state` creates its decorations. */
interface Built { sig: string; pages: PlannedPage[]; breaks: Map<string, { height: number; fill: number }>; state(): PaginationState }

// Content (headers, footers, notes) by value: equal JSON has the same number, computed once per object.
const contentIds = new WeakMap<object, number>()
const contentByJson = new Map<string, number>()
let contentSeq = 0
function contentKey(content: object | null | undefined): number {
  if (!content) return 0
  let id = contentIds.get(content)
  if (id === undefined) {
    const json = JSON.stringify(content)
    id = contentByJson.get(json)
    if (id === undefined) {
      if (contentByJson.size > 5000) contentByJson.clear()
      contentByJson.set(json, id = ++contentSeq)
    }
    contentIds.set(content, id)
  }
  return id
}
const pageTotals = new WeakMap<object, boolean>()
/** Does the content show the number of pages (NUMPAGES / SECTIONPAGES)? */
function showsPageTotals(content: object | null | undefined): boolean {
  if (!content) return false
  let yes = pageTotals.get(content)
  if (yes === undefined) { yes = /(NUM|SECTION)PAGES/i.test(JSON.stringify(content)); pageTotals.set(content, yes) }
  return yes
}
const nodeIds = new WeakMap<PMNode, number>()
let nodeSeq = 0
function nodeId(n: PMNode): number { let id = nodeIds.get(n); if (!id) nodeIds.set(n, id = ++nodeSeq); return id }

const positionedIn = new WeakMap<PMNode, boolean>()
/** Does the document have objects anchored to a page position? */
function hasPositioned(doc: PMNode): boolean {
  let yes = false
  doc.forEach(section => {
    let own = positionedIn.get(section)
    if (own === undefined) { own = false; section.forEach(block => { if (blockFacts(block).positioned.length) own = true }); positionedIn.set(section, own) }
    if (own) yes = true
  })
  return yes
}

function buildOverlay(items: { kind: 'num' | 'sep'; x: number; y: number; h: number; text?: string }[]): HTMLElement {
  const layer = document.createElement('div')
  layer.className = 'q-pbw q-overlay'
  layer.contentEditable = 'false'
  layer.dataset.h = '0'
  for (const it of items) {
    const e = document.createElement('div')
    if (it.kind === 'sep') {
      e.className = 'q-col-sep'
      Object.assign(e.style, { left: `${it.x}px`, top: `${it.y}px`, height: `${it.h}px` })
    } else {
      e.className = 'q-line-num'
      Object.assign(e.style, { left: `${it.x - 60}px`, top: `${it.y}px`, height: `${it.h}px` })
      e.textContent = it.text ?? ''
    }
    layer.appendChild(e)
  }
  return layer
}

function hash(s: string): string {
  let h1 = 0x811c9dc5, h2 = 0
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619); h2 = (h2 * 31 + c) | 0 }
  return `${(h1 >>> 0).toString(36)}${(h2 >>> 0).toString(36)}${s.length}`
}

export { noteLabel }
