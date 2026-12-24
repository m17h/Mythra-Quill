/**
 * Content controls in the document. A control is one inline node; its text is edited in an element of its
 * own, so typing works the same in a protected form, where the text around it cannot be changed.
 */
import type { Node as PMNode } from 'prosemirror-model'
import { NodeSelection, TextSelection } from 'prosemirror-state'
import type { EditorView, NodeView } from 'prosemirror-view'
import { docAttrs } from '@core/model/document'
import { controlDate, controlName, controlText, isoDate, type ControlAttrs } from '@core/model/controls'
import { adjacentControl, fillControl } from '@core/commands/contentControls'
import { activeRestriction, reportBlocked, textLocked } from '@core/protection'
import { requestRelayout } from '../events'
import { openPopover, type Popover } from '../popover'
import { openCalendar } from '../calendar'

/** Text not yet in the document: with change tracking on it is recorded once, when the control is left. */
const pending = new Set<ControlView>()
export function commitControls(): void { for (const v of [...pending]) v.commit() }

/** Move the keyboard into the control at a position. */
export function focusControl(view: EditorView, pos: number): boolean {
  const dom = view.nodeDOM(pos)
  if (!(dom instanceof HTMLElement) || !dom.classList.contains('q-control')) return false
  const el = dom.querySelector<HTMLElement>('[tabindex], [contenteditable]') ?? dom
  dom.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  el.focus({ preventScroll: true })
  if (el.isContentEditable && el.textContent) { const r = document.createRange(); r.selectNodeContents(el); const s = getSelection(); s?.removeAllRanges(); s?.addRange(r) }
  return true
}
export function focusNextControl(view: EditorView, from: number | null, back: boolean): boolean {
  const next = adjacentControl(view.state.doc, from, back)
  return next ? focusControl(view, next.pos) : false
}

/** A line break at the very end only shows when another one follows it. */
const withLastLine = (text: string): string => text.endsWith('\n') ? `${text}\n` : text

export class ControlView implements NodeView {
  dom: HTMLElement
  private field: HTMLElement
  private button: HTMLElement | null = null
  private popup: Popover | null = null
  private undo: string | null = null
  constructor(private node: PMNode, private view: EditorView, private getPos: () => number | undefined) {
    this.dom = document.createElement('span')
    this.dom.contentEditable = 'false'
    this.field = document.createElement('span')
    this.dom.appendChild(this.field)
    this.build()
    this.render()
  }
  private get attrs(): ControlAttrs { return this.node.attrs as ControlAttrs }
  private get typed(): boolean { return this.attrs.controlType === 'text' || this.attrs.controlType === 'combo' || this.attrs.controlType === 'date' }
  /** Read mode, a restriction other than forms, or a control whose contents are locked. */
  private get readOnly(): boolean { return !this.view.editable || this.attrs.contentLocked || (textLocked(this.view.state) && activeRestriction(this.view.state) !== 'forms') }

  private build(): void {
    const f = this.field, type = this.attrs.controlType
    f.className = 'q-control-field'
    f.addEventListener('focus', () => { this.dom.classList.add('focused'); this.undo = this.attrs.value; this.render(); this.select() })
    f.addEventListener('blur', () => { this.commit(); this.dom.classList.remove('focused'); this.render() })
    f.addEventListener('keydown', e => this.onKey(e))
    if (type === 'checkbox') { f.tabIndex = 0; f.setAttribute('role', 'checkbox'); f.addEventListener('click', () => this.toggle()); return }
    if (type === 'dropdown') { f.tabIndex = 0; f.setAttribute('role', 'combobox'); f.setAttribute('aria-haspopup', 'listbox'); f.addEventListener('click', () => this.openList()) }
    else {
      f.setAttribute('role', type === 'combo' ? 'combobox' : 'textbox')
      f.spellcheck = type === 'text'
      f.addEventListener('beforeinput', e => { if (this.readOnly) { e.preventDefault(); this.blocked() } else if (e.inputType === 'insertParagraph' || e.inputType === 'insertLineBreak') { e.preventDefault(); if (this.attrs.multiLine) this.newLine() } })
      f.addEventListener('input', e => { if (!(e as InputEvent).isComposing) this.onInput() })
      f.addEventListener('compositionend', () => this.onInput())
      f.addEventListener('paste', e => {
        e.preventDefault()
        const text = (e.clipboardData?.getData('text/plain') ?? '').replace(/\r\n?/g, '\n')
        if (!this.readOnly) document.execCommand('insertText', false, this.attrs.multiLine ? text : text.replace(/\s*\n\s*/g, ' ').trim())
      })
    }
    if (type !== 'text') {
      const b = this.button = document.createElement('span')
      b.className = 'q-control-button'
      b.setAttribute('aria-hidden', 'true')
      b.addEventListener('mousedown', e => { e.preventDefault(); if (this.popup) { this.popup.close(); return } this.field.focus({ preventScroll: true }); if (type === 'date') this.openDates(); else this.openList() })
      this.dom.appendChild(b)
    }
  }
  private render(): void {
    const a = this.attrs, text = controlText(a), focused = this.dom.classList.contains('focused'), empty = a.controlType !== 'checkbox' && !text, ro = this.readOnly
    this.dom.className = `q-control q-control-${a.controlType}${focused ? ' focused' : ''}${empty ? ' empty' : ''}${this.dom.classList.contains('ProseMirror-selectednode') ? ' ProseMirror-selectednode' : ''}`
    this.dom.dataset.title = a.title || a.tag
    const f = this.field, typing = focused && this.typed
    if (this.typed) f.contentEditable = ro ? 'false' : 'plaintext-only'
    if (this.typed && ro) f.tabIndex = 0; else if (this.typed) f.removeAttribute('tabindex')
    // The placeholder is real text while the control is idle, so the line is as wide as it prints; it goes away on typing.
    f.dataset.placeholder = a.placeholder || ' '
    const shown = typing ? this.pendingText() ?? text : text || a.placeholder || '     '
    if ((typing ? this.typedText() : f.textContent) !== shown) { f.textContent = withLastLine(shown); if (typing) this.caretToEnd() }
    f.setAttribute('aria-label', controlName(a))
    f.setAttribute('aria-readonly', String(ro))
    if (a.controlType === 'checkbox') f.setAttribute('aria-checked', String(a.checked))
    else if (a.controlType === 'dropdown' || a.controlType === 'combo') f.setAttribute('aria-expanded', String(this.popup !== null))
    if (a.multiLine) f.setAttribute('aria-multiline', 'true')
    if (empty) f.setAttribute('aria-placeholder', a.placeholder); else f.removeAttribute('aria-placeholder')
  }
  private caretToEnd(): void { if (document.activeElement !== this.field) return; const s = getSelection(); s?.selectAllChildren(this.field); s?.collapseToEnd() }
  private blocked(): void { if (this.attrs.contentLocked) this.flash(); else reportBlocked(this.view.state) }
  private flash(): void { this.dom.classList.add('locked'); setTimeout(() => this.dom.classList.remove('locked'), 600) }
  /** The text as typed; a trailing line break is only the browser's way of showing an empty last line. */
  private typedText(): string { const t = this.field.textContent ?? ''; return this.attrs.multiLine ? t.replace(/\n$/, '') : t.replace(/\n/g, ' ') }
  /** Browsers misplace the cursor after a line break at the end of an inline element, so breaks are inserted here. */
  private newLine(): void {
    const s = getSelection(), start = this.offset(), end = start + (s?.rangeCount ? s.getRangeAt(0).toString().length : 0), text = this.typedText()
    this.field.textContent = withLastLine(`${text.slice(0, start)}\n${text.slice(end)}`)
    s?.collapse(this.field.firstChild, start + 1)
    this.onInput()
  }
  private pendingText(): string | null { return pending.has(this) ? this.typedText() : null }
  private onInput(): void {
    pending.add(this)
    if (!docAttrs(this.view.state.doc).settings.trackChanges && this.attrs.controlType !== 'date') this.commit()
    else requestRelayout()
  }
  /** Put the typed text into the document. */
  commit(): void {
    if (!pending.delete(this)) return
    const text = this.typedText()
    if (this.view.isDestroyed || this.attrs.controlType === 'dropdown' || text === controlText(this.attrs)) return
    this.fill(text, this.dom.classList.contains('focused') && this.attrs.controlType !== 'date')
  }
  private fill(value: unknown, typing = false): void {
    const pos = this.getPos()
    if (pos === undefined) return
    if (this.readOnly) { this.blocked(); return }
    fillControl(pos, value, typing)(this.view.state, this.view.dispatch)
  }
  private toggle(): void { this.fill(!this.attrs.checked) }

  private onKey(e: KeyboardEvent): void {
    const pos = this.getPos(), type = this.attrs.controlType
    // Select all, copy, cut and paste mean the text in this control.
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && /^[acxv]$/i.test(e.key)) {
      e.stopPropagation()
      // The browser's own Select All would reach past the control into the document around it.
      if (e.key.toLowerCase() === 'a' && this.typed) { e.preventDefault(); getSelection()?.selectAllChildren(this.field) }
    }
    if (pos === undefined || e.isComposing) return
    if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey) { e.preventDefault(); this.commit(); if (!focusNextControl(this.view, pos, e.shiftKey)) this.leave(false); return }
    if (e.key === 'Escape') { e.preventDefault(); if (this.typed && !this.readOnly && this.undo !== null && this.typedText() !== this.undo) { pending.delete(this); if (this.attrs.value !== this.undo) this.fill(this.undo); this.render(); this.caretToEnd() } else this.leave(false); return }
    if (type === 'checkbox') { if (e.key === ' ' || e.key === 'x' || e.key === 'X') { e.preventDefault(); this.toggle() } }
    else if ((type === 'dropdown' && (e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowDown')) || ((type === 'combo' || type === 'date') && e.key === 'ArrowDown')) { e.preventDefault(); this.commit(); if (type === 'date') this.openDates(); else this.openList() }
    else if (e.key === 'Enter' && !this.attrs.multiLine) { e.preventDefault(); this.commit(); this.leave(false) }
    if (['ArrowLeft', 'ArrowRight'].includes(e.key) && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const s = getSelection(), back = e.key === 'ArrowLeft', length = this.field.textContent?.length ?? 0
      if (!this.typed || !length || (s?.isCollapsed && this.offset() === (back ? 0 : length))) { e.preventDefault(); this.leave(back) }
    }
    // Undo belongs to the document, not to the browser's own history of this element.
    if ((e.ctrlKey || e.metaKey) && !e.altKey && /^[zy]$/i.test(e.key)) { e.preventDefault(); this.commit(); window.dispatchEvent(new CustomEvent('quill:command', { detail: e.key.toLowerCase() === 'y' || e.shiftKey ? 'edit.redo' : 'edit.undo' })); focusControl(this.view, pos) }
  }
  /** Where the selection starts in the text of this control. */
  private offset(): number { const s = getSelection(); if (!s?.rangeCount) return 0; const at = s.getRangeAt(0), r = document.createRange(); r.setStart(this.field, 0); r.setEnd(at.startContainer, at.startOffset); return r.toString().length }
  /** Put the cursor in the text before or after the control. */
  private leave(before: boolean): void {
    const pos = this.getPos()
    if (pos === undefined) return
    this.commit()
    const { state } = this.view
    this.view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, before ? pos : Math.min(pos + 1, state.doc.content.size))))
    this.view.focus()
  }

  private openList(): void {
    if (this.readOnly) { this.blocked(); return }
    const a = this.attrs, items = a.items
    if (!items.length) { this.flash(); return }
    const pop = this.open('q-pop-list'), list = document.createElement('ul')
    list.setAttribute('role', 'listbox'); list.setAttribute('aria-label', controlName(a)); list.tabIndex = -1
    let at = Math.max(0, items.findIndex(i => i.value === a.value))
    const rows = items.map((item, i) => { const li = document.createElement('li'); li.setAttribute('role', 'option'); li.id = `${a.id ?? 'cc'}-${i}`; li.textContent = item.text; li.addEventListener('mousemove', () => mark(i, false)); li.addEventListener('click', () => pick(i)); list.appendChild(li); return li })
    const mark = (i: number, scroll = true) => { at = i; rows.forEach((r, j) => r.setAttribute('aria-selected', String(j === i))); list.setAttribute('aria-activedescendant', rows[i].id); if (scroll) rows[i].scrollIntoView({ block: 'nearest' }) }
    const pick = (i: number) => { pop.close(); this.fill(items[i].value); this.field.focus({ preventScroll: true }) }
    let typed = '', typedAt = 0
    list.addEventListener('keydown', e => {
      e.stopPropagation()
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') mark(Math.max(0, Math.min(items.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1))))
      else if (e.key === 'Home') mark(0)
      else if (e.key === 'End') mark(items.length - 1)
      else if (e.key === 'Enter' || e.key === ' ') pick(at)
      else if (e.key === 'Escape') { pop.close(); this.field.focus({ preventScroll: true }) }
      else if (e.key === 'Tab') { const pos = this.getPos(); pop.close(); this.fill(items[at].value); if (pos !== undefined) focusNextControl(this.view, pos, e.shiftKey) }
      else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) { typed = Date.now() - typedAt > 800 ? e.key : typed + e.key; typedAt = Date.now(); const i = items.findIndex(x => x.text.toLowerCase().startsWith(typed.toLowerCase())); if (i >= 0) mark(i) }
      else return
      e.preventDefault()
    })
    pop.el.appendChild(list)
    list.focus({ preventScroll: true }); mark(at)
  }
  private openDates(): void {
    if (this.readOnly) { this.blocked(); return }
    const pop = this.open('q-pop-calendar'), back = () => { pop.close(); this.field.focus({ preventScroll: true }) }
    openCalendar(pop.el, controlDate(this.attrs.value), { pick: d => { back(); this.fill(isoDate(d)) }, cancel: back })
  }
  private open(className: string): Popover {
    this.popup?.close()
    this.dom.classList.add('open')
    this.field.setAttribute('aria-expanded', 'true')
    return this.popup = openPopover(this.dom.getBoundingClientRect(), className, () => { this.popup = null; this.dom.classList.remove('open'); if (this.field.hasAttribute('aria-expanded')) this.field.setAttribute('aria-expanded', 'false') })
  }

  update(node: PMNode): boolean {
    if (node.type !== this.node.type || node.attrs.controlType !== this.node.attrs.controlType) return false
    const same = node.attrs === this.node.attrs
    this.node = node
    this.render()
    if (!same) requestRelayout()
    return true
  }
  selectNode(): void { this.dom.classList.add('ProseMirror-selectednode') }
  deselectNode(): void { this.dom.classList.remove('ProseMirror-selectednode') }
  /** Keys, clicks and typing inside belong to the control. Dragging the whole control stays with the editor. */
  stopEvent(e: Event): boolean { return !/^drag|^drop/.test(e.type) }
  ignoreMutation(): boolean { return true }
  destroy(): void { pending.delete(this); this.popup?.close() }
  /** The control being filled in is the selection, so formatting and the context menu act on it. */
  private select(): void { const pos = this.getPos(), { selection } = this.view.state; if (pos !== undefined && !(selection instanceof NodeSelection && selection.from === pos)) this.view.dispatch(this.view.state.tr.setSelection(NodeSelection.create(this.view.state.doc, pos))) }
}

/** The same look without editing, for headers, footers, notes and the measurer. */
export function renderControl(node: PMNode): HTMLElement {
  const a = node.attrs as ControlAttrs, s = document.createElement('span'), text = controlText(a)
  s.className = `q-control q-control-${a.controlType}${text ? '' : ' empty'}`
  s.textContent = text || a.placeholder || '     '
  return s
}
