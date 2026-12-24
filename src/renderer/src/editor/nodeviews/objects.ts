/**
 * Pictures, shapes and charts in the live editor: selection frame, resizing, rotating, moving floating
 * objects, crop mode and typing directly in a shape. Dragging only changes the DOM; the document gets one
 * transaction (one undo step) when the pointer is released.
 */
import { create } from 'zustand'
import type { Node as PMNode } from 'prosemirror-model'
import { NodeSelection, Plugin } from 'prosemirror-state'
import type { EditorView, NodeView } from 'prosemirror-view'
import type { ObjectPosition } from '@core/model/schema'
import { isLineKind } from '@core/model/shapeGeometry'
import { applyWrap, renderChart, renderPicture, renderShape } from '../render'
import { cropFractions, hasShapeText, type Crop } from '../picture'
import { requestRelayout } from '../events'
import { run } from '@renderer/commands/registry'
import { placeObjects } from '@core/commands/appearance'
import { groupKey, movedPosition, selectedFloating, toggleInGroup } from '../arrange'

const PX = 96 / 72
type GetPos = () => number | undefined
const pt = (px: number) => Math.round(px / PX * 10) / 10

/** What the ribbon needs to know about direct manipulation. */
export const useObjectMode = create<{ cropping: boolean; editingText: boolean }>(() => ({ cropping: false, editingText: false }))
const views = new WeakMap<Node, ObjectView>()
/** The object view of the selected picture, shape or chart. */
export function selectedObjectView(view: EditorView): ObjectView | null {
  const s = view.state.selection
  if (!(s instanceof NodeSelection)) return null
  const dom = view.nodeDOM(s.from)
  return dom ? views.get(dom) ?? null : null
}

/** Drag helper: `move` gets the pointer offset in CSS px of the page (zoom removed); `done(false)` = cancelled. */
function drag(e: PointerEvent, scale: number, move: (dx: number, dy: number, ev: PointerEvent) => void, done: (commit: boolean) => void): void {
  e.preventDefault(); e.stopPropagation()
  const sx = e.clientX, sy = e.clientY
  const onMove = (ev: PointerEvent) => move((ev.clientX - sx) / scale, (ev.clientY - sy) / scale, ev)
  const finish = (commit: boolean) => { window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', cancel); window.removeEventListener('keydown', key, true); done(commit) }
  const up = () => finish(true), cancel = () => finish(false), key = (k: KeyboardEvent) => { if (k.key === 'Escape') { k.preventDefault(); k.stopPropagation(); finish(false) } }
  window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', cancel); window.addEventListener('keydown', key, true)
}

export abstract class ObjectView implements NodeView {
  dom: HTMLElement
  protected frame: HTMLElement | null = null
  protected canRotate = true
  constructor(protected node: PMNode, protected view: EditorView, protected getPos: GetPos, protected lockRatio: boolean) {
    this.dom = document.createElement('span')
    this.dom.className = 'q-object'
    this.dom.contentEditable = 'false'
    views.set(this.dom, this)
    this.dom.addEventListener('pointerdown', e => this.startMove(e))
  }
  abstract render(patch?: Record<string, unknown>): void
  abstract body(): HTMLElement
  update(node: PMNode): boolean {
    if (node.type !== this.node.type) return false
    const same = node.attrs === this.node.attrs || JSON.stringify(node.attrs) === JSON.stringify(this.node.attrs)
    this.node = node
    if (!same) { this.render(); this.placeFrame(); requestRelayout() }
    return true
  }
  protected get rotation(): number { return Number(this.node.attrs.rotation) || 0 }
  protected scale(): number { const r = this.dom.getBoundingClientRect(); return r.width / (this.dom.offsetWidth || r.width || 1) || 1 }
  protected commit(patch: Record<string, unknown>): void {
    const pos = this.getPos(); if (pos === undefined || this.view.isDestroyed) return
    const tr = this.view.state.tr.setNodeMarkup(pos, undefined, { ...this.node.attrs, ...patch })
    this.view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, pos)))
  }
  selectNode(): void {
    this.dom.classList.add('ProseMirror-selectednode')
    if (!this.view.editable || this.frame) return
    const frame = document.createElement('span'); frame.className = 'q-object-frame'
    for (const corner of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) {
      const h = document.createElement('span'); h.className = `q-handle q-handle-${corner}`
      h.addEventListener('pointerdown', e => this.startResize(e, corner)); frame.appendChild(h)
    }
    if (this.canRotate) { const r = document.createElement('span'); r.className = 'q-handle q-handle-rotate'; r.title = 'Rotate (Shift: 15° steps)'; r.addEventListener('pointerdown', e => this.startRotate(e)); frame.appendChild(r) }
    frame.addEventListener('mousedown', e => e.preventDefault())
    this.frame = frame; this.dom.appendChild(frame); this.placeFrame()
  }
  deselectNode(): void { this.dom.classList.remove('ProseMirror-selectednode'); this.frame?.remove(); this.frame = null }
  destroy(): void { this.frame = null }
  /** The selection frame follows the object's size and rotation. */
  protected placeFrame(rotation = this.rotation): void {
    if (!this.frame) return
    const b = this.body()
    Object.assign(this.frame.style, { left: `${b.offsetLeft}px`, top: `${b.offsetTop}px`, width: `${b.offsetWidth}px`, height: `${b.offsetHeight}px`, transform: rotation ? `rotate(${rotation}deg)` : '' })
  }
  stopEvent(e: Event): boolean {
    if ((e.target as HTMLElement)?.classList?.contains('q-handle')) return true
    // Floating objects are moved by their own drag, not by dragging their anchor through the text.
    return !!this.node.attrs.position && this.view.editable && ['mousedown', 'dragstart'].includes(e.type) && (e as MouseEvent).button !== 2
  }
  ignoreMutation(): boolean { return true }

  private startMove(e: PointerEvent): void {
    if (e.button !== 0 || !this.node.attrs.position || !this.view.editable || (e.target as HTMLElement).classList.contains('q-handle')) return
    const pos = this.getPos(); if (pos === undefined) return
    const toggle = e.shiftKey ? toggleInGroup(this.view.state, pos) : null
    if (toggle) { e.preventDefault(); this.view.dispatch(toggle); this.view.focus(); return }
    const sel = this.view.state.selection, group = selectedFloating(this.view.state)
    if (!(sel instanceof NodeSelection) || (sel.from !== pos && !group.includes(pos))) this.view.dispatch(this.view.state.tr.setSelection(NodeSelection.create(this.view.state.doc, pos)))
    this.view.focus()
    const list = selectedFloating(this.view.state), doms = list.map(p => this.view.nodeDOM(p)).filter((d): d is HTMLElement => d instanceof HTMLElement); let dx = 0, dy = 0
    drag(e, this.scale(), (x, y, ev) => {
      if (Math.hypot(x, y) < 3 && !dx && !dy) return
      dx = ev.shiftKey && Math.abs(y) > Math.abs(x) ? 0 : x; dy = ev.shiftKey && Math.abs(x) >= Math.abs(y) ? 0 : y
      for (const d of doms) { d.style.transform = `translate(${dx}px, ${dy}px)`; d.classList.add('q-moving') }
    }, ok => {
      for (const d of doms) { d.style.transform = ''; d.classList.remove('q-moving') }
      const state = this.view.state
      if (ok && (dx || dy)) placeObjects(list.map(p => ({ pos: p, position: movedPosition(state, p, dx, dy) })))(state, tr => this.view.dispatch(tr.setMeta(groupKey, list.slice(1))))
    })
  }

  private startResize(e: PointerEvent, corner: string): void {
    const body = this.body(), W = body.offsetWidth, H = body.offsetHeight, ratio = W / (H || 1), t = -this.rotation * Math.PI / 180, position = this.node.attrs.position as ObjectPosition | null, flat = isLineKind(this.node.attrs.kind ?? ''); let w = W, h = H
    drag(e, this.scale(), (x, y, ev) => {
      const dx = (x * Math.cos(t) - y * Math.sin(t)) * (corner.includes('w') ? -1 : corner.includes('e') ? 1 : 0), dy = (x * Math.sin(t) + y * Math.cos(t)) * (corner.includes('n') ? -1 : corner.includes('s') ? 1 : 0)
      w = Math.max(8, W + dx); h = Math.max(flat ? 2 : 8, H + dy)
      if (corner.length === 2 && (this.lockRatio ? !ev.shiftKey : ev.shiftKey)) { if (Math.abs(w / W - 1) > Math.abs(h / H - 1)) h = w / ratio; else w = h * ratio }
      this.render({ width: w / PX, height: h / PX }); this.placeFrame()
      if (position) this.dom.style.transform = `translate(${corner.includes('w') ? W - w : 0}px, ${corner.includes('n') ? H - h : 0}px)`
    }, ok => {
      this.dom.style.transform = ''
      if (!ok || (w === W && h === H)) { this.render(); this.placeFrame(); return }
      const patch: Record<string, unknown> = { width: pt(w), height: pt(h) }
      // Resizing a floating object from its left or top edge keeps the opposite edge in place.
      if (position && !position.h.align && !position.v.align && /[nw]/.test(corner)) patch.position = { ...position, h: { ...position.h, offset: Math.round((position.h.offset + (corner.includes('w') ? (W - w) / PX : 0)) * 10) / 10 }, v: { ...position.v, offset: Math.round((position.v.offset + (corner.includes('n') ? (H - h) / PX : 0)) * 10) / 10 } }
      this.commit(patch)
    })
  }
  private startRotate(e: PointerEvent): void {
    const r = this.body().getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2, start = Math.atan2(e.clientY - cy, e.clientX - cx) * 180 / Math.PI, from = this.rotation; let angle = from
    drag(e, 1, (_x, _y, ev) => {
      angle = from + Math.atan2(ev.clientY - cy, ev.clientX - cx) * 180 / Math.PI - start
      angle = ev.shiftKey ? Math.round(angle / 15) * 15 : [0, 90, 180, 270, 360].map(k => Math.abs((angle % 360 + 360) % 360 - k)).some(d => d < 2.5) ? Math.round(angle / 90) * 90 : Math.round(angle)
      angle = (angle % 360 + 360) % 360
      this.render({ rotation: angle }); this.placeFrame(angle)
    }, ok => { if (ok && angle !== from) this.commit({ rotation: angle }); else { this.render(); this.placeFrame() } })
  }
}

// ---------- pictures ----------
interface CropBox { ix: number; iy: number; iw: number; ih: number; x: number; y: number; w: number; h: number }
let endCrop: ((commit: boolean) => void) | null = null
/** Leave crop mode; keeps the crop unless `commit` is false. */
export const finishCrop = (commit = true): void => endCrop?.(commit)

export class ImageView extends ObjectView {
  img: HTMLImageElement
  private pic = document.createElement('span')
  private crop: { box: CropBox; start: CropBox; el: HTMLElement; draw(): void } | null = null
  constructor(node: PMNode, view: EditorView, getPos: GetPos) {
    super(node, view, getPos, true)
    this.dom.classList.add('q-image')
    this.dom.appendChild(this.pic)
    this.img = renderPicture(this.pic, node.attrs)
    this.img.addEventListener('load', () => { this.placeFrame(); requestRelayout() })
    this.render()
    this.dom.addEventListener('dblclick', e => { if (this.node.attrs.source && !this.crop) { e.preventDefault(); this.dom.dispatchEvent(new CustomEvent('quill-edit-source', { bubbles: true })) } })
  }
  body(): HTMLElement { return this.pic }
  render(patch?: Record<string, unknown>): void {
    const a = patch ? { ...this.node.attrs, ...patch } : this.node.attrs
    renderPicture(this.pic, a, this.img)
    if (!patch) applyWrap(this.dom, a.wrap, a.align, { position: a.position, distance: a.distance, src: a.crop || a.rotation ? undefined : a.src, width: a.width, height: a.height, rotation: a.rotation })
  }
  deselectNode(): void { if (this.crop) finishCrop(true); super.deselectNode() }
  destroy(): void { if (this.crop) finishCrop(false); super.destroy() }
  stopEvent(e: Event): boolean { return this.crop ? !(e.type === 'keydown' || e.type === 'copy') : super.stopEvent(e) }
  get cropping(): boolean { return !!this.crop }

  /** Word's Crop: the whole picture shows dimmed behind the kept part; drag the marks, or the picture itself. */
  startCrop(): void {
    if (this.crop || !this.view.editable) return
    finishCrop(true)
    const w = this.pic.offsetWidth, h = this.pic.offsetHeight, c = cropFractions(this.node.attrs.crop as Crop | null); if (!w || !h) return
    const box: CropBox = { iw: w / c.w, ih: h / c.h, ix: -c.l / c.w * w, iy: -c.t / c.h * h, x: 0, y: 0, w, h }
    const el = document.createElement('span'); el.className = 'q-crop'
    const ghost = this.img.cloneNode() as HTMLImageElement, keep = document.createElement('span'), inner = this.img.cloneNode() as HTMLImageElement; ghost.className = 'q-crop-ghost'; keep.className = 'q-crop-keep'
    for (const i of [ghost, inner]) { i.removeAttribute('title'); Object.assign(i.style, { position: 'absolute', transformOrigin: '', opacity: '', filter: '' }) }
    keep.appendChild(inner); el.append(ghost, keep)
    const px = (n: number) => `${n}px`
    const draw = () => {
      const b = this.crop!.box
      Object.assign(ghost.style, { left: px(b.ix), top: px(b.iy), width: px(b.iw), height: px(b.ih) })
      Object.assign(keep.style, { left: px(b.x), top: px(b.y), width: px(b.w), height: px(b.h) })
      Object.assign(inner.style, { left: px(b.ix - b.x), top: px(b.iy - b.y), width: px(b.iw), height: px(b.ih) })
      for (const m of Array.from(el.querySelectorAll<HTMLElement>('.q-crop-mark'))) { const d = m.dataset.at!; m.style.left = px(b.x + (d.includes('w') ? 0 : d.includes('e') ? b.w : b.w / 2)); m.style.top = px(b.y + (d.includes('n') ? 0 : d.includes('s') ? b.h : b.h / 2)) }
    }
    el.addEventListener('pointerdown', e => {
      const b = { ...this.crop!.box }, at = (e.target as HTMLElement).dataset?.at ?? '', s = this.scale(), t = -this.rotation * Math.PI / 180, clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi)), min = 10
      drag(e, s, (rx, ry, ev) => {
        const dx = rx * Math.cos(t) - ry * Math.sin(t), dy = rx * Math.sin(t) + ry * Math.cos(t), n = { ...b }
        if (!at) { n.ix = clamp(b.ix + dx, b.x + b.w - b.iw, b.x); n.iy = clamp(b.iy + dy, b.y + b.h - b.ih, b.y) } else {
          if (at.includes('w')) { n.x = clamp(b.x + dx, b.ix, b.x + b.w - min); n.w = b.x + b.w - n.x }
          if (at.includes('e')) n.w = clamp(b.w + dx, min, b.ix + b.iw - b.x)
          if (at.includes('n')) { n.y = clamp(b.y + dy, b.iy, b.y + b.h - min); n.h = b.y + b.h - n.y }
          if (at.includes('s')) n.h = clamp(b.h + dy, min, b.iy + b.ih - b.y)
          if (at.length === 2 && ev.shiftKey) { const r = b.w / b.h, k = Math.min(n.w, n.h * r); if (at.includes('w')) n.x += n.w - k; if (at.includes('n')) n.y += n.h - k / r; n.w = k; n.h = k / r }
        }
        this.crop!.box = n; draw()
      }, ok => { if (!ok && this.crop) { this.crop.box = b; draw() } })
    })
    el.addEventListener('mousedown', e => e.preventDefault()) // or the browser moves the text selection, which ends the crop
    for (const at of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) { const m = document.createElement('span'); m.className = 'q-crop-mark q-handle'; m.dataset.at = at; el.appendChild(m) }
    Object.assign(el.style, { left: px(this.pic.offsetLeft), top: px(this.pic.offsetTop), width: px(w), height: px(h), transform: this.rotation ? `rotate(${this.rotation}deg)` : '' })
    this.crop = { box, start: { ...box }, el, draw }; this.dom.appendChild(el); this.dom.classList.add('q-cropping'); draw()
    const outside = (e: PointerEvent) => { const t = e.target as HTMLElement; if (!this.dom.contains(t) && t.closest('.q-editor-root')) finishCrop(true) }
    const key = (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finishCrop(e.key === 'Enter') } }
    document.addEventListener('pointerdown', outside, true); window.addEventListener('keydown', key, true); useObjectMode.setState({ cropping: true })
    endCrop = commit => {
      endCrop = null; document.removeEventListener('pointerdown', outside, true); window.removeEventListener('keydown', key, true)
      const { box: b, start } = this.crop!; this.crop = null; el.remove(); this.dom.classList.remove('q-cropping'); useObjectMode.setState({ cropping: false })
      if (!commit || JSON.stringify(b) === JSON.stringify(start)) return
      const pc = (n: number) => Math.min(99, Math.max(0, Math.round(n * 10000) / 100)), next = { top: pc((b.y - b.iy) / b.ih), right: pc((b.ix + b.iw - b.x - b.w) / b.iw), bottom: pc((b.iy + b.ih - b.y - b.h) / b.ih), left: pc((b.x - b.ix) / b.iw) }
      this.commit({ crop: Object.values(next).some(v => v > 0.05) ? next : null, width: pt(b.w), height: pt(b.h) })
    }
  }
  /** Largest crop window with an aspect ratio (width / height); null = the whole picture. */
  setCropRatio(ratio: number | null): void {
    if (!this.crop) this.startCrop()
    if (!this.crop) return
    const b = this.crop.box, w = ratio ? Math.min(b.iw, b.ih * ratio) : b.iw, h = ratio ? w / ratio : b.ih
    this.crop.box = { ...b, w, h, x: b.ix + (b.iw - w) / 2, y: b.iy + (b.ih - h) / 2 }; this.crop.draw()
  }
}

// ---------- shapes ----------
export class ShapeView extends ObjectView {
  inner: HTMLElement
  private editor: HTMLElement | null = null
  constructor(node: PMNode, view: EditorView, getPos: GetPos) {
    super(node, view, getPos, false)
    this.inner = document.createElement('span')
    this.dom.appendChild(this.inner)
    this.render()
    this.dom.addEventListener('dblclick', e => { if (!this.editor) { e.preventDefault(); this.editText() } })
  }
  body(): HTMLElement { return this.inner }
  render(patch?: Record<string, unknown>): void {
    const a = patch ? { ...this.node.attrs, ...patch } : this.node.attrs
    if (this.editor) return
    renderShape(this.inner, a)
    if (!patch) applyWrap(this.dom, a.wrap, a.align, { position: a.position, distance: a.distance, kind: a.kind, width: a.width, height: a.height, rotation: a.rotation })
  }
  update(node: PMNode): boolean { if (this.editor && node.type === this.node.type && node.attrs !== this.node.attrs) this.endEdit(false); return super.update(node) }
  deselectNode(): void { this.endEdit(true); super.deselectNode() }
  destroy(): void { this.endEdit(false); super.destroy() }
  stopEvent(e: Event): boolean { return !!this.editor?.contains(e.target as Node) || super.stopEvent(e) }

  /** Type directly in the shape. Esc, or clicking elsewhere, finishes; `insert` starts with typed text. */
  editText(insert?: string): void {
    if (!this.view.editable || this.editor || !hasShapeText(this.node.attrs.kind)) return
    const pos = this.getPos(); if (pos === undefined) return
    const sel = this.view.state.selection
    if (!(sel instanceof NodeSelection) || sel.from !== pos) this.view.dispatch(this.view.state.tr.setSelection(NodeSelection.create(this.view.state.doc, pos)))
    renderShape(this.inner, this.node.attrs, true)
    const body = this.inner.querySelector<HTMLElement>('.q-shape-body'); if (!body) return
    this.editor = body; body.contentEditable = 'plaintext-only'; body.spellcheck = true; body.classList.add('q-shape-editing'); body.setAttribute('role', 'textbox'); body.setAttribute('aria-label', 'Shape text')
    if (insert !== undefined) body.textContent = (this.node.attrs.text ?? '') + insert
    useObjectMode.setState({ editingText: true }); this.dom.classList.add('q-editing-text')
    body.addEventListener('keydown', e => {
      const mac = /Mac/i.test(navigator.platform), format = (mac ? e.metaKey : e.ctrlKey) && !e.altKey && !e.shiftKey ? ({ b: 'format.bold', i: 'format.italic', l: 'format.alignLeft', e: 'format.alignCenter', r: 'format.alignRight' } as Record<string, string>)[e.key.toLowerCase()] : undefined
      if (e.key === 'Escape') { e.preventDefault(); this.endEdit(true); this.view.focus() } else if (format) { e.preventDefault(); run(format) }
      e.stopPropagation()
    })
    body.addEventListener('blur', () => { if (this.editor === body) this.endEdit(true) })
    body.addEventListener('pointerdown', e => e.stopPropagation())
    body.focus()
    const r = document.createRange(); r.selectNodeContents(body); if (insert !== undefined) r.collapse(false); const s = window.getSelection(); s?.removeAllRanges(); s?.addRange(r)
  }
  get editing(): boolean { return !!this.editor }
  /** Finish typing. `now` stores the text at once (before another command changes the shape). */
  endEdit(commit: boolean, now = false): void {
    const body = this.editor; if (!body) return
    this.editor = null; useObjectMode.setState({ editingText: false }); this.dom.classList.remove('q-editing-text')
    const text = body.innerText.replace(/\r\n?/g, '\n').replace(/\n$/, ''), changed = commit && text !== (this.node.attrs.text ?? ''), pos = this.getPos()
    this.render(); this.placeFrame()
    // Deselecting happens while a transaction is being applied, so the change is dispatched right after it.
    if (changed && pos !== undefined && now) this.commit({ text })
    else if (changed && pos !== undefined) { const node = this.node; queueMicrotask(() => { const at = this.getPos(); if (at === undefined || this.view.isDestroyed || this.view.state.doc.nodeAt(at)?.attrs !== node.attrs) return; this.view.dispatch(this.view.state.tr.setNodeMarkup(at, undefined, { ...node.attrs, text })) }) }
  }
}

export class ChartView extends ObjectView {
  inner: HTMLElement
  constructor(node: PMNode, view: EditorView, getPos: GetPos) {
    super(node, view, getPos, false)
    this.canRotate = false
    this.inner = document.createElement('span')
    this.dom.appendChild(this.inner)
    this.render()
    this.dom.addEventListener('dblclick', e => { e.preventDefault(); this.dom.dispatchEvent(new CustomEvent('quill-edit-source', { bubbles: true })) })
  }
  body(): HTMLElement { return this.inner }
  render(patch?: Record<string, unknown>): void { renderChart(this.inner, patch ? { ...this.node.attrs, ...patch } : this.node.attrs) }
}

/** Store text being typed in the selected shape, so a command can change the shape; returns true when it was open. */
export function flushShapeText(view: EditorView | null): boolean { const v = view && selectedObjectView(view); if (!(v instanceof ShapeView) || !v.editing) return false; v.endEdit(true, true); return true }

/** Keyboard for a selected object: typing or Enter goes into a shape, arrow keys nudge a floating object. */
export function objectKeysPlugin(): Plugin {
  return new Plugin({
    props: {
      // Typing with a picture or chart selected goes after it instead of replacing it.
      handleTextInput(view, _from, _to, text) {
        const s = view.state.selection; if (!(s instanceof NodeSelection) || !['image', 'chart'].includes(s.node.type.name)) return false
        view.dispatch(view.state.tr.insertText(text, s.to).scrollIntoView()); return true
      },
      handleKeyDown(view, e) {
        const s = view.state.selection
        if (!(s instanceof NodeSelection) || !['shape', 'image'].includes(s.node.type.name) || !view.editable || e.isComposing || e.ctrlKey && !e.key.startsWith('Arrow') || e.metaKey || e.altKey) return false
        const step = e.ctrlKey ? 1 : 6, d = ({ ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] } as Record<string, [number, number]>)[e.key]
        const all = selectedFloating(view.state)
        if (d && all.length) { placeObjects(all.map(p => ({ pos: p, position: movedPosition(view.state, p, d[0] * PX, d[1] * PX) })))(view.state, tr => view.dispatch(tr.setMeta(groupKey, all.slice(1)))); return true }
        if ((e.key === 'Delete' || e.key === 'Backspace') && all.length > 1) { const tr = view.state.tr; for (const p of [...all].sort((x, y) => y - x)) tr.delete(p, p + 1); view.dispatch(tr); return true }
        if (s.node.type.name !== 'shape' || (e.key.length !== 1 && e.key !== 'Enter')) return false
        const v = selectedObjectView(view); if (!(v instanceof ShapeView)) return false
        v.editText(e.key === 'Enter' ? undefined : e.key); return true
      }
    }
  })
}
