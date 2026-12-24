/**
 * Command ids dispatched from the native application menu (main process) to the
 * renderer over the 'app:command' IPC channel. The renderer UI handles them.
 * Add new ids here (append-only) when adding menu items.
 */
export const APP_COMMANDS = [
  'file.new', 'file.open', 'file.save', 'file.saveAs', 'file.exportPdf', 'file.export', 'file.print', 'file.pageSetup', 'file.properties', 'file.close',
  'edit.undo', 'edit.redo', 'edit.cut', 'edit.copy', 'edit.paste', 'edit.pasteSpecial', 'edit.pasteText',
  'edit.delete', 'edit.selectAll', 'edit.find', 'edit.replace', 'edit.goTo',
  'view.printLayout', 'view.webLayout', 'view.readMode', 'view.zoomIn', 'view.zoomOut', 'view.zoomReset',
  'view.toggleRuler', 'view.toggleNavigation', 'view.toggleFormattingMarks', 'view.toggleComments', 'view.toggleClaude',
  'insert.pageBreak', 'insert.sectionBreak', 'insert.table', 'insert.image', 'insert.shape', 'insert.chart', 'insert.link', 'insert.bookmark',
  'insert.comment', 'insert.footnote', 'insert.endnote', 'insert.header', 'insert.footer', 'insert.pageNumber', 'insert.dateTime',
  'insert.symbol', 'insert.equation', 'insert.horizontalRule', 'insert.toc', 'insert.caption', 'insert.field',
  'format.font', 'format.paragraph', 'format.bold', 'format.italic', 'format.underline', 'format.strike',
  'format.superscript', 'format.subscript', 'format.clear', 'format.bullets', 'format.numbering',
  'format.alignLeft', 'format.alignCenter', 'format.alignRight', 'format.justify',
  'format.increaseIndent', 'format.decreaseIndent', 'format.growFont', 'format.shrinkFont',
  'format.styles', 'format.columns', 'format.borders', 'format.changeCase',
  'layout.margins', 'layout.orientation', 'layout.size',
  'review.wordCount', 'review.spelling', 'review.trackChanges', 'review.acceptChange', 'review.rejectChange',
  'review.acceptAll', 'review.rejectAll', 'review.nextChange', 'review.previousChange', 'review.nextComment', 'review.previousComment',
  'references.updateToc', 'references.updateFields',
  'references.insertCitation', 'references.manageSources', 'references.insertBibliography', 'references.insertTableOfFigures', 'references.markIndexEntry', 'references.insertIndex', 'table.formula',
  'claude.newChat', 'claude.focus', 'app.settings',
  'review.thesaurus', 'review.readAloud', 'review.language', 'review.autoCorrect', 'insert.quickParts',
  'file.saveAsTemplate', 'file.encrypt', 'file.inspect', 'file.versionHistory', 'file.autoSave',
  'mailings.envelopes', 'mailings.labels', 'mailings.useList', 'mailings.newList', 'mailings.editList', 'mailings.insertField', 'mailings.preview', 'mailings.finish',
  'review.restrictEditing', 'review.markFinal',
  'insert.coverPage', 'insert.blankPage', 'insert.icons', 'insert.diagram', 'insert.wordArt', 'insert.textBox', 'design.pageBorders', 'design.customColors', 'design.customFonts', 'picture.compress',
  'app.search', 'app.customizeKeyboard', 'help.open', 'help.shortcuts', 'help.whatsNew', 'edit.repeat',
  'view.outline', 'view.focusMode', 'view.multiplePages', 'window.arrangeAll', 'window.sideBySide',
  'claude.write', 'claude.improve', 'claude.proofread', 'review.compare', 'review.combine', 'review.accessibility'
] as const

export type AppCommand = (typeof APP_COMMANDS)[number]
