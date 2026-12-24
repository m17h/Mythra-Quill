/** Right-click items for citations, generated lists, formulas and index entries. */
import { NodeSelection, type EditorState } from 'prosemirror-state'
import * as core from '@core/commands'
import type { MenuItem } from '@renderer/state/ui'
import { useDoc } from '@renderer/state/doc'
import { indexMarkAt, listDialog, selectedList } from '@renderer/commands/actions/references'

const sep: MenuItem = { separator: true }
export function referenceItems(state: EditorState): MenuItem[] {
  const list = selectedList(undefined, state)
  if (list) {
    const kind = list.node.attrs.kind as core.ListKind, name = { toc: 'Table of Contents', figures: 'Table of Figures', index: 'Index', bibliography: 'Bibliography' }[kind] ?? 'List'
    return [{ label: `Update ${name}`, command: 'references.updateList' }, ...(listDialog(list.node) ? [{ label: `Edit ${name}…`, command: 'references.editList' }] : [{ label: 'Manage Sources…', command: 'references.manageSources' }]), { label: `Remove ${name}`, command: 'references.removeList' }, sep]
  }
  const citation = core.citationAt(state)
  if (citation) {
    const sources = citation.code.items.map(i => i.tag)
    return [{ label: 'Edit Citation…', command: 'references.editCitation' },
      sources.length > 1 ? { label: 'Edit Source', submenu: sources.map(t => ({ label: t, command: 'references.editSource', arg: t })) } : { label: 'Edit Source…', command: 'references.editSource', arg: sources[0] },
      { label: 'Convert Citation to Static Text', command: 'references.citationToText' }, { label: 'Update Citations and Bibliography', command: 'references.updateFields' }, sep]
  }
  if (core.isInTable(state) && core.formulaAt(state)) return [{ label: 'Edit Formula…', command: 'table.formula' }, { label: 'Update Field', command: 'references.updateFields' }, sep]
  if (indexMarkAt(state)) return [{ label: 'Edit Index Entry…', command: 'references.editIndexEntry' }, sep]
  return []
}

/** Right-clicking a field or list selects it first, so the menu is about what was clicked. */
export function selectReferenceAt(x: number, y: number): void {
  const { view } = useDoc.getState()
  if (!view || view.isDestroyed) return
  const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('.q-field, .q-toc')
  if (!el || !view.dom.contains(el) || el.closest('.q-pbw')) return
  try {
    const pos = view.posAtDOM(el, 0), at = [pos, pos - 1].find(p => p >= 0 && ['field', 'toc'].includes(view.state.doc.nodeAt(p)?.type.name ?? ''))
    if (at !== undefined && view.state.selection.from !== at) view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, at)))
  } catch { /* the element is no longer part of the document */ }
}
