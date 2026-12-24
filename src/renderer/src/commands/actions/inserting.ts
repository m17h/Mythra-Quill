/** Insert tab commands: breaks, tables, pictures, links, comments, header/footer, text, symbols. */
import * as core from '@core/commands'
import { schema } from '@core/model/schema'
import { sections } from '@core/model/document'
import type { CommandDef } from '../registry'
import { can, docState, exec } from '../focus'
import { dialogCmd, docCmd, markRangeAt, readOnly, selectRange, uiCmd } from './common'
import { selectedList } from './references'
import { toast, useUi } from '@renderer/state/ui'
import { useEditorView } from '@renderer/editor/viewState'
import { pxToPt } from '@core/model/units'

/** Read an image file as a data URL plus its natural size in points. */
export function readImageFile(file: File): Promise<{ src: string; width: number; height: number; alt: string }> {
  return new Promise((resolve, reject) => {
    if (!/^image\/(png|jpe?g|gif|webp|bmp|svg\+xml)$/i.test(file.type)) { reject(new Error('Unsupported picture format. Use PNG, JPEG, GIF, WebP, BMP or SVG.')); return }
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the picture.'))
    reader.onload = () => {
      const src = String(reader.result)
      const img = new Image()
      img.onload = () => resolve({ src, width: pxToPt(img.naturalWidth || 300), height: pxToPt(img.naturalHeight || 200), alt: file.name.replace(/\.[^.]+$/, '') })
      img.onerror = () => resolve({ src, width: 225, height: 150, alt: file.name })
      img.src = src
    }
    reader.readAsDataURL(file)
  })
}

/** Open a file picker for pictures and insert the chosen one(s) at the cursor. */
export function pickPicture(): void {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = 'image/png,image/jpeg,image/gif,image/webp,image/bmp,image/svg+xml'
  input.multiple = true
  input.onchange = async () => {
    for (const file of Array.from(input.files ?? [])) {
      try { const img = await readImageFile(file); exec(core.insertImage(img)) } catch (e) { toast(e instanceof Error ? e.message : String(e)) }
    }
  }
  input.click()
}

/** Edit the header/footer of the section at the cursor (editor shows the editing session). */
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
    { id: 'insert.blankPage', label: 'Blank Page', doc: true, run: () => { exec(core.insertPageBreak(), false); exec(core.insertPageBreak()) }, enabled: () => !readOnly() && can(core.insertPageBreak()) },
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
    { id: 'insert.shape', label: 'Shapes', doc: true, run: arg => { if (typeof arg === 'string') exec(core.insertShape(arg, {})); else useUi.getState().openDialog({ type: 'shape' }) }, enabled: () => !readOnly() && can(core.insertShape('rect', {})) },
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
      enabled: () => !readOnly() && core.paragraphAt(docState()) !== null },
    docCmd('insert.footnote', 'Insert Footnote', () => core.insertNote('footnote'), { shortcut: 'Mod+Alt+F' }),
    docCmd('insert.endnote', 'Insert Endnote', () => core.insertNote('endnote'), { shortcut: 'Mod+Alt+D' }),
    uiCmd('insert.header', 'Edit Header', () => editHeaderFooter('header'), { enabled: () => !readOnly() }),
    uiCmd('insert.footer', 'Edit Footer', () => editHeaderFooter('footer'), { enabled: () => !readOnly() }),
    { id: 'insert.pageNumber', label: 'Page Number', doc: true, run: arg => {
      if (arg === 'header' || arg === 'footer') { editHeaderFooter(arg); toast(`Editing the ${arg}: choose Page Number again to insert the number at the cursor.`); return }
      exec(core.insertPageNumber(typeof arg === 'string' ? arg : undefined))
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
    { id: 'insert.textBox', label: 'Text Box', doc: true, run: () => { exec(core.insertShape('textBox', { text: 'Text', width: 144, height: 72, fill: '#ffffff', stroke: '#000000' })) }, enabled: () => !readOnly() && can(core.insertShape('textBox', {})) },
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
