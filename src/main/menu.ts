import { app, BrowserWindow, Menu, type MenuItemConstructorOptions } from 'electron'
import type { AppCommand } from '../shared/appCommands'
import { getRecentFiles, openInWindow } from './io/session'
import { checkForUpdatesNow } from './updater'
import { menuAccelerator } from './windows/workspace'

const mac = process.platform === 'darwin'
const labels: Partial<Record<AppCommand, string>> = {
  'file.new': 'New Document', 'file.open': 'Open…', 'file.save': 'Save', 'file.saveAs': 'Save As…', 'file.exportPdf': 'Export as PDF…', 'file.export': 'Export…',
  'file.saveAsTemplate': 'Save as Template…', 'file.versionHistory': 'Version History…', 'file.encrypt': 'Encrypt with Password…', 'file.inspect': 'Inspect Document…',
  'file.print': 'Print…', 'file.pageSetup': 'Page Setup…', 'file.properties': 'Properties…', 'file.close': 'Close Window',
  'edit.pasteSpecial': 'Paste Special…', 'edit.pasteText': 'Paste and Match Formatting', 'edit.find': 'Find…', 'edit.replace': 'Replace…', 'edit.goTo': 'Go To…',
  'view.printLayout': 'Print Layout', 'view.webLayout': 'Web Layout', 'view.readMode': 'Read Mode', 'view.zoomIn': 'Zoom In', 'view.zoomOut': 'Zoom Out', 'view.zoomReset': 'Actual Size',
  'view.toggleRuler': 'Ruler', 'view.toggleNavigation': 'Navigation Pane', 'view.toggleFormattingMarks': 'Show Formatting Marks', 'view.toggleComments': 'Comments Pane', 'view.toggleClaude': 'Claude Panel',
  'insert.pageBreak': 'Page Break', 'insert.sectionBreak': 'Section Break…', 'insert.table': 'Table…', 'insert.image': 'Picture…', 'insert.shape': 'Shape', 'insert.chart': 'Chart…', 'insert.link': 'Link…', 'insert.bookmark': 'Bookmark…',
  'insert.comment': 'New Comment', 'insert.footnote': 'Footnote', 'insert.endnote': 'Endnote', 'insert.header': 'Header', 'insert.footer': 'Footer', 'insert.pageNumber': 'Page Numbers…', 'insert.dateTime': 'Date & Time…',
  'insert.symbol': 'Symbol…', 'insert.equation': 'Equation', 'insert.horizontalRule': 'Horizontal Line', 'insert.toc': 'Table of Contents', 'insert.caption': 'Caption…', 'insert.field': 'Field…',
  'format.font': 'Font…', 'format.paragraph': 'Paragraph…', 'format.superscript': 'Superscript', 'format.subscript': 'Subscript', 'format.clear': 'Clear Formatting', 'format.bullets': 'Bullets', 'format.numbering': 'Numbering',
  'format.alignLeft': 'Align Left', 'format.alignCenter': 'Center', 'format.alignRight': 'Align Right', 'format.justify': 'Justify', 'format.increaseIndent': 'Increase Indent', 'format.decreaseIndent': 'Decrease Indent',
  'format.growFont': 'Grow Font', 'format.shrinkFont': 'Shrink Font', 'format.styles': 'Styles…', 'format.columns': 'Columns…', 'format.borders': 'Borders and Shading…', 'format.changeCase': 'Change Case',
  'layout.margins': 'Margins…', 'layout.orientation': 'Orientation', 'layout.size': 'Paper Size…',
  'review.wordCount': 'Word Count…', 'review.spelling': 'Spelling and Grammar', 'review.trackChanges': 'Track Changes', 'review.acceptChange': 'Accept Change', 'review.rejectChange': 'Reject Change',
  'review.acceptAll': 'Accept All Changes', 'review.rejectAll': 'Reject All Changes', 'review.nextChange': 'Next Change', 'review.previousChange': 'Previous Change', 'review.nextComment': 'Next Comment', 'review.previousComment': 'Previous Comment',
  'references.updateToc': 'Update Table of Contents', 'references.updateFields': 'Update Fields',
  'app.search': 'Search Commands…', 'help.open': 'Mythra Quill Help', 'help.shortcuts': 'Keyboard Shortcuts', 'help.whatsNew': 'What’s New', 'app.customizeKeyboard': 'Customize Keyboard…',
  'view.outline': 'Outline', 'view.focusMode': 'Focus Mode', 'view.multiplePages': 'Multiple Pages', 'edit.repeat': 'Repeat', 'window.sideBySide': 'View Side by Side', 'window.arrangeAll': 'Arrange All',
  'references.insertCitation': 'Citation…', 'references.manageSources': 'Manage Sources…', 'references.insertBibliography': 'Bibliography', 'references.insertTableOfFigures': 'Table of Figures…', 'references.markIndexEntry': 'Mark Index Entry…', 'references.insertIndex': 'Index…', 'table.formula': 'Table Formula…',
  'claude.newChat': 'New Claude Chat', 'claude.focus': 'Ask Claude', 'app.settings': 'Settings…',
  'review.thesaurus': 'Thesaurus', 'review.readAloud': 'Read Aloud', 'review.language': 'Language…', 'review.autoCorrect': 'AutoCorrect Options…', 'insert.quickParts': 'Quick Parts…',
  'mailings.envelopes': 'Envelopes…', 'mailings.labels': 'Labels…', 'mailings.useList': 'Use an Existing List…', 'mailings.newList': 'Type a New List…', 'mailings.editList': 'Edit Recipient List…', 'mailings.insertField': 'Insert Merge Field…', 'mailings.preview': 'Preview Results', 'mailings.finish': 'Finish & Merge…',
  'review.restrictEditing': 'Restrict Editing…', 'review.markFinal': 'Mark as Final',
  'insert.coverPage': 'Cover Page', 'insert.blankPage': 'Blank Page', 'insert.icons': 'Icons…', 'insert.diagram': 'Diagram…', 'insert.wordArt': 'WordArt', 'insert.textBox': 'Text Box',
  'design.pageBorders': 'Page Borders…', 'design.customColors': 'Theme Colors…', 'design.customFonts': 'Theme Fonts…', 'picture.compress': 'Compress Pictures…',
  'claude.write': 'Write with Claude…', 'claude.improve': 'Improve Writing', 'claude.proofread': 'Fix Spelling and Grammar', 'review.compare': 'Compare Documents…', 'review.combine': 'Combine Documents…', 'review.accessibility': 'Check Accessibility'
}
const accelerators: Partial<Record<AppCommand, string>> = {
  'file.new': 'CmdOrCtrl+N', 'file.open': 'CmdOrCtrl+O', 'file.save': 'CmdOrCtrl+S', 'file.saveAs': 'CmdOrCtrl+Shift+S', 'file.print': 'CmdOrCtrl+P', 'file.close': 'CmdOrCtrl+W',
  'edit.undo': 'CmdOrCtrl+Z', 'edit.redo': mac ? 'Cmd+Shift+Z' : 'Ctrl+Y', 'edit.cut': 'CmdOrCtrl+X', 'edit.copy': 'CmdOrCtrl+C', 'edit.paste': 'CmdOrCtrl+V', 'edit.selectAll': 'CmdOrCtrl+A',
  'edit.pasteText': mac ? 'Cmd+Alt+Shift+V' : 'Ctrl+Alt+Shift+V', 'edit.pasteSpecial': mac ? 'Cmd+Ctrl+V' : 'Ctrl+Alt+V', 'edit.find': 'CmdOrCtrl+F', 'edit.replace': mac ? 'Cmd+Shift+H' : 'Ctrl+H', 'edit.goTo': 'CmdOrCtrl+G',
  'edit.repeat': 'F4', 'help.open': 'F1', 'app.search': mac ? 'Cmd+Shift+P' : 'Alt+Q',
  'format.bold': 'CmdOrCtrl+B', 'format.italic': 'CmdOrCtrl+I', 'format.underline': 'CmdOrCtrl+U', 'format.superscript': 'CmdOrCtrl+Shift+=', 'format.subscript': 'CmdOrCtrl+=',
  'format.font': 'CmdOrCtrl+D', 'format.alignLeft': 'CmdOrCtrl+L', 'format.alignCenter': 'CmdOrCtrl+E', 'format.alignRight': 'CmdOrCtrl+R', 'format.justify': 'CmdOrCtrl+J',
  ...(mac ? {} : { 'format.increaseIndent': 'Ctrl+M', 'format.decreaseIndent': 'Ctrl+Shift+M' }),
  'format.growFont': 'CmdOrCtrl+]', 'format.shrinkFont': 'CmdOrCtrl+[',
  'references.markIndexEntry': mac ? 'Cmd+Alt+Shift+X' : 'Alt+Shift+X',
  'insert.pageBreak': 'CmdOrCtrl+Return', 'insert.link': 'CmdOrCtrl+K', 'insert.comment': 'CmdOrCtrl+Alt+M', 'insert.footnote': 'CmdOrCtrl+Alt+F', 'insert.endnote': 'CmdOrCtrl+Alt+D',
  'view.zoomIn': 'CmdOrCtrl+Alt+=', 'view.zoomOut': 'CmdOrCtrl+-', 'view.zoomReset': 'CmdOrCtrl+0', 'view.toggleFormattingMarks': 'CmdOrCtrl+Shift+8', 'view.toggleClaude': 'CmdOrCtrl+Shift+L',
  'review.trackChanges': 'CmdOrCtrl+Shift+E', 'review.spelling': 'F7', 'review.wordCount': 'CmdOrCtrl+Shift+G', 'app.settings': 'CmdOrCtrl+,',
  'review.thesaurus': 'Shift+F7', 'review.readAloud': 'Ctrl+Alt+Space',
  'claude.write': 'CmdOrCtrl+Shift+J'
}
/** Default menu shortcuts by command, for the renderer's tooltips and the Customize Keyboard dialog. */
export const defaultAccelerators = (): Record<string, string> => ({ ...accelerators })
const STANDARD_EDIT: AppCommand[] = ['edit.undo', 'edit.redo', 'edit.cut', 'edit.copy', 'edit.paste', 'edit.selectAll', 'edit.delete']
/** No edit roles: menu clicks and platform-consumed accelerators have one route.
 * UI MUST check focused editable elements before document actions. On Windows/Linux
 * registerAccelerator:false lets standard edit keydowns reach the renderer (ProseMirror
 * and text fields handle them natively). On macOS a consumed menu equivalent arrives ONLY
 * as app:command; dispatch it to the focused editor/input there. Never run it twice.
 */
export function sendCommand(command: AppCommand): void {
  BrowserWindow.getFocusedWindow()?.webContents.send('app:command', command)
}
function item(command: AppCommand): MenuItemConstructorOptions {
  const word = command.split('.')[1].replace(/([a-z])([A-Z])/g, '$1 $2')
  return { label: labels[command] ?? word[0].toUpperCase() + word.slice(1), accelerator: menuAccelerator(command, accelerators[command]), registerAccelerator: !STANDARD_EDIT.includes(command), click: () => sendCommand(command) }
}
const sep: MenuItemConstructorOptions = { type: 'separator' }
const items = (...commands: (AppCommand | '-')[]): MenuItemConstructorOptions[] => commands.map(c => c === '-' ? sep : item(c))

export function installMenu(createWindow: () => BrowserWindow): void {
  const recent = getRecentFiles()
  const openRecent: MenuItemConstructorOptions = { label: 'Open Recent', submenu: recent.length ? recent.map(path => ({ label: path, click: () => openInWindow(BrowserWindow.getFocusedWindow() ?? createWindow(), path) })) : [{ label: 'No Recent Files', enabled: false }] }
  const file: MenuItemConstructorOptions[] = [...items('file.new', 'file.open'), openRecent, sep, ...items('file.save', 'file.saveAs', 'file.saveAsTemplate', 'file.exportPdf', 'file.export', '-', 'file.versionHistory', 'file.encrypt', 'file.inspect', '-', 'file.pageSetup', 'file.print', '-', 'file.properties', 'file.close')]
  const template: MenuItemConstructorOptions[] = []
  const checkUpdates: MenuItemConstructorOptions = { label: 'Check for Updates…', click: () => { void checkForUpdatesNow() } }
  if (mac) template.push({ label: app.name, submenu: [{ role: 'about' }, checkUpdates, sep, item('app.settings'), sep, { role: 'services' }, sep, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, sep, { role: 'quit' }] })
  else file.push(sep, { label: 'Exit', accelerator: 'Alt+F4', click: () => app.quit() })
  template.push(
    { label: 'File', submenu: file },
    { label: 'Edit', submenu: [...items('edit.undo', 'edit.redo', 'edit.repeat', '-', 'edit.cut', 'edit.copy', 'edit.paste', 'edit.pasteText', 'edit.pasteSpecial', 'edit.delete', 'edit.selectAll', '-', 'edit.find', 'edit.replace', 'edit.goTo'), sep, item('app.customizeKeyboard'), ...(!mac ? [item('app.settings')] : [])] },
    { label: 'View', submenu: [...items('view.printLayout', 'view.webLayout', 'view.outline', 'view.readMode', 'view.focusMode', 'view.multiplePages', '-', 'view.toggleRuler', 'view.toggleNavigation', 'view.toggleComments', 'view.toggleFormattingMarks', 'view.toggleClaude', '-', 'view.zoomIn', 'view.zoomOut', 'view.zoomReset'), sep, { role: 'togglefullscreen' }, ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' as const }])] },
    { label: 'Insert', submenu: items('insert.coverPage', 'insert.blankPage', 'insert.pageBreak', 'insert.sectionBreak', '-', 'insert.table', 'insert.image', 'insert.shape', 'insert.icons', 'insert.diagram', 'insert.chart', 'insert.textBox', 'insert.wordArt', '-', 'insert.link', 'insert.bookmark', 'insert.comment', '-', 'insert.header', 'insert.footer', 'insert.pageNumber', '-', 'insert.footnote', 'insert.endnote', 'insert.caption', 'insert.toc', '-', 'insert.quickParts', 'insert.dateTime', 'insert.field', 'insert.symbol', 'insert.equation', 'insert.horizontalRule') },
    { label: 'References', submenu: items('insert.toc', 'references.insertTableOfFigures', 'references.insertBibliography', '-', 'references.insertCitation', 'references.manageSources', '-', 'references.markIndexEntry', 'references.insertIndex', '-', 'table.formula', '-', 'references.updateToc', 'references.updateFields') },
    { label: 'Format', submenu: [...items('format.font', 'format.paragraph', 'format.styles', '-', 'format.bold', 'format.italic', 'format.underline', 'format.strike', 'format.superscript', 'format.subscript', 'format.changeCase', 'format.growFont', 'format.shrinkFont', 'format.clear', '-', 'format.bullets', 'format.numbering', 'format.increaseIndent', 'format.decreaseIndent', '-', 'format.alignLeft', 'format.alignCenter', 'format.alignRight', 'format.justify', '-', 'format.borders', 'format.columns'), sep, { label: 'Layout', submenu: items('layout.margins', 'layout.orientation', 'layout.size') }, { label: 'Design', submenu: items('design.customColors', 'design.customFonts', 'design.pageBorders') }, item('picture.compress')] },
    { label: 'Review', submenu: items('review.spelling', 'review.thesaurus', 'review.wordCount', 'review.readAloud', '-', 'review.language', 'review.autoCorrect', '-', 'review.trackChanges', 'review.acceptChange', 'review.rejectChange', 'review.acceptAll', 'review.rejectAll', 'review.previousChange', 'review.nextChange', '-', 'insert.comment', 'review.previousComment', 'review.nextComment', '-', 'review.compare', 'review.combine', 'review.accessibility', '-', 'review.restrictEditing', 'review.markFinal') },
    { label: 'Mailings', submenu: items('mailings.envelopes', 'mailings.labels', '-', 'mailings.useList', 'mailings.newList', 'mailings.editList', '-', 'mailings.insertField', 'mailings.preview', '-', 'mailings.finish') },
    { label: 'Claude', submenu: items('claude.write', 'claude.improve', 'claude.proofread', '-', 'claude.focus', 'claude.newChat', 'view.toggleClaude') },
    { label: 'Window', submenu: [{ role: 'minimize' }, { role: 'zoom' }, ...(mac ? [sep, { role: 'front' as const }] : []), { label: 'New Window', click: () => createWindow() }, ...items('window.arrangeAll', 'window.sideBySide')] },
    { label: 'Help', submenu: [...items('help.open', 'app.search', 'help.shortcuts', 'help.whatsNew'), ...(mac ? [] : [sep, checkUpdates]), { label: 'About Mythra Quill', click: () => app.showAboutPanel() }] }
  )
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}
