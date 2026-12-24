/** Citations, bibliography, tables of figures, index and table formulas. */
import { NodeSelection, type EditorState } from 'prosemirror-state'
import type { EditorView } from 'prosemirror-view'
import type { Node as PMNode } from 'prosemirror-model'
import * as core from '@core/commands'
import type { BibSource } from '@core/model/schema'
import { docAttrs } from '@core/model/document'
import type { CommandDef } from '../registry'
import { can, docState, editingState, exec, focusEditor, target } from '../focus'
import { activeNestedView } from '@renderer/util/editorBridge'
import { useUi } from '@renderer/state/ui'
import { docCmd, readOnly } from './common'
import { fieldContext } from './layout'

const open = (d: Parameters<ReturnType<typeof useUi.getState>['openDialog']>[0]) => useUi.getState().openDialog(d)

/** The open footnote/endnote editor. Citations are allowed there, but not in headers and footers. */
export function noteView(): EditorView | null {
  const v = activeNestedView()
  return v?.dom.closest('.q-note-mount') ? v : null
}
const inHeader = () => activeNestedView() !== null && noteView() === null
export const documentSources = (state: EditorState = docState()): BibSource[] => core.bibliographyOf(docAttrs(state.doc).settings).sources
export const citationStyle = (state: EditorState = docState()): string => core.bibliographyOf(docAttrs(state.doc).settings).style

export function canCite(): boolean { return !readOnly() && !inHeader() && editingState().selection.$from.parent.inlineContent && can(core.insertText('x'), 'text') }

/** Insert a citation where the user is typing: the body, or the note being edited. */
export function insertCitationCode(code: core.CitationCode, sources: Partial<BibSource>[] = []): boolean {
  const note = noteView()
  if (!note) return exec(core.insertCitation(code, { sources }))
  if (sources.length) exec(core.addSources(sources), false)
  return core.insertCitation(code, { inline: true, mainDoc: docState().doc })(note.state, note.dispatch, note)
}
/** Citation at the cursor, in the body or the open note. */
export const currentCitation = (): ReturnType<typeof core.citationAt> => inHeader() ? null : core.citationAt(target('text').state)
export function changeCitation(code: core.CitationCode): boolean {
  const at = currentCitation(), note = noteView()
  if (!at) return false
  if (!note) return exec(core.setCitation(at.pos, code))
  // The note's own copy of the settings can be older than the document's, so format against the document.
  const shown = core.previewCitation(docState().doc, code)
  note.dispatch(note.state.tr.setNodeMarkup(at.pos, undefined, { ...at.node.attrs, instruction: core.buildCitation(code), ...(shown ?? {}) }))
  return true
}

/** Generated list that is selected, or that the cursor sits right after or before. */
export function selectedList(kind?: core.ListKind, state: EditorState = docState()): { node: PMNode; pos: number } | null {
  const sel = state.selection
  return sel instanceof NodeSelection && sel.node.type.name === 'toc' && (!kind || sel.node.attrs.kind === kind) ? { node: sel.node, pos: sel.from } : null
}
export const listDialog = (node: PMNode): Parameters<typeof open>[0] | null => {
  const id = node.attrs.id as string
  return node.attrs.kind === 'figures' ? { type: 'tableOfFigures', id } : node.attrs.kind === 'index' ? { type: 'index', id } : node.attrs.kind === 'bibliography' ? null : { type: 'toc', id }
}
export function indexMarkAt(state: EditorState = docState()): { pos: number; mark: core.IndexMark } | null {
  const { $from } = state.selection
  for (const p of [$from.pos, $from.pos - ($from.nodeBefore?.nodeSize ?? 0)]) {
    const n = p >= 0 ? state.doc.nodeAt(p) : null, mark = n?.type.name === 'field' && n.attrs.fieldType === 'XE' ? core.parseIndexMark(n.attrs.instruction) : null
    if (mark) return { pos: p, mark }
  }
  return null
}

export function referenceCommands(): CommandDef[] {
  const doc = (def: CommandDef): CommandDef => ({ doc: true, ...def })
  return [
    doc({ id: 'references.insertCitation', label: 'Insert Citation…', run: arg => {
      if (typeof arg === 'string') insertCitationCode({ items: [{ tag: arg }] })
      else open(documentSources().length ? { type: 'citation' } : { type: 'source', insert: true })
    }, enabled: canCite }),
    doc({ id: 'references.newSource', label: 'Add New Source…', run: () => open({ type: 'source', insert: true }), enabled: canCite }),
    doc({ id: 'references.newPlaceholder', label: 'Add New Placeholder…', run: () => open({
      type: 'prompt', title: 'Placeholder Name', label: 'Type the tag name for the source, using letters and numbers only:', value: core.nextPlaceholder(docState().doc),
      onOk: name => {
        const note = noteView()
        const tag = name.replace(/[^\p{L}\p{N}_-]/gu, '')
        if (!tag) return
        if (!note) exec(core.insertCitationPlaceholder(tag))
        else {
          const existing = documentSources().find(s => s.tag.toLowerCase() === tag.toLowerCase())
          insertCitationCode({ items: [{ tag: existing?.tag ?? tag }] }, existing ? [] : [{ tag, type: 'Misc', authors: [], title: '', fields: {} }])
        }
      }
    }), enabled: canCite }),
    doc({ id: 'references.manageSources', label: 'Manage Sources…', run: () => open({ type: 'manageSources' }), enabled: () => !readOnly() }),
    docCmd('references.citationStyle', 'Citation Style', arg => core.setCitationStyle(String(arg ?? 'apa')), { choices: () => core.BIB_STYLES.map(s => ({ label: s.label, arg: s.id })) }),
    docCmd('references.insertBibliography', 'Insert Bibliography', arg => core.insertBibliography(arg === 'none' ? null : typeof arg === 'string' ? arg : undefined)),
    doc({ id: 'references.editCitation', label: 'Edit Citation…', run: () => open({ type: 'citation', edit: true }), enabled: () => !readOnly() && currentCitation() !== null }),
    doc({ id: 'references.editSource', label: 'Edit Source…', run: arg => {
      const tag = typeof arg === 'string' ? arg : currentCitation()?.code.items[0]?.tag
      if (tag) open({ type: 'source', tag })
    }, enabled: arg => !readOnly() && (typeof arg === 'string' || currentCitation() !== null) }),
    doc({ id: 'references.citationToText', label: 'Convert Citation to Static Text', run: () => { const c = currentCitation(); if (c) { const t = target('text'); core.citationToText(c.pos)(t.state, t.dispatch); focusEditor() } }, enabled: () => !readOnly() && currentCitation() !== null }),
    doc({ id: 'references.insertTableOfFigures', label: 'Insert Table of Figures…', run: () => open({ type: 'tableOfFigures', id: selectedList('figures')?.node.attrs.id }), enabled: () => !readOnly() && can(core.insertTableOfFigures({})) }),
    doc({ id: 'references.markIndexEntry', label: 'Mark Index Entry…', shortcut: 'Alt+Shift+X', run: () => open({ type: 'markIndexEntry' }), enabled: () => !readOnly() && activeNestedView() === null && docState().selection.$to.parent.inlineContent }),
    doc({ id: 'references.editIndexEntry', label: 'Edit Index Entry…', run: () => { const m = indexMarkAt(); if (m) open({ type: 'markIndexEntry', pos: m.pos }) }, enabled: () => !readOnly() && indexMarkAt() !== null }),
    doc({ id: 'references.insertIndex', label: 'Insert Index…', run: () => open({ type: 'index', id: selectedList('index')?.node.attrs.id }), enabled: () => !readOnly() && can(core.insertIndex({ columns: 1 })) }),
    doc({ id: 'references.editList', label: 'Edit List…', run: () => { const l = selectedList(), d = l && listDialog(l.node); if (d) open(d) }, enabled: () => { const l = selectedList(); return !readOnly() && l !== null && listDialog(l.node) !== null } }),
    docCmd('references.addText', 'Add Text', arg => core.applyStyle(Number(arg) >= 1 ? `Heading${Number(arg)}` : 'Normal')),
    docCmd('references.updateList', 'Update Field', () => (s, d) => core.updateToc(fieldContext().pageOfPos ?? undefined, fieldContext().displayPageOfPos)(s, d)),
    docCmd('references.removeList', 'Remove List', () => (s, d) => { const l = selectedList(undefined, s); return l ? core.deleteBlocks([l.node.attrs.id])(s, d) : false }),
    { id: 'table.formula', label: 'Formula…', doc: true, run: () => open({ type: 'formula' }), enabled: () => !readOnly() && core.isInTable(editingState()) }
  ]
}
