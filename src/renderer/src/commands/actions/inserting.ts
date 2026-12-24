/** Insert tab commands: breaks, tables, pictures, links, comments, header/footer, text, symbols. */
import * as core from '@core/commands'
import { schema } from '@core/model/schema'
import { sections } from '@core/model/document'
import { run, type CommandDef } from '../registry'
import { choosePictures, readPicture } from '@renderer/pictures/readPicture'
import { selectInserted } from './visual'
import { can, docState, exec } from '../focus'
import { commentsReadOnly, dialogCmd, docCmd, markRangeAt, readOnly, selectRange, uiCmd } from './common'
import { selectedList } from './references'
import { toast, useUi } from '@renderer/state/ui'
import { useEditorView } from '@renderer/editor/viewState'

/** Open a file picker for pictures and insert the chosen one(s) at the cursor. */
export async function pickPicture(): Promise<void> {
  for (const file of await choosePictures(true)) {
    try { const img = await readPicture(file); exec(selectInserted(core.insertImage(img)), true, 'text') } catch (e) { toast(e instanceof Error ? e.message : String(e)) }
  }
}

/** Edit the header/footer of the section at the cursor (editor shows the editing session). */
/** A comment or note belongs to the text: not while a header or footer is open, where it would land at the hidden cursor. */
const inBody = () => !useEditorView.getState().headerFooter

export function editHeaderFooter(kind: 'header' | 'footer'): void {
  const state = docState()
  const sec = core.sectionAt(state)
  const id = (sec?.node.attrs.id as string | undefined) ?? sections(state.doc)[0]?.attrs.id
  if (!id) return
  useEditorView.getState().set({ headerFooter: { sectionId: id, kind, variant: 'default' } })
}

export function removeLink(): boolean {
  const r = markRangeAt('link')
  const state = docState()
  if (r) { selectRange(r.from, r.to, false) }
  else if (state.selection.empty) return false
  return exec(core.removeFormat('link'))
}

export const SYMBOLS_QUICK = ['©', '®', '™', '€', '£', '¥', '°', '±', '≠', '≤', '≥', '÷', '×', '∞', 'µ', 'α', 'β', 'π', 'Ω', '∑', '√', '→', '←', '•', '…', '—', '–', '§', '¶', '½']

export function insertingCommands(): CommandDef[] {
  return [
    docCmd('insert.pageBreak', 'Page Break', () => core.insertPageBreak(), { shortcut: 'Mod+Enter' }),
    { id: 'insert.blankPage', label: 'Blank Page', doc: true, run: () => { exec(core.insertBlankPage) }, enabled: () => !readOnly() && can(core.insertBlankPage) },
    docCmd('insert.columnBreak', 'Column Break', () => core.insertLineBreak('column'), { shortcut: 'Mod+Shift+Enter' }),
    docCmd('insert.lineBreak', 'Text Wrapping Break', () => core.insertLineBreak('line')),
    docCmd('insert.sectionBreak', 'Section Break', arg => core.insertSectionBreak((['nextPage', 'continuous', 'evenPage', 'oddPage'].includes(String(arg)) ? arg : 'nextPage') as 'nextPage')),
    { id: 'insert.table', label: 'Table…', doc: true, run: arg => {
      const a = arg as { rows?: number; cols?: number; styleId?: string; header?: boolean } | undefined
      if (a?.rows && a?.cols) exec(core.insertTable(a.rows, a.cols, { styleId: a.styleId, header: a.header }))
      else useUi.getState().openDialog({ type: 'insertTable' })
    }, enabled: () => !readOnly() && can(core.insertTable(1, 1)) },
    dialogCmd('insert.textToTable', 'Convert Text to Table…', { type: 'textToTable' }, { enabled: () => !readOnly() && !docState().selection.empty }),
    { id: 'insert.image', label: 'Pictures…', doc: true, run: pickPicture, enabled: () => !readOnly() && core.paragraphAt(docState()) !== null },
    { id: 'insert.shape', label: 'Shapes', doc: true, run: arg => { if (typeof arg === 'string') exec(selectInserted(core.insertShape(arg, arg === 'textBox' ? { fill: '#ffffff', stroke: '#000000' } : {})), true, 'text'); else useUi.getState().openDialog({ type: 'shape' }) }, enabled: () => !readOnly() && can(core.insertShape('rect', {})) },
    dialogCmd('insert.chart', 'Chart…', { type: 'chart' }, { enabled: () => !readOnly() && can(core.insertChart({ chartType: 'column', categories: ['A'], series: [{ name: 'S1', values: [1] }] })) }),
    dialogCmd('insert.link', 'Link…', { type: 'link' }, { shortcut: 'Mod+K', enabled: () => !readOnly() && core.paragraphAt(docState()) !== null }),
    { id: 'insert.removeLink', label: 'Remove Link', doc: true, run: () => { removeLink() }, enabled: () => !readOnly() && Boolean(core.formattingAt(docState()).link) },
    { id: 'insert.openLink', label: 'Open Link', run: () => {
      const href = core.formattingAt(docState()).link
      if (!href) return
      if (href.startsWith('#')) { goToBookmark(href.slice(1)); return }
      if (/^(https?:|mailto:|tel:)/i.test(href)) window.open(href, '_blank', 'noopener')
    }, enabled: () => Boolean(core.formattingAt(docState()).link) },
    dialogCmd('insert.bookmark', 'Bookmark…', { type: 'bookmark' }, { enabled: () => !readOnly() && can(core.insertBookmark('x')) }),
    { id: 'insert.comment', label: 'New Comment', doc: true, shortcut: 'Mod+Alt+M', run: () => { useUi.getState().set({ rightPane: 'comments', composingComment: true }) },
      enabled: () => inBody() && !commentsReadOnly() && core.paragraphAt(docState()) !== null },
    docCmd('insert.footnote', 'Insert Footnote', () => core.insertNote('footnote'), { shortcut: 'Mod+Alt+F', enabled: () => inBody() && !readOnly() && can(core.insertNote('footnote')) }),
    docCmd('insert.endnote', 'Insert Endnote', () => core.insertNote('endnote'), { shortcut: 'Mod+Alt+D', enabled: () => inBody() && !readOnly() && can(core.insertNote('endnote')) }),
    uiCmd('insert.header', 'Edit Header', () => editHeaderFooter('header'), { enabled: () => !readOnly() }),
    uiCmd('insert.footer', 'Edit Footer', () => editHeaderFooter('footer'), { enabled: () => !readOnly() }),
    { id: 'insert.pageNumber', label: 'Page Number', doc: true, run: arg => {
      if (arg === 'header' || arg === 'footer') {
        useEditorView.getState().set({ headerFooter: null })
        if (!exec(core.insertPageNumberIn(arg === 'header' ? 'headers' : 'footers'), false)) toast(`The ${arg} already shows the page number.`)
        editHeaderFooter(arg); return
      }
      exec(core.insertPageNumber(typeof arg === 'string' ? arg : undefined), true, 'text')
    }, enabled: () => !readOnly() && can(core.insertPageNumber()) },
    dialogCmd('insert.dateTime', 'Date & Time…', { type: 'dateTime' }, { enabled: () => !readOnly() && can(core.insertDateTime('M/d/yyyy', false)) }),
    dialogCmd('insert.field', 'Field…', { type: 'field' }, { enabled: () => !readOnly() && can(core.insertField('PAGE')) }),
    { id: 'insert.symbol', label: 'Symbol', doc: true, run: arg => { if (typeof arg === 'string') exec(core.insertText(arg)); else useUi.getState().openDialog({ type: 'symbol' }) }, enabled: () => !readOnly() && can(core.insertText('x')) },
    dialogCmd('insert.equation', 'Equation…', { type: 'equation' }, { enabled: () => !readOnly() && can(core.insertEquation('x', false)) }),
    docCmd('insert.horizontalRule', 'Horizontal Line', () => core.insertHorizontalRule()),
    { id: 'insert.toc', label: 'Table of Contents', doc: true, run: arg => {
      if (arg === 'custom') { useUi.getState().openDialog({ type: 'toc', id: selectedList('toc')?.node.attrs.id }); return }
      const a = (arg ?? {}) as { levels?: number; title?: string }
      exec(core.insertToc({ levels: a.levels ?? 3, title: a.title ?? 'Contents' }))
    }, enabled: () => !readOnly() && can(core.insertToc({})) },
    dialogCmd('insert.caption', 'Insert Caption…', { type: 'caption' }, { enabled: () => !readOnly() && can(core.insertCaption('Figure', '', 'below')) }),
    { id: 'insert.textBox', label: 'Text Box', doc: true, run: () => { exec(selectInserted(core.insertShape('textBox', { width: 180, height: 72, fill: '#ffffff', stroke: '#000000' })), true, 'text'); run('picture.editText') }, enabled: () => !readOnly() && can(core.insertShape('textBox', {})) },
    docCmd('insert.dropCap', 'Drop Cap', arg => core.setParagraphAttrs({ dropCap: arg === 'none' || !arg ? null : { lines: 3, type: arg === 'margin' ? 'margin' : 'drop' } }))
  ]
}

/** Move the cursor to a bookmark by name. */
export function goToBookmark(name: string): boolean {
  let pos = -1
  docState().doc.descendants((node, p) => { if (pos < 0 && node.type === schema.nodes.bookmark && node.attrs.name === name) pos = p; return pos < 0 })
  if (pos < 0) { toast(`Bookmark "${name}" not found.`); return false }
  selectRange(pos)
  return true
}
