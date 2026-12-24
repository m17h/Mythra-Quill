/** Node view of a generated list. The paginator's page and column breaks inside the list are drawn here too. */
import type { Node as PMNode } from 'prosemirror-model'
import type { Decoration, EditorView, NodeView } from 'prosemirror-view'
import { docAttrs } from '@core/model/document'
import { renderGeneratedList } from '../generatedList'
import type { ListLayout } from '../layout/listLines'

const specOf = <T>(decos: readonly Decoration[], key: string): T | undefined => {
  for (const d of decos) { const v = (d.spec as Record<string, unknown>)[key]; if (v !== undefined) return v as T }
  return undefined
}

export class GeneratedListView implements NodeView {
  dom: HTMLElement
  private drawn: { node: PMNode; sheet: unknown; pages: string } | null = null
  private layoutKey = ''
  constructor(private node: PMNode, private view: EditorView, decos: readonly Decoration[], private jump: (view: EditorView, id: string) => boolean) {
    this.dom = document.createElement('div')
    this.dom.className = 'q-toc'
    this.dom.contentEditable = 'false'
    this.render(decos)
  }
  private render(decos: readonly Decoration[]): void {
    const pages = specOf<Record<string, string>>(decos, 'tocPages') ?? {}
    const layout = specOf<ListLayout>(decos, 'listLayout')
    const sheet = docAttrs(this.view.state.doc).styles
    const pagesKey = JSON.stringify(pages)
    const fresh = this.drawn?.node !== this.node || this.drawn.sheet !== sheet || this.drawn.pages !== pagesKey
    if (!fresh && this.layoutKey === (layout?.key ?? '')) return
    if (fresh) {
      const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)
      renderGeneratedList(this.dom, this.node, sheet, {
        pages, linkTitle: `${mac ? 'Cmd' : 'Ctrl'}+Click to follow link`,
        onLink: (e, target) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); e.stopPropagation(); this.jump(this.view, target) } }
      })
      this.drawn = { node: this.node, sheet, pages: pagesKey }
    }
    this.place(layout)
  }
  private place(layout: ListLayout | undefined): void {
    this.layoutKey = layout?.key ?? ''
    for (const w of Array.from(this.dom.querySelectorAll(':scope > .q-pbw'))) w.remove()
    const lines = Array.from(this.dom.children) as HTMLElement[]
    lines.forEach((line, i) => {
      const shift = layout?.shifts.find(s => i >= s.from && i < s.to)
      // Measuring switches everything marked data-shift back to its place in the flow.
      line.toggleAttribute('data-shift', Boolean(shift))
      for (const [k, v] of [['position', /position:([^;]+)/], ['left', /left:([^;]+)/], ['top', /top:([^;]+)/]] as const) line.style.setProperty(k, shift ? v.exec(shift.style)?.[1] ?? '' : '')
    })
    for (const b of layout?.breaks ?? []) { const line = lines[b.line]; if (line) this.dom.insertBefore(b.build(), line) }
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
