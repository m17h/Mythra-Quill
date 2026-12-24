/**
 * Print-layout pagination (decoration approach).
 *
 * 1. After document/view changes (debounced, in rAF) the Paginator lays out tab stops, then measures the
 *    rendered blocks in "flow" coordinates: DOM positions at zoom 1 minus the space added by existing
 *    page-break widgets (each widget records its contribution in data-h / data-net), with column shifts
 *    switched off (class q-measuring), so measurements do not depend on the current breaks.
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
import { planPages, pageIndexOfPos, segmentOfPos, type PagePlan, type PlanBlock, type PlanCell, type PlanColumn, type PlanLine, type PlanNote, type PlanRow, type PlanSection, type PlanSegment, type PageGeometry, type PlannedBreak, type PlannedPage, type Variant } from './layout/plan'
import { isListPos, ListLayouts, measureListLines } from './layout/listLines'
import { resolveHeaderFooter, noteLabel, sectionColumns } from './layout/pure'
import { lineNumberLabels, type NumberLine } from './layout/lineNumbers'
import { layoutParagraphTabs } from './layout/tabs'
import { renderBlocks, layoutStaticTabs, type StaticContext } from './staticRender'
import { buildWidget, finishStaticContent, noteBody, notesSeparatorEl, type WidgetNote, type WidgetPage, type WidgetSpec } from './widgets'
import { formattingKey, effectiveAt } from './formatting'
import { viewOptions, viewOptionsKey } from './options'
import { emitLayout, onRelayoutRequest, requestRelayout } from './events'

const PX = 96 / 72
export const PAGE_GAP = 24

export interface ObjectPlacement { top: number; left: number; section: number; clip?: string }
export interface PaginationState { plan: PagePlan | null; decorations: DecorationSet; pages: PlannedPage[]; geometry: PageGeometry[]; segments: PlanSegment[]; placements: Map<number, ObjectPlacement> }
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
    paginatorInstances.forEach(p => p.schedule(0))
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
        return {
          ...value,
          decorations: value.decorations.map(tr.mapping, tr.doc),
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
  private verify = 0
  private measurer: HTMLElement
  private probe: HTMLElement | null = null
  private heightCache = new Map<string, number>()
  private tabCache = new WeakMap<HTMLElement, { node: PMNode; width: number }>()
  private offRelayout: () => void
  private resize: ResizeObserver | null = null
  private lastPage = -1
  private lastCount = -1
  private published = false
  private destroyed = false
  private secondary: boolean

  constructor(private view: EditorView) {
    this.secondary = isSecondary(view)
    paginatorInstances.add(this)
    this.measurer = document.createElement('div')
    this.measurer.className = 'q-editor q-measure'
    this.measurer.setAttribute('aria-hidden', 'true')
    document.body.appendChild(this.measurer)
    this.offRelayout = onRelayoutRequest(() => this.schedule(30))
    if (typeof ResizeObserver !== 'undefined') { this.resize = new ResizeObserver(() => this.schedule(60)); this.resize.observe(view.dom) }
    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts
    if (fonts) { void fonts.ready.then(() => { this.heightCache.clear(); this.schedule(0) }); fonts.addEventListener?.('loadingdone', this.onFonts) }
    this.schedule(0)
  }
  private onFonts = () => { this.heightCache.clear(); this.tabCache = new WeakMap(); this.schedule(30) }

  update(view: EditorView, prev: EditorState): void {
    this.view = view
    const st = view.state
    const docChanged = st.doc !== prev.doc
    const optsChanged = viewOptionsKey.getState(st) !== viewOptionsKey.getState(prev)
    const planChanged = paginationKey.getState(st) !== paginationKey.getState(prev) && !docChanged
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
      this.layoutTabs()
      if (this.secondary) { this.alignWidgets(); this.settle(); return }
      if (opts.mode !== 'print') {
        if (paginationKey.getState(state)?.plan) this.apply(EMPTY)
        this.lastSig = ''
        this.publish(true)
        this.settle()
        return
      }
      const built = this.paginate()
      if (!built) { this.settle(); return }
      if (built.sig !== this.lastSig || this.pagesMoved(built.state)) {
        this.lastSig = built.sig
        this.apply(built.state)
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

  /** Moving a large part of the text can leave every break the same but at another position, and changing a section's
   *  attributes (a header edit) drops its page widgets; mapping can't follow either. */
  private pagesMoved(next: PaginationState): boolean {
    const st = paginationKey.getState(this.view.state), now = st?.pages ?? []
    return now.length !== next.pages.length || next.pages.some((p, i) => p.startPos !== now[i].startPos)
      || st!.decorations.find().length !== next.decorations.find().length
  }

  private settle(): void {
    if (this.timer) return
    const w = stableWaiters; stableWaiters = []
    w.forEach(f => f())
  }

  private apply(next: PaginationState): void {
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

  // ---------------- tab stops ----------------
  private layoutTabs(): void {
    const view = this.view
    const s = this.scale()
    const defaultTab = docAttrs(view.state.doc).settings.defaultTabStop || 36
    const tabs = view.dom.querySelectorAll<HTMLElement>('.q-tab')
    const seen = new Set<HTMLElement>()
    for (const t of Array.from(tabs)) {
      if (t.closest('.q-pbw')) continue
      const p = t.closest('p') as HTMLElement | null
      if (!p || seen.has(p)) continue
      seen.add(p)
      let pos: number
      try { pos = view.posAtDOM(p, 0) - 1 } catch { continue }
      const node = view.state.doc.nodeAt(pos)
      if (!node || node.type.name !== 'paragraph') continue
      const rect = p.getBoundingClientRect()
      const cached = this.tabCache.get(p)
      if (cached && cached.node === node && Math.abs(cached.width - rect.width) < 0.5) continue
      const eff = effectiveAt(view.state, pos)
      const indentLeft = eff?.para.indentLeft ?? 0
      const origin = rect.left - indentLeft * PX * s
      layoutParagraphTabs(p, { stops: eff?.para.tabs ?? [], defaultTab, indentLeft, indentFirstLine: eff?.para.indentFirstLine ?? 0 }, origin, s)
      this.tabCache.set(p, { node, width: p.getBoundingClientRect().width })
    }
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

  private paginate(): { state: PaginationState; sig: string } | null {
    const view = this.view
    const root = view.dom
    root.classList.add('q-measuring')
    try { return this.paginateInner() } finally { root.classList.remove('q-measuring') }
  }

  private paginateInner(): { state: PaginationState; sig: string } | null {
    const view = this.view
    const state = view.state
    const doc = state.doc
    const s = this.scale()
    const attrs = docAttrs(doc)
    const settings = attrs.settings as typeof attrs.settings & { pageColor?: string | null; watermark?: WidgetSpec['watermark'] }
    const sectionAttrs = this.sectionAttrList()
    const notesInfo = formattingKey.getState(state)?.notes ?? new Map()
    const noteContent = new Map<string, WidgetNote>()
    const baseCtx = this.staticCtx()
    const sections: PlanSection[] = []
    const endnotes: WidgetNote[] = []
    const numberedParas: { si: number; pos: number; node: PMNode; lines: () => PlanLine[] }[] = []

    let si = 0
    let failed = false
    doc.forEach((section, secPos) => {
      if (failed || section.type.name !== 'section') return
      const a = sectionAttrs[si] ?? section.attrs as SectionAttrs
      const g = geometryOf(a)
      const contentW = g.width - g.marginLeft - g.marginRight
      const cols = columnsOf(a)
      const secEl = view.nodeDOM(secPos) as HTMLElement | null
      if (!secEl || !(secEl instanceof HTMLElement)) { failed = true; return }
      const secRect = secEl.getBoundingClientRect()
      const originY = secRect.top
      const blocks: PlanBlock[] = []
      let acc = 0
      let childIndex = 0
      let offset = secPos + 1
      const index = si
      const numbered = !!a.lineNumbers
      for (const child of Array.from(secEl.children) as HTMLElement[]) {
        if (child.classList.contains('q-pbw')) { acc += Number(child.dataset.h) || 0; continue }
        if (childIndex >= section.childCount) break
        const node = section.child(childIndex)
        const pos = offset
        const expected = view.nodeDOM(pos)
        if (expected !== child) continue // unexpected DOM (e.g. gap cursor); skip it
        childIndex++
        offset += node.nodeSize
        const r = child.getBoundingClientRect()
        const internal = Array.from(child.querySelectorAll<HTMLElement>('.q-pbw')).filter(w => w.parentElement?.closest('.q-pbw') == null)
        const internalH = internal.reduce((sum, w) => sum + (w.dataset.cell ? Number(w.dataset.net) || 0 : w.tagName === 'TR' ? w.getBoundingClientRect().height / s : Number(w.dataset.h) || 0), 0)
        const accBefore = acc
        const padSp = child.dataset.sp === 'pad'
        const top = (r.top - originY) / s - accBefore + (padSp ? Number(child.dataset.mt) || 0 : 0)
        const bottom = (r.bottom - originY) / s - accBefore - internalH - (padSp ? Number(child.dataset.mb) || 0 : 0)
        acc += internalH
        const kind: PlanBlock['kind'] = node.type.name === 'paragraph' ? 'paragraph' : node.type.name === 'table' ? 'table' : node.type.name === 'page_break' ? 'pageBreak' : node.type.name === 'toc' ? 'paragraph' : 'other'
        const block: PlanBlock = {
          pos, kind, top, bottom,
          marginTop: Number(child.dataset.mt) || 0, marginBottom: Number(child.dataset.mb) || 0,
          pageBreakBefore: child.dataset.pbb === '1', keepNext: child.dataset.keepNext === '1', keepLines: child.dataset.keepLines === '1', widowControl: child.dataset.noWidow !== '1'
        }
        if (node.type.name === 'toc') {
          block.widowControl = false
          let cached: PlanLine[] | null = null
          block.lines = () => cached ??= measureListLines(child, node, pos, s, top, bottom)
        } else if (kind === 'paragraph') {
          const cb = columnBreaksOf(node)
          let cached: PlanLine[] | null = null
          block.lines = () => {
            if (cached) return cached
            const ls = this.measureLines(child, pos, node, originY, accBefore, internal, s, top, bottom)
            if (cb.inner.length) for (const l of ls) if (cb.inner.some(o => pos + 1 + o === l.pos)) l.columnBreakBefore = true
            cached = ls
            return ls
          }
          if (cb.inner.length) block.hasColumnBreak = true
          if (cb.after) block.columnBreakAfter = true
          if (numbered) numberedParas.push({ si: index, pos, node, lines: block.lines })
        }
        if (kind === 'table') block.rows = () => this.measureRows(child, pos, node, originY, accBefore, s)
        // Footnote references.
        const refs = Array.from(child.querySelectorAll<HTMLElement>('sup.q-note-ref')).filter(e => !e.closest('.q-pbw'))
        if (refs.length) {
          const notes: PlanNote[] = []
          for (const ref of refs) {
            let rpos: number
            try { rpos = view.posAtDOM(ref, 0) } catch { continue }
            const n = doc.nodeAt(rpos)
            if (!n || n.type.name !== 'footnote' || n.attrs.kind === 'endnote') continue
            const info = notesInfo.get(rpos)
            const wn: WidgetNote = { id: n.attrs.id ?? `n${rpos}`, number: info?.number ?? 1, kind: 'footnote', content: (n.attrs.content ?? []) as BlockJSON[] }
            noteContent.set(wn.id, wn)
            const rr = ref.getBoundingClientRect()
            const above = internal.filter(w => widgetPos(view, w) <= rpos).reduce((sum, w) => sum + (w.dataset.cell ? 0 : Number(w.dataset.h) || 0), 0)
            const noteW = cols.length > 1 ? cols[0].width : contentW
            const height = this.measureHeight(`note|${wn.number}|${JSON.stringify(wn.content)}`, noteW, box => box.appendChild(noteBody(wn, baseCtx)))
            notes.push({ id: wn.id, y: (rr.bottom - originY) / s - accBefore - above + 2, height })
          }
          block.notes = notes
        }
        blocks.push(block)
      }
      if (!blocks.length) { failed = true; return }
      const hf = (kind: 'headers' | 'footers', variant: Variant) => {
        const { blocks: content } = resolveHeaderFooter(sectionAttrs, index, kind, variant)
        if (!content || !content.length) return 0
        return this.measureHeight(`${kind}|${JSON.stringify(content)}`, contentW, box => renderBlocks(box, content, baseCtx))
      }
      sections.push({
        pos: secPos, size: section.nodeSize, geometry: g, breakType: a.breakType ?? 'nextPage', titlePage: !!a.titlePage, pageNumberStart: a.pageNumberStart ?? null, blocks,
        headerHeight: v => hf('headers', v), footerHeight: v => hf('footers', v), noteSeparator: 14,
        ...(cols.length > 1 ? { columns: cols } : {}), vAlign: a.vAlign ?? 'top'
      })
      si++
    })
    if (failed || !sections.length) return null

    // Endnotes at the end of the document (split between notes across pages).
    doc.descendants((n, pos) => {
      if (n.type.name === 'footnote' && n.attrs.kind === 'endnote') endnotes.push({ id: n.attrs.id ?? `e${pos}`, number: notesInfo.get(pos)?.number ?? endnotes.length + 1, kind: 'endnote', content: (n.attrs.content ?? []) as BlockJSON[] })
      return !n.isLeaf
    })
    const lastSec = sections[sections.length - 1]
    if (endnotes.length) {
      const g = lastSec.geometry
      const w = g.width - g.marginLeft - g.marginRight
      const separator = this.measureHeight('endnotes-sep', w, box => box.appendChild(notesSeparatorEl(true)))
      lastSec.trailing = { separator, items: endnotes.map(n => ({ id: n.id, height: this.measureHeight(`endnote|${n.number}|${JSON.stringify(n.content)}`, w, box => box.appendChild(noteBody(n, baseCtx))) })) }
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

  private measureLines(p: HTMLElement, pos: number, node: PMNode, originY: number, accBefore: number, internal: HTMLElement[], s: number, blockTop: number, blockBottom: number): PlanLine[] {
    const view = this.view
    const rects: { top: number; bottom: number; left: number; text: Text | null; el: HTMLElement | null; index: number }[] = []
    const walk = (n: Node) => {
      for (let c = n.firstChild; c; c = c.nextSibling) {
        if (c.nodeType === 3) {
          const t = c as Text
          if (!t.data.length) continue
          const range = document.createRange()
          range.selectNodeContents(t)
          Array.from(range.getClientRects()).forEach((r, i) => { if (r.height > 0) rects.push({ top: r.top, bottom: r.bottom, left: r.left, text: t, el: null, index: i }) })
        } else if (c.nodeType === 1) {
          const e = c as HTMLElement
          if (e.classList.contains('q-pbw') || e.classList.contains('q-float-left') || e.classList.contains('q-float-right') || e.dataset.positioned) continue
          if (e.contentEditable === 'false' || e.tagName === 'IMG' || e.tagName === 'BR') {
            const r = e.getBoundingClientRect()
            if (r.height > 0 && !e.classList.contains('q-list-label')) rects.push({ top: r.top, bottom: r.bottom, left: r.left, text: null, el: e, index: 0 })
            else if (e.classList.contains('q-list-label') && r.height > 0) rects.push({ top: r.top, bottom: r.bottom, left: r.left, text: null, el: null, index: -1 })
          } else walk(e)
        }
      }
    }
    walk(p)
    if (!rects.length) return []
    // Group into lines in DOM order (vertical overlap).
    const groups: { top: number; bottom: number; first: typeof rects[number] }[] = []
    for (const r of rects) {
      const g = groups[groups.length - 1]
      if (g && r.top < g.bottom - 1 && r.bottom > g.top + 1) { g.top = Math.min(g.top, r.top); g.bottom = Math.max(g.bottom, r.bottom); if (g.first.index < 0 && r.index >= 0) g.first = r }
      else groups.push({ top: r.top, bottom: r.bottom, first: r })
    }
    // Widgets are matched to lines by DOM order (geometry is unreliable for widgets with a negative net
    // height, which pull later content up past them).
    const wInfo = internal.map(w => ({ el: w, h: Number(w.dataset.h) || 0 }))
    const offs = groups.map(g => {
      const n = g.first.text ?? g.first.el
      if (!n || !wInfo.length) return 0
      return wInfo.reduce((sum, w) => sum + (w.el.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING ? w.h : 0), 0)
    })
    const flow = (y: number, off: number) => (y - originY) / s - accBefore - off
    const end = pos + node.nodeSize - 1
    const lines: PlanLine[] = []
    for (let i = 0; i < groups.length; i++) {
      const g = groups[i]
      const top = i === 0 ? blockTop : (flow(groups[i - 1].bottom, offs[i - 1]) + flow(g.top, offs[i])) / 2
      const bottom = i === groups.length - 1 ? blockBottom : (flow(g.bottom, offs[i]) + flow(groups[i + 1].top, offs[i + 1])) / 2
      if (i === 0) { lines.push({ top, bottom, pos: pos + 1 }); continue }
      // The document position of a line start is resolved lazily: the planner only needs it for the lines
      // it breaks before (binary-searching every line of every split paragraph is the main cost).
      let cached: number | null = null
      const prev = lines[lines.length - 1]
      const resolve = (): number => {
        if (cached !== null) return cached
        const f = g.first
        let lp: number | null = null
        try {
          if (f.text) lp = view.posAtDOM(f.text, lineStartOffset(f.text, f.index, g.top))
          else if (f.el) lp = view.posAtDOM(f.el, 0)
        } catch { lp = null }
        if (lp === null || lp <= pos || lp >= end) { const hit = view.posAtCoords({ left: f.left + 1, top: (g.top + g.bottom) / 2 }); lp = hit?.pos ?? null }
        const floor = prev.pos + 1
        cached = lp === null || lp < floor ? Math.min(end - 1, floor) : Math.min(lp, end - 1)
        return cached
      }
      const line = { top, bottom } as PlanLine
      Object.defineProperty(line, 'pos', { get: resolve, set: (v: number) => { cached = v }, enumerable: true, configurable: true })
      lines.push(line)
    }
    return lines
  }

  private measureRows(wrapper: HTMLElement, pos: number, table: PMNode, originY: number, accBefore: number, s: number): PlanRow[] {
    const tbody = wrapper.querySelector('tbody')
    if (!tbody) return []
    const rows: PlanRow[] = []
    let acc = 0
    let ri = 0
    let off = pos + 1
    for (const tr of Array.from(tbody.children) as HTMLElement[]) {
      if (tr.classList.contains('q-pbw')) { acc += tr.getBoundingClientRect().height / s; continue }
      if (ri >= table.childCount) break
      const row = table.child(ri)
      const r = tr.getBoundingClientRect()
      const inCell = Array.from(tr.querySelectorAll<HTMLElement>('.q-pbw[data-cell]'))
      const net = inCell.reduce((sum, w) => sum + (Number(w.dataset.net) || 0), 0)
      const rowPos = off
      const rowAcc = accBefore + acc
      rows.push({
        top: (r.top - originY) / s - rowAcc, bottom: (r.bottom - originY) / s - rowAcc - net, pos: rowPos, header: !!row.attrs.header, cantSplit: !!row.attrs.cantSplit,
        cells: () => this.measureCells(tr, row, rowPos, originY, rowAcc, s)
      })
      acc += net
      off += row.nodeSize
      ri++
    }
    return rows
  }

  /** Line boxes of each cell of a table row (flow coordinates, in-cell widgets removed). */
  private measureCells(tr: HTMLElement, row: PMNode, rowPos: number, originY: number, rowAcc: number, s: number): PlanCell[] {
    const view = this.view
    const out: PlanCell[] = []
    let cellPos = rowPos + 1
    row.forEach(cellNode => {
      const td = view.nodeDOM(cellPos) as HTMLElement | null
      const thisPos = cellPos
      cellPos += cellNode.nodeSize
      if (!td || td.parentElement !== tr) return
      const widgets = Array.from(td.querySelectorAll<HTMLElement>('.q-pbw[data-cell]')).filter(w => w.closest('td') === td)
      const wInfo = widgets.map(w => ({ bottom: w.getBoundingClientRect().bottom, h: Number(w.dataset.h) || 0, el: w }))
      const flow = (y: number) => (y - originY) / s - rowAcc - wInfo.filter(w => w.bottom <= y + 1).reduce((sum, w) => sum + w.h, 0)
      const lines: PlanLine[] = []
      let bottom = 0
      let off = thisPos + 1
      let ci = 0
      for (const child of Array.from(td.children) as HTMLElement[]) {
        if (child.classList.contains('q-pbw')) continue
        if (ci >= cellNode.childCount) break
        const node = cellNode.child(ci)
        const pos = off
        if (view.nodeDOM(pos) !== child) continue
        ci++
        off += node.nodeSize
        const r = child.getBoundingClientRect()
        const mt = Number(child.dataset.mt) || 0, mb = Number(child.dataset.mb) || 0
        const pad = child.dataset.sp === 'pad'
        const elTop = flow(r.top)
        const inner = wInfo.filter(w => child.contains(w.el)).map(w => w.el)
        const innerH = inner.reduce((sum, w) => sum + (Number(w.dataset.h) || 0), 0)
        const top = elTop + (pad ? mt : 0)
        const bot = (r.bottom - originY) / s - rowAcc - wInfo.filter(w => !child.contains(w.el) && w.bottom <= r.top + 1).reduce((sum, w) => sum + w.h, 0) - innerH - (pad ? mb : 0)
        const cut = elTop - (pad ? 0 : mt)
        if (node.type.name === 'paragraph') {
          const accHere = rowAcc + wInfo.filter(w => !child.contains(w.el) && w.bottom <= r.top + 1).reduce((sum, w) => sum + w.h, 0)
          const ls = this.measureLines(child, pos, node, originY, accHere, inner, s, top, bot)
          ls.forEach((l, i) => lines.push(i === 0 ? { top: l.top, bottom: l.bottom, pos, cut } : l))
          if (!ls.length) lines.push({ top, bottom: bot, pos, cut })
        } else lines.push({ top, bottom: bot, pos, cut })
        bottom = Math.max(bottom, bot + mb + (pad ? 0 : 0))
      }
      const padBottom = parseFloat(getComputedStyle(td).paddingBottom) || 0
      out.push({ lines, bottom: bottom + padBottom })
    })
    return out
  }

  private buildDecorations(plan: PagePlan, sections: PlanSection[], sectionAttrs: SectionAttrs[], notes: Map<string, WidgetNote>, endnotes: WidgetNote[], pageColor: string | null, watermark: WidgetSpec['watermark'], numberLines: Map<number, NumberLine[]>): { state: PaginationState; sig: string } {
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
    const decos: Decoration[] = []
    const sigParts: string[] = []
    const lastSection = sections.length - 1
    const segs = plan.segments
    // Relative shift of the block containing a position (multi-column regions), for counter-shifting widgets.
    const lists = new ListLayouts()
    const blockShiftAt = (pos: number): { x: number; y: number } => {
      if (isListPos(pos)) {
        const at = Math.floor(pos), seg = sections[doc.resolve(at).index(0)]?.columns ? segmentOfPos(segs, at) : null
        return { x: seg?.shiftX ?? 0, y: seg?.shiftY ?? 0 }
      }
      const $p = doc.resolve(Math.min(pos, doc.content.size))
      if ($p.depth < 2) return { x: 0, y: 0 }
      const blockPos = $p.before(2)
      const sec = sections[$p.index(0)]
      if (!sec?.columns) return { x: 0, y: 0 }
      const seg = segmentOfPos(segs, blockPos)
      return seg ? { x: seg.shiftX, y: seg.shiftY } : { x: 0, y: 0 }
    }
    const pageKey = (w: WidgetPage | null, side: 'before' | 'after') => !w ? '' : side === 'before'
      ? `${w.page.number}${w.page.variant}${w.page.notesHeight.toFixed(1)}${w.page.bottomZone.toFixed(1)}${w.notes.map(n => n.id + n.number + JSON.stringify(n.content)).join('')}${JSON.stringify(w.page.noteAreas ?? null)}${JSON.stringify(w.footer)}${w.endnotes.map(n => n.id).join(',')}`
      : `${w.page.number}${w.page.variant}${w.page.topZone.toFixed(1)}${JSON.stringify(w.header)}${numPages}${w.borders ? JSON.stringify([w.borders, w.geom, !!w.footer]) : ''}`
    // Widgets inside a block (line/row) that pull later content up (negative fill, multi-column pages): a block's
    // box cannot have a negative height, so the widget keeps its drawn height in the flow, is moved up with a
    // relative offset, later lines/rows of the block get the same offset and a zero-height widget after the
    // block applies the pull to everything that follows.
    const deferred = new Map<number, { pos: number; fill: number }[]>()
    const blockOf = (pos: number): { pos: number; end: number } | null => { if (isListPos(pos)) return { pos: Math.floor(pos), end: Math.floor(pos) + 1 }; const $p = doc.resolve(pos); if ($p.depth < 2) return null; const bp = $p.before(2); return { pos: bp, end: bp + doc.nodeAt(bp)!.nodeSize } }
    for (const b of plan.breaks) {
      if ((b.kind === 'line' || b.kind === 'row') && b.fill < -0.5 && sections[b.section]?.columns) {
        const blk = blockOf(b.pos)
        if (blk) { const l = deferred.get(blk.pos) ?? []; l.push({ pos: b.pos, fill: Math.round(b.fill) }); deferred.set(blk.pos, l) }
      }
    }
    const deferredFill = (blockPos: number, pos: number) => (deferred.get(blockPos) ?? []).reduce((sum, d) => sum + (d.pos <= pos ? d.fill : 0), 0)
    for (const b of plan.breaks) {
      if (b.kind === 'sectionEnd' && b.pageBefore === null && Math.abs(b.height) < 0.01) continue
      if (b.kind === 'sectionStart' && b.pageAfter === null) continue
      if (b.kind === 'vspace') {
        const key = `v|${b.height.toFixed(1)}`
        sigParts.push(key)
        const h = b.height
        decos.push(Decoration.widget(b.pos, () => { const d = document.createElement('div'); d.className = 'q-pbw q-vspace'; d.contentEditable = 'false'; d.dataset.h = String(h); d.style.height = `${h}px`; return d }, { side: -1, key: hash(key), ignoreSelection: true, marks: [] }))
        continue
      }
      const before = wp(b.pageBefore !== null ? plan.pages[b.pageBefore] : null)
      const after = wp(b.pageAfter !== null ? plan.pages[b.pageAfter] : null)
      const blanks = b.blankPages.map(i => wp(plan.pages[i])!).filter(Boolean)
      const trailing = (b.trailingPages ?? []).map(i => wp(plan.pages[i])!).filter(Boolean)
      const isLastEnd = b.kind === 'sectionEnd' && b.section === lastSection
      const nextSec = sectionAttrs[b.section + 1]
      const sectionLabel = b.kind === 'sectionEnd' && nextSec ? `Section Break (${({ nextPage: 'Next Page', continuous: 'Continuous', evenPage: 'Even Page', oddPage: 'Odd Page' } as Record<string, string>)[nextSec.breakType] ?? 'Next Page'})` : null
      const placements: { brk: PlannedBreak; primary: boolean; net: number }[] = b.kind === 'cell' && b.cells
        ? b.cells.map(c => ({ brk: { ...b, pos: c.pos, fill: c.fill, height: c.height }, primary: c.primary, net: c.primary ? b.height : 0 }))
        : [{ brk: b, primary: true, net: 0 }]
      for (const pl of placements) {
        const brk = pl.brk
        const spec: WidgetSpec = { brk, before, after, blanks, trailing, gap: PAGE_GAP, pageColor, watermark, endnotesFirst: isLastEnd || (before?.endnotes.length ?? 0) > 0, columns: 1, showMarks: opts.showMarks, sectionLabel, blankSpacer: !pl.primary }
        let tag: 'div' | 'span' | 'tr' = 'div'
        const inList = isListPos(brk.pos)
        const $pos = doc.resolve(Math.floor(brk.pos))
        if (b.kind === 'line') tag = inList ? 'div' : 'span'
        else if (b.kind === 'row') {
          tag = 'tr'
          const table = $pos.parent
          if (table.type.name !== 'table') tag = 'div'
          else { try { spec.columns = TableMap.get(table).width } catch { spec.columns = 1 } }
        } else if (b.kind === 'cell') {
          tag = $pos.parent.type.name === 'paragraph' ? 'span' : 'div'
          spec.cell = { net: pl.net }
        }
        if (tag === 'span') {
          const para = $pos.parent
          if (para.type.name === 'paragraph') {
            const eff = effectiveAt(this.view.state, $pos.before())
            // Inline-block variant keeps the line before the break justified; it cannot carry a negative net
            // height (multi-column pages pulling stacked columns back), so those use the block variant.
            if (eff?.para.align === 'justify' && brk.height > 0 && !(blockShiftAt(brk.pos).x || blockShiftAt(brk.pos).y)) spec.inline = true
          }
        }
        if (b.kind === 'line' || b.kind === 'row') {
          const sh = blockShiftAt(brk.pos)
          if (Math.abs(sh.x) > 0.01 || Math.abs(sh.y) > 0.01) spec.counter = { x: -Math.round(sh.x), y: -Math.round(sh.y) }
          const blk = blockOf(brk.pos)
          if (blk && deferred.get(blk.pos)?.some(d => d.pos === brk.pos)) spec.deferPull = Math.round(brk.fill)
          // Earlier pulls in the same block are only applied after it, so later widgets carry them too.
          const earlier = blk ? deferredFill(blk.pos, brk.pos) - (spec.deferPull ?? 0) : 0
          if (earlier) spec.counter = { x: spec.counter?.x ?? 0, y: (spec.counter?.y ?? 0) + earlier }
        }
        const key = [b.kind, Math.round(brk.height * 10), Math.round(brk.fill * 10), b.pageBefore, b.pageAfter, b.blankPages.join(','), b.gapAfter, Math.round((b.vOffset ?? 0) * 10),
          pageKey(before, 'before'), pageKey(after, 'after'), trailing.map(t => pageKey(t, 'before') + pageKey(t, 'after')).join(';'), b.trailingOffset ?? '',
          before?.ctx.numPages, b.repeatHeader ? JSON.stringify(b.repeatHeader) : '', pageColor, JSON.stringify(watermark), isLastEnd ? JSON.stringify(endnotes.map(n => n.content)) : '', opts.showMarks && sectionLabel ? sectionLabel : '', tag, spec.columns,
          spec.inline ? 'i' : '', spec.counter ? `${spec.counter.x},${spec.counter.y}` : '', pl.primary ? 'p' : 's', pl.net, spec.deferPull ?? ''].join('|')
        sigParts.push(key)
        if (inList) { lists.addBreak($pos.nodeAfter!, brk.pos, String(hash(key)), () => buildWidget(spec, tag)); continue }
        const side = b.kind === 'sectionEnd' ? 1 : -1
        decos.push(Decoration.widget(brk.pos, () => buildWidget(spec, tag), { side, key: hash(key), ignoreSelection: true, marks: [], stopEvent: () => false }))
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
        section.forEach(block => {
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
            decos.push(Decoration.node(bpos, bend, { style: styles.join(';'), ...(seg.shiftX || seg.shiftY ? { 'data-shift': '1' } : {}) }))
            sigParts.push(`s${bpos}:${styles.join(';')}`)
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
              if (to > r.startPos) decos.push(Decoration.inline(r.startPos, to, { style, 'data-shift': '1' }))
            } else if (block.type.name === 'table') {
              let rp = bpos + 1
              block.forEach(row => { if (rp >= r.startPos && rp < to) decos.push(Decoration.node(rp, rp + row.nodeSize, { style, 'data-shift': '1' })); rp += row.nodeSize })
            }
            sigParts.push(`i${r.startPos}-${to}:${style}`)
          }
          const pull = deferredFill(bpos, bend)
          if (pull) {
            const key = `pull|${pull}`
            sigParts.push(`${key}@${bend}`)
            decos.push(Decoration.widget(bend, () => { const d = document.createElement('div'); d.className = 'q-pbw q-pull'; d.contentEditable = 'false'; d.dataset.h = String(pull); d.style.marginTop = `${pull}px`; d.style.height = '0'; return d }, { side: -1, key: hash(key), ignoreSelection: true, marks: [] }))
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
        decos.push(Decoration.widget(secPos + 1, () => buildOverlay(overlay), { side: -2, key: hash(key), ignoreSelection: true, marks: [] }))
      }
    })

    // Positioned (absolutely anchored) floating objects: target placement in section coordinates.
    const placements = new Map<number, ObjectPlacement>()
    doc.descendants((n, pos) => {
      if ((n.type.name === 'image' || n.type.name === 'shape') && n.attrs.position && n.attrs.wrap !== 'inline' && n.attrs.wrap !== 'topBottom') {
        const place = this.placeObject(n, pos, plan, sections, sectionAttrs)
        if (place) { placements.set(pos, place); sigParts.push(`p${pos}:${round(place.top)},${round(place.left)}`) }
        return false
      }
      return true
    })

    // Live field results and TOC page numbers.
    const pagesArr = plan.pages
    const pageOf = (pos: number) => { const i = pageIndexOfPos(pagesArr, pos); return i === null ? null : pagesArr[i] }
    let tocTargets: Map<string, number> | null = null
    doc.descendants((n, pos) => {
      if (n.type.name === 'field') {
        const t = String(n.attrs.fieldType).toUpperCase()
        if (t === 'PAGE' || t === 'NUMPAGES' || t === 'SECTIONPAGES') {
          const p = pageOf(pos)
          const fieldContext = { page: p?.number ?? 1, numPages, sectionPages: p ? sectionPages.get(p.section) ?? 1 : 1, pageLabel: p ? pageLabel(p) : '1' }
          decos.push(Decoration.node(pos, pos + 1, {}, { fieldContext }))
          sigParts.push(`f${pos}:${JSON.stringify(fieldContext)}`)
        }
        return false
      }
      if (n.type.name === 'toc') {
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
        decos.push(Decoration.node(pos, pos + n.nodeSize, {}, { tocPages, listLayout: lists.get(pos) }))
        sigParts.push(`t${pos}:${JSON.stringify(tocPages)}`)
        return false
      }
      return !n.isLeaf
    })
    const state: PaginationState = { plan, decorations: DecorationSet.create(doc, decos), pages: plan.pages, geometry: sections.map(sec => sec.geometry), segments: segs, placements }
    return { state, sig: sigParts.join('\n') }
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
    const s = this.scale()
    const widgets = this.view.dom.querySelectorAll<HTMLElement>('.q-pbw-inner')
    const secLeft = new Map<Element, number>()
    for (const inner of Array.from(widgets)) {
      const sec = inner.closest('section')
      const host = inner.parentElement
      if (!sec || !host) continue
      let sl = secLeft.get(sec)
      if (sl === undefined) { sl = sec.getBoundingClientRect().left; secLeft.set(sec, sl) }
      const want = (sl - host.getBoundingClientRect().left) / s
      const cur = parseFloat(inner.style.left || 'NaN')
      if (!(Math.abs(cur - want) < 0.5)) inner.style.left = `${want}px`
      const rep = inner.querySelector<HTMLElement>('.q-repeat-header[data-pending]')
      if (rep) this.fillRepeatHeader(rep, sl, s)
    }
    finishStaticContent(this.view.dom, s)
    this.placeObjects(s)
  }

  /** Move anchored objects to their planned page position (absolute) or float them there (wrapping). */
  private placeObjects(s: number): void {
    if (viewOptions(this.view.state).mode !== 'print') {
      for (const el of Array.from(this.view.dom.querySelectorAll<HTMLElement>('.q-object[data-positioned]'))) { el.style.position = ''; el.style.left = ''; el.style.top = ''; el.style.marginTop = ''; el.style.marginLeft = '' }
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

  private fillRepeatHeader(rep: HTMLElement, sectionLeft: number, s: number): void {
    const tablePos = Number(rep.dataset.tablePos)
    let rows: number[] = []
    try { rows = JSON.parse(rep.dataset.rows ?? '[]') } catch { /* none */ }
    const wrapper = this.view.nodeDOM(tablePos) as HTMLElement | null
    const table = wrapper?.querySelector('table')
    if (!table) return
    delete rep.dataset.pending
    const clone = document.createElement('table')
    clone.className = table.className
    clone.setAttribute('style', table.getAttribute('style') ?? '')
    const cg = table.querySelector('colgroup')
    if (cg) clone.appendChild(cg.cloneNode(true))
    const body = document.createElement('tbody')
    for (const rp of rows) { const tr = this.view.nodeDOM(rp) as HTMLElement | null; if (tr) body.appendChild(tr.cloneNode(true)) }
    clone.appendChild(body)
    rep.appendChild(clone)
    const tr = table.getBoundingClientRect()
    clone.style.marginLeft = '0'
    clone.style.position = 'absolute'
    clone.style.left = `${(tr.left - sectionLeft) / s}px`
    clone.style.width = `${tr.width / s}px`
  }
}

const round = (n: number) => Math.round(n * 100) / 100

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

/** Character offset in `text` where its `index`-th line fragment starts (binary search on client rects). */
function lineStartOffset(text: Text, index: number, lineTop: number): number {
  if (index <= 0) return 0
  const range = document.createRange()
  let lo = 0, hi = text.length - 1, ans = text.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    range.setStart(text, mid); range.setEnd(text, Math.min(text.length, mid + 1))
    const r = range.getClientRects()[0] ?? range.getBoundingClientRect()
    if (r.top >= lineTop - 1 && r.height > 0) { ans = mid; hi = mid - 1 } else lo = mid + 1
  }
  return ans
}

export { noteLabel }

/** Document position of a widget element (live, so widgets kept across mapped decorations stay correct). */
function widgetPos(view: EditorView, w: HTMLElement): number {
  try { return view.posAtDOM(w, 0) } catch { return Number(w.dataset.pos) || 0 }
}
