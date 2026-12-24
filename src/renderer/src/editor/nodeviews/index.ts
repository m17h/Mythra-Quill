/**
 * Node views and mark views for the live editor (and nested header/footer/footnote editors).
 * Leaf atoms: tab, image, shape, chart, footnote, field, toc, bookmark, equation, page_break.
 */
import type { Node as PMNode, Mark } from 'prosemirror-model'
import type { Decoration, EditorView, NodeView, NodeViewConstructor, MarkViewConstructor } from 'prosemirror-view'
import { NodeSelection, TextSelection } from 'prosemirror-state'
import { fieldResult } from '@core/commands/fields'
import { findBlockById } from '@core/model/document'
import { docAttrs } from '@core/model/document'
import { applyImageAttrs, applyWrap, renderChart, renderEquation, renderShape } from '../render'
import { requestRelayout } from '../events'
import { openPopover } from '../popover'
import { openNoteEditor } from '../noteEditor'
import { effectiveParagraph, paragraphRender } from '../layout/props'
import { authorColor, noteLabel } from '../layout/pure'
import { ControlView } from './controlView'

const PX = 96 / 72
type GetPos = () => number | undefined

const specOf = <T>(decos: readonly Decoration[], key: string): T | undefined => {
  for (const d of decos) { const v = (d.spec as Record<string, unknown>)[key]; if (v !== undefined) return v as T }
  return undefined
}

// ---------- tab ----------
class TabView implements NodeView {
  dom: HTMLElement
  constructor() {
    this.dom = document.createElement('span')
    this.dom.className = 'q-tab'
    this.dom.contentEditable = 'false'
    this.dom.style.width = '48px'
  }
  update(node: PMNode): boolean { return node.type.name === 'tab' }
  ignoreMutation(): boolean { return true }
}

// ---------- resizable objects (image / shape / chart) ----------
abstract class ObjectView implements NodeView {
  dom: HTMLElement
  protected handles: HTMLElement[] = []
  constructor(protected node: PMNode, protected view: EditorView, protected getPos: GetPos, protected lockRatio: boolean) {
    this.dom = document.createElement('span')
    this.dom.className = 'q-object'
    this.dom.contentEditable = 'false'
  }
  abstract render(): void
  abstract body(): HTMLElement
  update(node: PMNode): boolean {
    if (node.type !== this.node.type) return false
    const same = node.attrs === this.node.attrs || JSON.stringify(node.attrs) === JSON.stringify(this.node.attrs)
    this.node = node
    if (!same) { this.render(); requestRelayout() }
    return true
  }
  selectNode(): void {
    this.dom.classList.add('ProseMirror-selectednode')
    if (!this.view.editable) return
    for (const corner of ['nw', 'ne', 'sw', 'se', 'e', 's']) {
      const h = document.createElement('span')
      h.className = `q-handle q-handle-${corner}`
      h.addEventListener('pointerdown', e => this.startResize(e, corner))
      this.dom.appendChild(h)
      this.handles.push(h)
    }
  }
  deselectNode(): void {
    this.dom.classList.remove('ProseMirror-selectednode')
    for (const h of this.handles) h.remove()
    this.handles = []
  }
  stopEvent(e: Event): boolean { return !!(e.target as HTMLElement)?.classList?.contains('q-handle') }
  ignoreMutation(): boolean { return true }

  private startResize(e: PointerEvent, corner: string): void {
    e.preventDefault(); e.stopPropagation()
    const body = this.body()
    const rect = body.getBoundingClientRect()
    const scale = rect.width / (body.offsetWidth || rect.width || 1)
    const startW = rect.width / scale, startH = rect.height / scale
    const ratio = startW / (startH || 1)
    const sx = e.clientX, sy = e.clientY
    const target = e.target as HTMLElement
    target.setPointerCapture(e.pointerId)
    let w = startW, h = startH
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - sx) / scale * (corner.includes('w') ? -1 : 1)
      const dy = (ev.clientY - sy) / scale * (corner.includes('n') ? -1 : 1)
      w = corner === 's' ? startW : Math.max(12, startW + dx)
      h = corner === 'e' ? startH : Math.max(12, startH + dy)
      const lock = this.lockRatio ? !ev.shiftKey : ev.shiftKey
      if (lock && corner.length === 2) { if (Math.abs(dx) > Math.abs(dy)) h = w / ratio; else w = h * ratio }
      body.style.width = `${w}px`; body.style.height = `${h}px`
    }
    const up = () => {
      target.removeEventListener('pointermove', move)
      target.removeEventListener('pointerup', up)
      const pos = this.getPos()
      if (pos === undefined) return
      const tr = this.view.state.tr.setNodeMarkup(pos, undefined, { ...this.node.attrs, width: Math.round(w / PX * 10) / 10, height: Math.round(h / PX * 10) / 10 })
      tr.setSelection(NodeSelection.create(tr.doc, pos))
      this.view.dispatch(tr)
    }
    target.addEventListener('pointermove', move)
    target.addEventListener('pointerup', up)
  }
}

class ImageView extends ObjectView {
  img: HTMLImageElement
  constructor(node: PMNode, view: EditorView, getPos: GetPos) {
    super(node, view, getPos, true)
    this.dom.classList.add('q-image')
    this.img = document.createElement('img')
    this.img.addEventListener('load', () => requestRelayout())
    this.dom.appendChild(this.img)
    this.render()
  }
  body(): HTMLElement { return this.img }
  render(): void {
    applyImageAttrs(this.img, this.node.attrs)
    const a = this.node.attrs
    applyWrap(this.dom, a.wrap, a.align, { position: a.position, distance: a.distance, src: a.src, width: a.width, height: a.height })
    const crop = this.node.attrs.crop as { top?: number; right?: number; bottom?: number; left?: number } | null
    this.img.style.clipPath = crop ? `inset(${crop.top ?? 0}% ${crop.right ?? 0}% ${crop.bottom ?? 0}% ${crop.left ?? 0}%)` : ''
  }
}

class ShapeView extends ObjectView {
  inner: HTMLElement
  constructor(node: PMNode, view: EditorView, getPos: GetPos) {
    super(node, view, getPos, false)
    this.inner = document.createElement('span')
    this.dom.appendChild(this.inner)
    this.render()
    this.dom.addEventListener('dblclick', e => { e.preventDefault(); this.editText() })
  }
  body(): HTMLElement { return this.inner }
  render(): void {
    renderShape(this.inner, this.node.attrs)
    const a = this.node.attrs
    applyWrap(this.dom, a.wrap, a.align, { position: a.position, distance: a.distance, kind: a.kind, width: a.width, height: a.height })
    this.inner.classList.remove('q-float-left', 'q-float-right', 'q-block-left', 'q-block-center', 'q-block-right')
  }
  private editText(): void {
    if (!this.view.editable || this.node.attrs.kind === 'line' || this.node.attrs.kind === 'arrow') return
    const pop = openPopover(this.dom.getBoundingClientRect(), 'q-pop-shape', () => {
      const pos = this.getPos()
      if (pos !== undefined && area.value !== this.node.attrs.text) this.view.dispatch(this.view.state.tr.setNodeMarkup(pos, undefined, { ...this.node.attrs, text: area.value }))
      this.view.focus()
    })
    const area = document.createElement('textarea')
    area.value = this.node.attrs.text ?? ''
    area.rows = 3
    area.placeholder = 'Shape text'
    area.addEventListener('keydown', e => { if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey)) { e.preventDefault(); pop.close() } })
    pop.el.appendChild(area)
    area.focus()
  }
}

class ChartView extends ObjectView {
  inner: HTMLElement
  constructor(node: PMNode, view: EditorView, getPos: GetPos) {
    super(node, view, getPos, false)
    this.inner = document.createElement('span')
    this.dom.appendChild(this.inner)
    this.render()
  }
  body(): HTMLElement { return this.inner }
  render(): void { renderChart(this.inner, this.node.attrs) }
}

// ---------- footnote reference ----------
class NoteView implements NodeView {
  dom: HTMLElement
  constructor(private node: PMNode, private view: EditorView, private getPos: GetPos, decos: readonly Decoration[], nested: boolean) {
    this.dom = document.createElement('sup')
    this.dom.className = 'q-note-ref'
    this.dom.contentEditable = 'false'
    this.setNumber(decos)
    if (!nested) this.dom.addEventListener('click', e => {
      if (!this.view.editable) return
      e.preventDefault()
      const pos = this.getPos()
      if (pos !== undefined) openNoteEditor(this.view, pos, this.dom.getBoundingClientRect())
    })
  }
  private setNumber(decos: readonly Decoration[]): void {
    const n = specOf<number>(decos, 'noteNumber') ?? 1
    const kind = specOf<'footnote' | 'endnote'>(decos, 'noteKind') ?? (this.node.attrs.kind === 'endnote' ? 'endnote' : 'footnote')
    this.dom.textContent = noteLabel(n, kind)
    this.dom.title = `${kind === 'endnote' ? 'Endnote' : 'Footnote'} ${noteLabel(n, kind)} — click to edit`
  }
  update(node: PMNode, decos: readonly Decoration[]): boolean {
    if (node.type !== this.node.type) return false
    this.node = node
    this.setNumber(decos)
    return true
  }
  ignoreMutation(): boolean { return true }
}

// ---------- field ----------
class FieldView implements NodeView {
  dom: HTMLElement
  constructor(private node: PMNode, private view: EditorView, decos: readonly Decoration[]) {
    this.dom = document.createElement('span')
    this.dom.className = 'q-field'
    this.dom.contentEditable = 'false'
    this.render(decos)
  }
  private render(decos: readonly Decoration[]): void {
    const ctx = specOf<{ page?: number; numPages?: number; sectionPages?: number }>(decos, 'fieldContext') ?? {}
    let text: string
    const merged = specOf<string>(decos, 'mergeText') // Mailings > Preview Results
    try { text = merged ?? ((String(this.node.attrs.fieldType).toUpperCase() === 'PAGE' && (ctx as { pageLabel?: string }).pageLabel) ? (ctx as { pageLabel: string }).pageLabel : fieldResult(this.node, { ...ctx, doc: this.view.state.doc })) } catch { text = this.node.attrs.result ?? '' }
    this.dom.textContent = text || '​'
    this.dom.dataset.field = String(this.node.attrs.fieldType)
    this.dom.title = `{ ${this.node.attrs.instruction || this.node.attrs.fieldType} }`
  }
  update(node: PMNode, decos: readonly Decoration[]): boolean {
    if (node.type !== this.node.type) return false
    this.node = node
    const before = this.dom.textContent
    this.render(decos)
    if (before !== this.dom.textContent) requestRelayout()
    return true
  }
  ignoreMutation(): boolean { return true }
}

// ---------- table of contents ----------
interface TocEntry { text: string; level: number; target?: string | null; page?: number | null }
class TocView implements NodeView {
  dom: HTMLElement
  constructor(private node: PMNode, private view: EditorView, decos: readonly Decoration[]) {
    this.dom = document.createElement('div')
    this.dom.className = 'q-toc'
    this.dom.contentEditable = 'false'
    this.render(decos)
  }
  private render(decos: readonly Decoration[]): void {
    const pages = specOf<Record<string, number>>(decos, 'tocPages') ?? {}
    const sheet = docAttrs(this.view.state.doc).styles
    const a = this.node.attrs
    this.dom.textContent = ''
    if (a.title) {
      const t = document.createElement('p')
      const r = paragraphRender(effectiveParagraph(sheet, { styleId: sheet.styles.some(s => s.id === 'TOCHeading') ? 'TOCHeading' : 'Heading1' }), 'TOCHeading')
      t.setAttribute('style', r.style)
      t.className = 'q-toc-title'
      t.textContent = a.title
      this.dom.appendChild(t)
    }
    const entries = (a.entries ?? []) as TocEntry[]
    if (!entries.length) {
      const p = document.createElement('p'); p.className = 'q-toc-empty'; p.textContent = 'No table of contents entries found. Apply heading styles, then update the table.'
      this.dom.appendChild(p)
    }
    for (const e of entries) {
      const level = Math.max(1, Math.min(9, e.level || 1))
      const styleId = sheet.styles.some(s => s.id === `TOC${level}`) ? `TOC${level}` : 'Normal'
      const eff = effectiveParagraph(sheet, { styleId, ...(styleId === 'Normal' ? { indentLeft: (level - 1) * 12 } : {}) })
      const r = paragraphRender(eff, styleId)
      const p = document.createElement('p')
      p.className = 'q-toc-entry'
      p.setAttribute('style', `${r.style};text-indent:0`)
      const text = document.createElement('span'); text.className = 'q-toc-text'; text.textContent = e.text
      p.appendChild(text)
      if (a.showPageNumbers !== false) {
        const leader = document.createElement('span'); leader.className = `q-toc-leader q-leader-${a.leader ?? 'dot'}`
        const page = document.createElement('span'); page.className = 'q-toc-page'
        const live = e.target ? pages[e.target] : undefined
        page.textContent = String(live ?? e.page ?? '')
        p.append(leader, page)
      }
      if (e.target) {
        p.dataset.target = e.target
        if (a.hyperlinks !== false) p.title = `${isMac() ? 'Cmd' : 'Ctrl'}+Click to follow link`
        p.addEventListener('mousedown', ev => {
          if (!(ev.ctrlKey || ev.metaKey) || a.hyperlinks === false) return
          ev.preventDefault(); ev.stopPropagation()
          jumpToBlock(this.view, e.target!)
        })
      }
      this.dom.appendChild(p)
    }
  }
  update(node: PMNode, decos: readonly Decoration[]): boolean {
    if (node.type !== this.node.type) return false
    this.node = node
    this.render(decos)
    return true
  }
  stopEvent(e: Event): boolean { return e.type === 'mousedown' && this.node.attrs.hyperlinks !== false && !!(e.target as HTMLElement).closest?.('.q-toc-entry[data-target]') && ((e as MouseEvent).ctrlKey || (e as MouseEvent).metaKey) }
  ignoreMutation(): boolean { return true }
}

const isMac = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)

/** Move the cursor to the start of a block (paragraph id) and scroll it into view. */
export function jumpToBlock(view: EditorView, id: string): boolean {
  const found = findBlockById(view.state.doc, id)
  if (!found) return false
  const tr = view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(found.pos + 1)))
  view.dispatch(tr.scrollIntoView())
  view.focus()
  return true
}

// ---------- equation ----------
class EquationView implements NodeView {
  dom: HTMLElement
  constructor(private node: PMNode, private view: EditorView, private getPos: GetPos) {
    this.dom = document.createElement('span')
    this.dom.contentEditable = 'false'
    this.render()
    this.dom.addEventListener('click', () => this.edit())
  }
  private render(): void { this.dom.textContent = ''; renderEquation(this.dom, this.node.attrs.latex, !!this.node.attrs.display); requestRelayout() }
  private edit(): void {
    if (!this.view.editable) return
    const original = this.node.attrs.latex as string
    let cancelled = false
    const pop = openPopover(this.dom.getBoundingClientRect(), 'q-pop-equation', () => {
      const pos = this.getPos()
      if (!cancelled && pos !== undefined && input.value !== original) this.view.dispatch(this.view.state.tr.setNodeMarkup(pos, undefined, { ...this.node.attrs, latex: input.value }))
      this.view.focus()
    })
    const label = document.createElement('div'); label.className = 'q-pop-label'; label.textContent = 'LaTeX (Enter to apply, Esc to cancel)'
    const input = document.createElement('textarea'); input.value = original; input.rows = 2; input.spellcheck = false
    const preview = document.createElement('div'); preview.className = 'q-pop-preview'
    const refresh = () => { preview.textContent = ''; renderEquation(preview, input.value, true) }
    input.addEventListener('input', refresh)
    input.addEventListener('keydown', e => {
      if (e.key === 'Escape') { e.preventDefault(); cancelled = true; pop.close() }
      else if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); pop.close() }
    })
    pop.el.append(label, input, preview)
    refresh()
    input.focus(); input.select()
  }
  update(node: PMNode): boolean {
    if (node.type !== this.node.type) return false
    const changed = node.attrs.latex !== this.node.attrs.latex || node.attrs.display !== this.node.attrs.display
    this.node = node
    if (changed) this.render()
    return true
  }
  ignoreMutation(): boolean { return true }
}

class SimpleView implements NodeView {
  dom: HTMLElement
  constructor(private node: PMNode, build: (node: PMNode) => HTMLElement) { this.dom = build(node) }
  update(node: PMNode): boolean { return node.type === this.node.type && node.attrs === this.node.attrs }
  ignoreMutation(): boolean { return true }
}

export function createNodeViews(opts: { nested?: boolean } = {}): Record<string, NodeViewConstructor> {
  return {
    tab: () => new TabView(),
    image: (node, view, getPos) => new ImageView(node, view, getPos),
    shape: (node, view, getPos) => new ShapeView(node, view, getPos),
    chart: (node, view, getPos) => new ChartView(node, view, getPos),
    footnote: (node, view, getPos, decos) => new NoteView(node, view, getPos, decos, !!opts.nested),
    field: (node, view, _getPos, decos) => new FieldView(node, view, decos),
    content_control: (node, view, getPos) => new ControlView(node, view, getPos),
    toc: (node, view, _getPos, decos) => new TocView(node, view, decos),
    equation: (node, view, getPos) => new EquationView(node, view, getPos),
    bookmark: node => new SimpleView(node, n => { const s = document.createElement('span'); s.className = 'q-bookmark'; s.dataset.bookmark = n.attrs.name; s.id = `bm-${n.attrs.name}`; s.contentEditable = 'false'; s.title = `Bookmark: ${n.attrs.name}`; return s }),
    page_break: node => new SimpleView(node, () => { const d = document.createElement('div'); d.className = 'q-page-break'; d.contentEditable = 'false'; const l = document.createElement('span'); l.textContent = 'Page Break'; d.appendChild(l); return d })
  }
}

// ---------- mark views ----------
export { authorColor }
const revision = (tag: 'ins' | 'del'): MarkViewConstructor => (mark: Mark) => {
  const el = document.createElement(tag)
  el.className = tag === 'ins' ? 'q-ins' : 'q-del'
  el.style.setProperty('--rev-color', authorColor(String(mark.attrs.author ?? '')))
  el.title = `${tag === 'ins' ? 'Inserted' : 'Deleted'} by ${mark.attrs.author || 'Unknown'}${mark.attrs.date ? ` · ${new Date(mark.attrs.date).toLocaleString()}` : ''}`
  el.dataset.id = mark.attrs.id
  return { dom: el }
}
export const markViews: Record<string, MarkViewConstructor> = {
  insertion: revision('ins'),
  deletion: revision('del'),
  link: (mark: Mark) => {
    const a = document.createElement('a')
    a.href = mark.attrs.href
    a.className = 'q-link'
    a.title = `${mark.attrs.title ? mark.attrs.title + '\n' : ''}${mark.attrs.href}\nCtrl+Click to follow link`
    a.addEventListener('click', e => e.preventDefault())
    return { dom: a }
  }
}
