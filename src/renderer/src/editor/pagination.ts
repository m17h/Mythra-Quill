/**
 * Print-layout pagination (decoration approach).
 *
 * 1. After document/view changes (debounced, in rAF) the Paginator lays out tab stops, then measures the
 *    rendered blocks in "flow" coordinates: DOM positions at zoom 1 minus the space added by existing
 *    page-break widgets (each widget records its contribution in data-h), so measurements do not depend on
 *    the current breaks.
 * 2. `planPages` (pure, layout/plan.ts) decides breaks between blocks, inside paragraphs (line boundaries
 *    found from client rects) and between table rows, honouring keepNext/keepLines/widow control,
 *    pageBreakBefore, page_break nodes, section break types and footnote space.
 * 3. Widgets are rendered as decorations: each shows the previous page's footnotes + footer, a grey gap,
 *    and the next page's header (+ repeated table header rows). Fields/TOC get node decorations with live
 *    page numbers. The plan is applied with a meta transaction (not undoable) only when it changed.
 * Headers/footers/footnotes are measured in an off-screen measurer and cached by content + width.
 */
import { Plugin, PluginKey, type EditorState, type Transaction } from 'prosemirror-state'
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view'
import { TableMap } from 'prosemirror-tables'
import type { Node as PMNode } from 'prosemirror-model'
import { docAttrs } from '@core/model/document'
import { formatNumber } from '@core/model/numbering'
import type { BlockJSON, SectionAttrs } from '@core/model/schema'
import { planPages, pageIndexOfPos, type PagePlan, type PlanBlock, type PlanLine, type PlanNote, type PlanRow, type PlanSection, type PageGeometry, type PlannedPage, type Variant } from './layout/plan'
import { resolveHeaderFooter, noteLabel } from './layout/pure'
import { layoutParagraphTabs } from './layout/tabs'
import { renderBlocks, layoutStaticTabs, type StaticContext } from './staticRender'
import { buildWidget, finishStaticContent, noteBody, type WidgetNote, type WidgetPage, type WidgetSpec } from './widgets'
import { formattingKey, effectiveAt } from './formatting'
import { viewOptions, viewOptionsKey } from './options'
import { emitLayout, onRelayoutRequest } from './events'

const PX = 96 / 72
export const PAGE_GAP = 24

export interface PaginationState { plan: PagePlan | null; decorations: DecorationSet; pages: PlannedPage[]; geometry: PageGeometry[] }
export const paginationKey = new PluginKey<PaginationState>('quill:pagination')
const EMPTY: PaginationState = { plan: null, decorations: DecorationSet.empty, pages: [], geometry: [] }

export interface PublishedLayout { pageCount: number; pageOfPos(pos: number): number | null; currentPage: number }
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
          pages: value.pages.map(p => ({ ...p, startPos: tr.mapping.map(p.startPos, -1) }))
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

/** Page (0-based physical index) info at a position, from the current plan. */
export function pageAt(state: EditorState, pos: number): PlannedPage | null {
  const st = paginationKey.getState(state)
  if (!st?.pages.length) return null
  const i = pageIndexOfPos(st.pages, pos)
  return i === null ? null : st.pages[i]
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

  constructor(private view: EditorView) {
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
    if (docChanged || optsChanged) { this.verify = 0; this.schedule(docChanged ? 120 : 0) }
    else if (planChanged && this.verify < 2) { this.verify++; this.schedule(30) }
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
    try { this.runInner() } finally { (window as unknown as { __quillPaginationMs?: number }).__quillPaginationMs = performance.now() - t0 }
  }

  private runInner(): void {
    const state = this.view.state
    const opts = viewOptions(state)
    try {
      this.layoutTabs()
      if (opts.mode !== 'print') {
        if (paginationKey.getState(state)?.plan) this.apply(EMPTY)
        this.lastSig = ''
        this.publish(true)
        this.settle()
        return
      }
      const built = this.paginate()
      if (!built) { this.settle(); return }
      if (built.sig !== this.lastSig) {
        this.lastSig = built.sig
        this.apply(built.state)
        emitLayout()
      }
      this.publish(true)
      this.settle()
    } catch (err) {
      console.error('Pagination failed', err)
      this.settle()
    }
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
    if (!publisher) return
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
    publisher({
      pageCount: count,
      pageOfPos: (pos: number) => { const p = paginationKey.getState(this.view.state)?.pages ?? []; if (!p.length) return 1; const i = pageIndexOfPos(p, pos); return i === null ? null : i + 1 },
      currentPage: current
    })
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

  private paginate(): { state: PaginationState; sig: string } | null {
    const view = this.view
    const state = view.state
    const doc = state.doc
    const s = this.scale()
    const attrs = docAttrs(doc)
    const settings = attrs.settings as typeof attrs.settings & { pageColor?: string | null; watermark?: WidgetSpec['watermark'] }
    const sectionAttrs: SectionAttrs[] = []
    doc.forEach(n => { if (n.type.name === 'section') sectionAttrs.push(n.attrs as SectionAttrs) })
    const notesInfo = formattingKey.getState(state)?.notes ?? new Map()
    const noteContent = new Map<string, WidgetNote>()
    const baseCtx = this.staticCtx()
    const sections: PlanSection[] = []
    const endnotes: WidgetNote[] = []

    let si = 0
    let failed = false
    doc.forEach((section, secPos) => {
      if (failed || section.type.name !== 'section') return
      const a = section.attrs as SectionAttrs
      const g = geometryOf(a)
      const contentW = g.width - g.marginLeft - g.marginRight
      const secEl = view.nodeDOM(secPos) as HTMLElement | null
      if (!secEl || !(secEl instanceof HTMLElement)) { failed = true; return }
      const secRect = secEl.getBoundingClientRect()
      const originY = secRect.top
      const blocks: PlanBlock[] = []
      let acc = 0
      let childIndex = 0
      let offset = secPos + 1
      const index = si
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
        const internalH = internal.reduce((sum, w) => sum + (w.tagName === 'TR' ? w.getBoundingClientRect().height / s : Number(w.dataset.h) || 0), 0)
        const accBefore = acc
        const padSp = child.dataset.sp === "pad"
        const top = (r.top - originY) / s - accBefore + (padSp ? Number(child.dataset.mt) || 0 : 0)
        const bottom = (r.bottom - originY) / s - accBefore - internalH - (padSp ? Number(child.dataset.mb) || 0 : 0)
        acc += internalH
        const kind: PlanBlock['kind'] = node.type.name === 'paragraph' ? 'paragraph' : node.type.name === 'table' ? 'table' : node.type.name === 'page_break' ? 'pageBreak' : 'other'
        const block: PlanBlock = {
          pos, kind, top, bottom,
          marginTop: Number(child.dataset.mt) || 0, marginBottom: Number(child.dataset.mb) || 0,
          pageBreakBefore: child.dataset.pbb === '1', keepNext: child.dataset.keepNext === '1', keepLines: child.dataset.keepLines === '1', widowControl: child.dataset.noWidow !== '1'
        }
        if (kind === 'paragraph') block.lines = () => this.measureLines(child, pos, node, originY, accBefore, internal, s, top, bottom)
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
            const above = internal.filter(w => w.getBoundingClientRect().bottom <= rr.top + 1).reduce((sum, w) => sum + (Number(w.dataset.h) || 0), 0)
            const height = this.measureHeight(`note|${wn.number}|${JSON.stringify(wn.content)}`, contentW, box => box.appendChild(noteBody(wn, baseCtx)))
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
        headerHeight: v => hf('headers', v), footerHeight: v => hf('footers', v), noteSeparator: 14
      })
      si++
    })
    if (failed || !sections.length) return null

    // Endnotes at the end of the document.
    doc.descendants((n, pos) => {
      if (n.type.name === 'footnote' && n.attrs.kind === 'endnote') endnotes.push({ id: n.attrs.id ?? `e${pos}`, number: notesInfo.get(pos)?.number ?? endnotes.length + 1, kind: 'endnote', content: (n.attrs.content ?? []) as BlockJSON[] })
      return !n.isLeaf
    })
    const lastSec = sections[sections.length - 1]
    if (endnotes.length) {
      const g = lastSec.geometry
      const w = g.width - g.marginLeft - g.marginRight
      lastSec.trailingHeight = this.measureHeight(`endnotes|${JSON.stringify(endnotes)}`, w, box => { box.appendChild(Object.assign(document.createElement('div'), { className: 'q-notes-sep' })); for (const n of endnotes) box.appendChild(noteBody(n, baseCtx)) }) + 12
    }

    const plan = planPages({ sections, evenAndOddHeaders: !!attrs.settings.evenAndOddHeaders, gap: PAGE_GAP })
    return this.buildDecorations(plan, sections, sectionAttrs, noteContent, endnotes, settings.pageColor ?? null, settings.watermark ?? null)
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
          if (e.classList.contains('q-pbw') || e.classList.contains('q-float-left') || e.classList.contains('q-float-right')) continue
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
    const wInfo = internal.map(w => ({ bottom: w.getBoundingClientRect().bottom, h: Number(w.dataset.h) || 0 }))
    const flow = (y: number) => (y - originY) / s - accBefore - wInfo.filter(w => w.bottom <= y + 1).reduce((sum, w) => sum + w.h, 0)
    const lines: PlanLine[] = []
    for (let i = 0; i < groups.length; i++) {
      const g = groups[i]
      const top = i === 0 ? blockTop : (flow(groups[i - 1].bottom) + flow(g.top)) / 2
      const bottom = i === groups.length - 1 ? blockBottom : (flow(g.bottom) + flow(groups[i + 1].top)) / 2
      let lpos: number | null = null
      if (i === 0) lpos = pos + 1
      else {
        const f = g.first
        try {
          if (f.text) lpos = view.posAtDOM(f.text, lineStartOffset(f.text, f.index, g.top))
          else if (f.el) lpos = view.posAtDOM(f.el, 0)
        } catch { lpos = null }
        if (lpos === null) { const hit = view.posAtCoords({ left: f.left + 1, top: (g.top + g.bottom) / 2 }); lpos = hit?.pos ?? null }
      }
      if (lpos === null || lpos <= pos || lpos >= pos + node.nodeSize - 1) { if (lines.length) lines[lines.length - 1].bottom = bottom; continue }
      if (lines.length && lpos <= lines[lines.length - 1].pos) { lines[lines.length - 1].bottom = bottom; continue }
      lines.push({ top, bottom, pos: lpos })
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
      rows.push({ top: (r.top - originY) / s - accBefore - acc, bottom: (r.bottom - originY) / s - accBefore - acc, pos: off, header: !!row.attrs.header })
      off += row.nodeSize
      ri++
    }
    return rows
  }

  private buildDecorations(plan: PagePlan, sections: PlanSection[], sectionAttrs: SectionAttrs[], notes: Map<string, WidgetNote>, endnotes: WidgetNote[], pageColor: string | null, watermark: WidgetSpec['watermark']): { state: PaginationState; sig: string } {
    const doc = this.view.state.doc
    const opts = viewOptions(this.view.state)
    const numPages = plan.pages.length
    const sectionPages = new Map<number, number>()
    for (const p of plan.pages) if (!p.blank) sectionPages.set(p.section, (sectionPages.get(p.section) ?? 0) + 1)
    const pageLabel = (p: PlannedPage) => formatNumber(p.number, sectionAttrs[p.section]?.pageNumberFormat ?? 'decimal') || String(p.number)
    const wp = (p: PlannedPage | null): WidgetPage | null => {
      if (!p) return null
      const a = sectionAttrs[p.section]
      const header = resolveHeaderFooter(sectionAttrs, p.section, 'headers', p.variant)
      const footer = resolveHeaderFooter(sectionAttrs, p.section, 'footers', p.variant)
      return {
        page: p, geom: sections[p.section].geometry, header: p.blank ? null : header.blocks, footer: p.blank ? null : footer.blocks, headerSource: header.source, footerSource: footer.source,
        sectionId: String(a?.id ?? ''), notes: p.notes.map(id => notes.get(id)!).filter(Boolean),
        ctx: this.staticCtx({ page: p.number, numPages, sectionPages: sectionPages.get(p.section) ?? 1, pageLabel: pageLabel(p) } as Partial<StaticContext>)
      }
    }
    const decos: Decoration[] = []
    const sigParts: string[] = []
    const lastSection = sections.length - 1
    for (const b of plan.breaks) {
      if (b.kind === 'sectionEnd' && b.pageBefore === null && b.height === 0) continue
      if (b.kind === 'sectionStart' && b.pageAfter === null) continue
      const before = wp(b.pageBefore !== null ? plan.pages[b.pageBefore] : null)
      const after = wp(b.pageAfter !== null ? plan.pages[b.pageAfter] : null)
      const blanks = b.blankPages.map(i => wp(plan.pages[i])!).filter(Boolean)
      const isLastEnd = b.kind === 'sectionEnd' && b.section === lastSection
      const nextSec = sectionAttrs[b.section + 1]
      const sectionLabel = b.kind === 'sectionEnd' && nextSec ? `Section Break (${({ nextPage: 'Next Page', continuous: 'Continuous', evenPage: 'Even Page', oddPage: 'Odd Page' } as Record<string, string>)[nextSec.breakType] ?? 'Next Page'})` : null
      const spec: WidgetSpec = { brk: b, before, after, blanks, gap: PAGE_GAP, pageColor, watermark, endnotes: isLastEnd ? endnotes : null, columns: 1, showMarks: opts.showMarks, sectionLabel }
      let tag: 'div' | 'span' | 'tr' = b.kind === 'line' ? 'span' : b.kind === 'row' ? 'tr' : 'div'
      if (tag === 'tr') {
        const $pos = doc.resolve(b.pos)
        const table = $pos.parent
        if (table.type.name !== 'table') tag = 'div'
        else { try { spec.columns = TableMap.get(table).width } catch { spec.columns = 1 } }
      }
      const key = [b.kind, b.pos, Math.round(b.height * 10), Math.round(b.fill * 10), b.pageBefore, b.pageAfter, b.blankPages.join(','), b.gapAfter,
        before ? `${before.page.number}${before.page.variant}${before.page.notesHeight.toFixed(1)}${before.page.bottomZone.toFixed(1)}${before.notes.map(n => n.id + n.number + JSON.stringify(n.content)).join('')}${JSON.stringify(before.footer)}` : '',
        after ? `${after.page.number}${after.page.variant}${after.page.topZone.toFixed(1)}${JSON.stringify(after.header)}${numPages}` : '',
        before?.ctx.numPages, b.repeatHeader ? JSON.stringify(b.repeatHeader) : '', pageColor, JSON.stringify(watermark), isLastEnd ? JSON.stringify(endnotes) : '', opts.showMarks && sectionLabel ? sectionLabel : '', tag, spec.columns].join('|')
      sigParts.push(key)
      const side = b.kind === 'sectionEnd' ? 1 : -1
      decos.push(Decoration.widget(b.pos, () => buildWidget(spec, tag), { side, key: hash(key), ignoreSelection: true, marks: [], stopEvent: () => false }))
    }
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
        const tocPages: Record<string, number> = {}
        for (const e of (n.attrs.entries ?? []) as { target?: string }[]) {
          if (!e.target) continue
          const tp = tocTargets.get(e.target)
          const p = tp !== undefined ? pageOf(tp) : null
          if (p) tocPages[e.target] = p.number
        }
        decos.push(Decoration.node(pos, pos + n.nodeSize, {}, { tocPages }))
        sigParts.push(`t${pos}:${JSON.stringify(tocPages)}`)
        return false
      }
      return !n.isLeaf
    })
    const state: PaginationState = { plan, decorations: DecorationSet.create(doc, decos), pages: plan.pages, geometry: sections.map(sec => sec.geometry) }
    return { state, sig: sigParts.join('\n') }
  }

  // ---------------- post-render fixups ----------------
  private alignWidgets(): void {
    if (this.destroyed || this.view.isDestroyed) return
    const widgets = this.view.dom.querySelectorAll<HTMLElement>('.q-pbw-inner')
    if (!widgets.length) return
    const s = this.scale()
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
