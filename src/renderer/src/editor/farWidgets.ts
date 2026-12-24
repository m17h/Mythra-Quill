/**
 * Headers, footers, gaps and footnotes drawn between pages are positioned layers, and the browser revisits all
 * of them on every keystroke. In long documents those far from the visible part are taken out of rendering.
 * That cannot move anything: the drawn part (.q-pbw-inner) is absolutely positioned inside a box whose height
 * is set explicitly. They come back before they can be seen (checked on scroll, which runs before painting),
 * always exist for the page with the caret (the ruler measures it) and while a header or footer is edited, and
 * print and PDF ignore the class (editor.css).
 */
import type { EditorView } from 'prosemirror-view'
import { shownWidgets } from './blockMeasure'
import { viewOptions } from './options'

/** Client px beyond the visible part: hidden further away than HIDE, shown again closer than SHOW. */
const HIDE = 4000, SHOW = 3000
/** Documents with fewer page breaks gain nothing. */
const MIN_WIDGETS = 30
const FAR = 'q-far'

export class FarWidgets {
  private hidden = new Set<HTMLElement>()
  private scroller: HTMLElement | null = null
  private lastTop = 0
  private caretPage = -1
  constructor(private view: EditorView) {}

  private onScroll = () => { if (this.scroller && Math.abs(this.scroller.scrollTop - this.lastTop) > 500) this.update() }

  /** Look at every widget again (after pagination, zoom or a longer scroll). */
  update(): void {
    const view = this.view
    if (view.isDestroyed) return
    const scroller = view.dom.closest<HTMLElement>('.q-scroll')
    if (scroller !== this.scroller) {
      this.scroller?.removeEventListener('scroll', this.onScroll)
      this.scroller = scroller
      scroller?.addEventListener('scroll', this.onScroll, { passive: true })
    }
    const widgets = shownWidgets(view)
    const options = viewOptions(view.state)
    if (!scroller || widgets.size < MIN_WIDGETS || options.mode !== 'print' || options.hfEditing) { this.showAll(); return }
    this.lastTop = scroller.scrollTop
    const box = scroller.getBoundingClientRect()
    const show: HTMLElement[] = [], hide: HTMLElement[] = []
    for (const w of widgets) {
      const r = w.getBoundingClientRect(), hidden = this.hidden.has(w)
      const away = Math.max(box.top - r.bottom, r.top - box.bottom)
      const far = away > (hidden ? SHOW : HIDE) && !this.atCaret(w)
      if (far !== hidden) (far ? hide : show).push(w)
    }
    show.forEach(w => this.set(w, false))
    hide.forEach(w => this.set(w, true))
    for (const w of this.hidden) if (!w.isConnected) this.hidden.delete(w)
  }

  /** The caret moved to page `index`. */
  setCaretPage(index: number): void {
    if (index === this.caretPage) return
    this.caretPage = index
    for (const w of this.hidden) if (this.atCaret(w)) this.set(w, false)
  }
  private atCaret(w: HTMLElement): boolean { return w.dataset.pageAfter === String(this.caretPage) }

  private set(w: HTMLElement, far: boolean): void {
    if (far) this.hidden.add(w); else this.hidden.delete(w)
    for (const inner of Array.from(w.querySelectorAll('.q-pbw-inner'))) inner.classList.toggle(FAR, far)
  }
  showAll(): void { for (const w of [...this.hidden]) this.set(w, false) }
  destroy(): void { this.scroller?.removeEventListener('scroll', this.onScroll) }
}
