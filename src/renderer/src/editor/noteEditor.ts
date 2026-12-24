/** Inline footnote/endnote body editor: a nested editor in a popover; closing writes the `content` attr. */
import type { EditorView } from 'prosemirror-view'
import { openPopover } from './popover'
import { refreshCitations } from '@core/commands/citations'
import { createNestedEditor, type NestedEditor } from './nestedEditor'
import { noteNumbers, noteLabel } from './layout/pure'
import { textLocked } from '@core/protection'

let active: { close(): void } | null = null

export function openNoteEditor(view: EditorView, pos: number, anchor: DOMRect): void {
  active?.close()
  const node = view.state.doc.nodeAt(pos)
  if (!node || node.type.name !== 'footnote') return
  const kind = node.attrs.kind === 'endnote' ? 'endnote' : 'footnote'
  const info = noteNumbers(view.state.doc).get(pos)
  let nested: NestedEditor | null = null
  const pop = openPopover(anchor, 'q-pop-note', () => {
    active = null
    if (nested) {
      const current = view.state.doc.nodeAt(pos)
      if (nested.changed() && current?.type.name === 'footnote' && current.attrs.id === node.attrs.id) {
        const tr = view.state.tr.setNodeMarkup(pos, undefined, { ...current.attrs, content: nested.blocks() })
        view.dispatch(JSON.stringify(nested.blocks()).includes('"CITATION"') || JSON.stringify(current.attrs.content).includes('"CITATION"') ? refreshCitations(tr) : tr)
      }
      nested.destroy()
    }
    view.focus()
  })
  active = pop
  const label = document.createElement('div')
  label.className = 'q-pop-label'
  label.textContent = `${kind === 'endnote' ? 'Endnote' : 'Footnote'} ${info ? noteLabel(info.number, kind) : ''} — Esc to close`
  const mount = document.createElement('div')
  mount.className = 'q-note-mount'
  pop.el.append(label, mount)
  nested = createNestedEditor(mount, node.attrs.content, view.state.doc, { defaultStyle: kind === 'endnote' ? 'EndnoteText' : 'FootnoteText', onEscape: () => pop.close(), readOnly: textLocked(view.state) })
  nested.view.focus()
}
