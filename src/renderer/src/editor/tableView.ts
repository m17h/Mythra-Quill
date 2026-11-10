/** Table node view: prosemirror-tables' TableView (colgroup from colwidth) + Word table alignment/indent/width. */
import { TableView } from 'prosemirror-tables'
import type { Node as PMNode } from 'prosemirror-model'

export class QuillTableView extends TableView {
  constructor(node: PMNode, cellMinWidth: number) {
    super(node, cellMinWidth)
    this.applyAttrs(node)
  }
  update(node: PMNode): boolean {
    if (!super.update(node)) return false
    this.applyAttrs(node)
    return true
  }
  private applyAttrs(node: PMNode): void {
    const a = node.attrs
    const t = this.table.style
    t.marginLeft = a.align === 'center' || a.align === 'right' ? 'auto' : `${Number(a.indent) || 0}pt`
    t.marginRight = a.align === 'center' ? 'auto' : '0'
    if (a.width && a.widthType === 'pct') t.width = `${Math.min(100, a.width)}%`
    this.table.dataset.style = String(a.styleId ?? '')
  }
}
