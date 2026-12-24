/**
 * What command search, tooltips, the shortcuts dialog and the Quick Access Toolbar know about a command
 * beyond its ribbon label. A CommandDef may carry these fields itself (they win); this table fills them in
 * for commands whose label only makes sense inside its ribbon group. A command listed in neither place
 * still appears everywhere with its label, so features added later need nothing here.
 */
import { allCommands, getCommand, type CommandDef } from './registry'

export interface CommandInfo { title?: string; keywords?: string; description?: string; needsArg?: boolean; internal?: boolean }

const INFO: Record<string, CommandInfo> = {
  'edit.undo': { description: 'Take back the last change.' },
  'edit.redo': { description: 'Put back the change you just undid.' },
  'edit.cut': { description: 'Remove the selection and put it on the Clipboard.' },
  'edit.copy': { description: 'Put a copy of the selection on the Clipboard.' },
  'edit.paste': { description: 'Insert the contents of the Clipboard.', keywords: 'keep source formatting' },
  'edit.pasteText': { title: 'Paste: Keep Text Only', keywords: 'paste plain unformatted text match destination', description: 'Paste without any formatting.' },
  'edit.pasteMerge': { title: 'Paste: Merge Formatting', description: 'Paste using the font of the text around it.' },
  'edit.pastePicture': { title: 'Paste: As Picture', description: 'Paste the Clipboard contents as a picture.' },
  'edit.pasteSpecial': { keywords: 'paste options html unformatted', description: 'Choose how the Clipboard is pasted.' },
  'edit.delete': { title: 'Delete Selection', keywords: 'remove erase' },
  'edit.selectAll': { description: 'Select everything in the document.' },
  'edit.find': { keywords: 'search navigation look for', description: 'Search for text in the document.' },
  'edit.advancedFind': { keywords: 'search options wildcards format special', description: 'Find by formatting, wildcards or special characters.' },
  'edit.replace': { keywords: 'find substitute swap change all', description: 'Find text and replace it with something else.' },
  'edit.goTo': { keywords: 'jump page section bookmark', description: 'Jump to a page, heading, bookmark, comment or table.' },
  'edit.formatPainter': { keywords: 'copy formatting brush', description: 'Copy the look of the selection to other text.' },
  'edit.copyFormat': { description: 'Copy the formatting of the selection.' },
  'edit.pasteFormat': { description: 'Apply the formatting you copied.' },
  'format.bold': { keywords: 'heavy strong', description: 'Make text bold.' },
  'format.italic': { keywords: 'slanted emphasis', description: 'Italicize text.' },
  'format.underline': { description: 'Underline text.' },
  'format.strike': { keywords: 'cross out line through', description: 'Draw a line through text.' },
  'format.doubleStrike': { keywords: 'cross out two lines' },
  'format.superscript': { keywords: 'raised exponent power', description: 'Type small letters just above the line of text.' },
  'format.subscript': { keywords: 'lowered chemical', description: 'Type small letters just below the line of text.' },
  'format.caps': { keywords: 'uppercase capitals', description: 'Show text in capitals without retyping it.' },
  'format.smallCaps': { keywords: 'capitals' },
  'format.hidden': { title: 'Hidden Text', keywords: 'hide invisible', description: 'Hide text; it shows only with formatting marks on.' },
  'format.clear': { keywords: 'remove reset plain default', description: 'Remove all formatting and go back to Normal.' },
  'format.clearCharacter': { keywords: 'remove reset font plain', description: 'Remove font formatting but keep the paragraph style.' },
  'format.fontFamily': { needsArg: true },
  'format.fontSize': { needsArg: true },
  'format.growFont': { keywords: 'bigger larger grow text', description: 'Make text larger.' },
  'format.shrinkFont': { keywords: 'smaller shrink text', description: 'Make text smaller.' },
  'format.changeCase': { keywords: 'uppercase lowercase capitalize toggle', description: 'Switch between UPPERCASE, lowercase and Capitalize Each Word.' },
  'format.fontColor': { needsArg: true },
  'format.highlight': { needsArg: true },
  'format.charSpacing': { needsArg: true },
  'format.font': { title: 'Font Dialog…', keywords: 'typeface size color effects settings', description: 'All font settings in one place.' },
  'format.paragraph': { title: 'Paragraph Dialog…', keywords: 'indent spacing line keep with next widow page break before settings', description: 'Indents, spacing and page-break settings.' },
  'format.tabs': { keywords: 'tab stops leader dots', description: 'Set tab stops and leaders.' },
  'format.alignLeft': { keywords: 'left justify', description: 'Line text up with the left margin.' },
  'format.alignCenter': { title: 'Center Text', keywords: 'centre align middle', description: 'Center text between the margins.' },
  'format.alignRight': { keywords: 'right justify', description: 'Line text up with the right margin.' },
  'format.justify': { keywords: 'align both full', description: 'Spread text evenly between the margins.' },
  'format.increaseIndent': { keywords: 'move right tab', description: 'Move the paragraph farther from the margin.' },
  'format.decreaseIndent': { keywords: 'move left outdent', description: 'Move the paragraph closer to the margin.' },
  'format.hangingIndent': { description: 'Indent every line but the first.' },
  'format.setIndent': { needsArg: true },
  'format.setSpacing': { needsArg: true },
  'format.lineSpacing': { needsArg: true },
  'format.spaceBefore': { keywords: 'gap above', description: 'Add or remove space above the paragraph.' },
  'format.spaceAfter': { keywords: 'gap below', description: 'Add or remove space below the paragraph.' },
  'format.shading': { needsArg: true },
  'format.borderPreset': { needsArg: true },
  'format.borders': { keywords: 'box frame outline shading background', description: 'Borders and background for paragraphs.' },
  'format.bullets': { title: 'Bulleted List', keywords: 'bullets points unordered', description: 'Start a bulleted list.' },
  'format.numbering': { title: 'Numbered List', keywords: 'numbering ordered 1 2 3', description: 'Start a numbered list.' },
  'format.multilevel': { keywords: 'outline numbering legal', description: 'Number a list with several levels.' },
  'format.restartNumbering': { title: 'Restart List Numbering at 1', keywords: 'number list' },
  'format.listLevel': { needsArg: true },
  'format.style': { needsArg: true },
  'format.heading1': { title: 'Heading 1 Style', keywords: 'title h1 apply' },
  'format.heading2': { title: 'Heading 2 Style', keywords: 'subheading h2 apply' },
  'format.heading3': { title: 'Heading 3 Style', keywords: 'subheading h3 apply' },
  'format.normal': { title: 'Normal Style', keywords: 'body text plain apply' },
  'format.updateStyleFromSelection': { keywords: 'redefine', description: 'Change the current style to look like the selection.' },
  'format.styles': { keywords: 'list of styles manage', description: 'Open the list of styles.' },
  'format.newStyle': { keywords: 'new add' },
  'format.modifyStyle': { keywords: 'edit change', description: 'Change how the current style looks everywhere.' },
  'format.deleteStyle': { needsArg: true },
  'format.showMarks': { title: 'Show/Hide Formatting Marks ¶', internal: true, description: 'Show paragraph marks and other hidden symbols.' },
  'format.columns': { title: 'More Columns…', keywords: 'newspaper newsletter two' },
  'format.sort': { keywords: 'alphabetical order a-z numbers', description: 'Sort paragraphs or table rows.' },
  'insert.pageBreak': { keywords: 'new page', description: 'Continue on the next page.' },
  'insert.blankPage': { keywords: 'empty new page', description: 'Add an empty page here.' },
  'insert.columnBreak': { description: 'Continue in the next column.' },
  'insert.lineBreak': { keywords: 'new line soft return' },
  'insert.sectionBreak': { title: 'Section Break (Next Page)', keywords: 'new section', description: 'Start a section with its own page setup.' },
  'insert.table': { title: 'Insert Table…', keywords: 'grid rows columns', description: 'Insert a table with the rows and columns you choose.' },
  'insert.textToTable': { keywords: 'table from text' },
  'insert.image': { title: 'Insert Picture…', keywords: 'image photo graphic', description: 'Insert pictures from this computer.' },
  'insert.shape': { title: 'Insert Shape…', keywords: 'rectangle circle arrow line drawing' },
  'insert.chart': { title: 'Insert Chart…', keywords: 'graph bar pie line column' },
  'insert.link': { title: 'Insert Link…', keywords: 'hyperlink url web address email', description: 'Link to a web page, email address or place in the document.' },
  'insert.removeLink': { keywords: 'hyperlink unlink' },
  'insert.openLink': { keywords: 'hyperlink follow go' },
  'insert.bookmark': { description: 'Name a place in the document so you can jump to it.' },
  'insert.comment': { keywords: 'note annotate feedback', description: 'Add a comment about the selected text.' },
  'insert.footnote': { keywords: 'reference citation note' },
  'insert.endnote': { keywords: 'reference citation note' },
  'insert.header': { keywords: 'top of page', description: 'Edit the text repeated at the top of each page.' },
  'insert.footer': { keywords: 'bottom of page', description: 'Edit the text repeated at the bottom of each page.' },
  'insert.pageNumber': { title: 'Page Number at the Cursor', keywords: 'numbering pages', description: 'Insert the page number at the cursor.' },
  'insert.dateTime': { title: 'Insert Date & Time…', keywords: 'today clock' },
  'insert.field': { title: 'Insert Field…', keywords: 'code page author' },
  'insert.symbol': { title: 'Insert Symbol…', keywords: 'special character emoji copyright greek arrow', description: 'Insert characters that are not on your keyboard.' },
  'insert.equation': { title: 'Insert Equation…', keywords: 'math formula latex' },
  'insert.horizontalRule': { keywords: 'divider separator rule' },
  'insert.toc': { title: 'Insert Table of Contents', keywords: 'toc index headings', description: 'List your headings with page numbers.' },
  'insert.caption': { keywords: 'figure table label' },
  'insert.textBox': { title: 'Insert Text Box' },
  'insert.dropCap': { needsArg: true },
  'layout.marginsPreset': { needsArg: true },
  'layout.margins': { keywords: 'page edges' },
  'layout.orientation': { title: 'Switch Page Orientation', keywords: 'landscape portrait rotate page sideways', description: 'Switch between portrait and landscape.' },
  'layout.paper': { needsArg: true },
  'layout.size': { keywords: 'a4 letter legal page size' },
  'layout.pageSetup': { keywords: 'margins paper orientation layout', description: 'Margins, paper size and layout.' },
  'file.pageSetup': { internal: true },
  'file.properties': { title: 'Document Properties…', keywords: 'title author metadata' },
  'layout.columnsCount': { needsArg: true },
  'layout.columnsPreset': { needsArg: true },
  'layout.lineNumbers': { needsArg: true },
  'layout.vAlign': { needsArg: true },
  'layout.suppressLineNumbers': { title: 'Suppress Line Numbers for This Paragraph' },
  'design.styleSet': { needsArg: true },
  'design.paragraphSpacing': { needsArg: true },
  'design.pageColor': { needsArg: true },
  'design.watermarkPreset': { needsArg: true },
  'design.watermark': { keywords: 'draft confidential background text' },
  'references.updateToc': { title: 'Update Table of Contents', keywords: 'refresh toc' },
  'references.crossReference': { keywords: 'refer link figure heading' },
  'references.updateFields': { keywords: 'refresh page numbers cross-references', description: 'Refresh page numbers, dates and references.' },
  'references.markEntry': { keywords: 'toc heading' },
  'review.spelling': { keywords: 'spell check proofread grammar errors', description: 'Check spelling and grammar.' },
  'review.wordCount': { keywords: 'characters pages paragraphs statistics', description: 'Count words, characters and pages.' },
  'review.trackChanges': { keywords: 'revisions redline markup edits', description: 'Record every edit so it can be accepted or rejected.' },
  'review.acceptChange': { title: 'Accept Change and Move to Next', keywords: 'approve revision' },
  'review.rejectChange': { title: 'Reject Change and Move to Next', keywords: 'decline revision' },
  'review.acceptByAuthor': { needsArg: true },
  'review.rejectByAuthor': { needsArg: true },
  'review.markup': { needsArg: true },
  'review.balloons': { keywords: 'comments margin' },
  'review.reviewingPane': { keywords: 'list of changes revisions' },
  'review.addToDictionary': { needsArg: true, internal: true },
  'view.toggleComments': { title: 'Show or Hide the Comments Pane' },
  'view.printLayout': { keywords: 'pages normal view', description: 'See pages as they will print.' },
  'view.webLayout': { keywords: 'continuous no pages', description: 'See the document as one page without breaks.' },
  'view.readMode': { keywords: 'reading full screen', description: 'Read without editing.' },
  'view.toggleRuler': { title: 'Show or Hide the Ruler', keywords: 'measure tabs' },
  'view.toggleNavigation': { keywords: 'headings outline sidebar show hide', description: 'Headings, pages and search results beside the document.' },
  'view.toggleFormattingMarks': { title: 'Show or Hide Formatting Marks ¶', keywords: 'paragraph marks spaces tabs invisible nonprinting characters' },
  'view.toggleClaude': { title: 'Show or Hide the Claude Panel', keywords: 'ai assistant chat' },
  'view.zoomReset': { title: 'Zoom to 100%', keywords: 'actual size' },
  'view.zoomTo': { needsArg: true },
  'view.onePage': { title: 'Zoom to One Page', keywords: 'whole page fit' },
  'view.pageWidth': { title: 'Zoom to Page Width', keywords: 'fit' },
  'view.split': { title: 'Split Window', keywords: 'two views same document' },
  'view.toggleRibbon': { title: 'Collapse or Show the Ribbon', keywords: 'hide toolbar minimize' },
  'claude.newChat': { keywords: 'ai assistant' },
  'claude.focus': { title: 'Ask Claude', keywords: 'ai assistant chat help' },
  'app.settings': { title: 'Options…', keywords: 'settings preferences theme dark user name units' },
  'app.backstage': { title: 'File Tab', keywords: 'backstage info' },
  'table.insertRowAbove': { title: 'Insert Row Above', keywords: 'table add' },
  'table.insertRowBelow': { title: 'Insert Row Below', keywords: 'table add' },
  'table.insertColLeft': { title: 'Insert Column to the Left', keywords: 'table add' },
  'table.insertColRight': { title: 'Insert Column to the Right', keywords: 'table add' },
  'table.deleteRow': { title: 'Delete Table Rows', keywords: 'remove' },
  'table.deleteCol': { title: 'Delete Table Columns', keywords: 'remove' },
  'table.delete': { keywords: 'remove' },
  'table.merge': { keywords: 'join combine table' },
  'table.split': { keywords: 'divide table' },
  'table.headerRow': { title: 'Table Style: Header Row' },
  'table.repeatHeader': { title: 'Repeat Header Rows on Each Page', keywords: 'table' },
  'table.totalRow': { title: 'Table Style: Total Row' },
  'table.bandedRows': { title: 'Table Style: Banded Rows', keywords: 'striped' },
  'table.firstColumn': { title: 'Table Style: First Column' },
  'table.lastColumn': { title: 'Table Style: Last Column' },
  'table.bandedColumns': { title: 'Table Style: Banded Columns', keywords: 'striped' },
  'table.style': { needsArg: true },
  'table.shading': { needsArg: true },
  'table.borders': { needsArg: true },
  'table.rowHeight': { needsArg: true },
  'table.colWidth': { needsArg: true },
  'table.distributeCols': { title: 'Distribute Table Columns Evenly', keywords: 'equal width' },
  'table.autofit': { needsArg: true },
  'table.cellAlign': { needsArg: true },
  'table.toText': { title: 'Convert Table to Text' },
  'picture.wrap': { needsArg: true },
  'picture.positionPreset': { needsArg: true },
  'picture.order': { needsArg: true },
  'picture.size': { needsArg: true },
  'picture.rotate': { needsArg: true },
  'picture.align': { needsArg: true },
  'picture.border': { needsArg: true },
  'picture.fill': { needsArg: true },
  'design.theme': { needsArg: true },
  'design.themeColors': { needsArg: true },
  'design.themeFonts': { needsArg: true },
  'insert.coverPage': { needsArg: true },
  'insert.wordArt': { needsArg: true },
  'insert.quickPart': { needsArg: true },
  'references.citationStyle': { needsArg: true },
  'forms.insert': { needsArg: true },
  'mailings.start': { needsArg: true },
  'mailings.goTo': { needsArg: true },
  'format.textEffect': { needsArg: true },
  'picture.cropRatio': { needsArg: true },
  'picture.cropShape': { needsArg: true },
  'picture.effects': { needsArg: true },
  'picture.recolor': { needsArg: true },
  'picture.style': { needsArg: true },
  'picture.iconColor': { needsArg: true },
  'picture.iconWeight': { needsArg: true },
  'picture.shapeStyle': { needsArg: true },
  'picture.changeShape': { needsArg: true },
  'picture.gradient': { needsArg: true },
  'picture.borderWidth': { needsArg: true },
  'picture.borderDash': { needsArg: true },
  'picture.arrows': { needsArg: true },
  'picture.textArt': { needsArg: true },
  'picture.textStyle': { needsArg: true },
  'picture.stack': { needsArg: true },
  'picture.alignObjects': { needsArg: true },
  'picture.layout': { title: 'Picture Layout Options…', keywords: 'wrap position' },
  'picture.moveWithText': { title: 'Move Picture with Text' },
  'picture.altText': { keywords: 'accessibility description image' },
  'picture.editChart': { title: 'Edit Chart Data…' }
}

export const plainLabel = (s: string): string => s.replace(/…$/, '').trim()

/** Everything known about a command, its own fields first. */
export function commandInfo(def: CommandDef): Required<Pick<CommandInfo, 'title' | 'needsArg' | 'internal'>> & CommandInfo {
  const t = INFO[def.id]
  return {
    title: def.searchLabel ?? t?.title ?? def.label,
    keywords: [def.keywords, t?.keywords].filter(Boolean).join(' ') || undefined,
    description: def.description ?? t?.description,
    needsArg: def.needsArg ?? t?.needsArg ?? false,
    internal: def.internal ?? t?.internal ?? false
  }
}
/** Name of a command outside its ribbon group ("Insert Row Above"), or its id when unknown. */
export function commandTitle(id: string): string {
  const def = getCommand(id)
  return def ? commandInfo(def).title : FILE_COMMANDS.find(f => f.id === id)?.title ?? id
}
export function commandDescription(id: string): string | undefined {
  const def = getCommand(id)
  return def ? commandInfo(def).description : FILE_COMMANDS.find(f => f.id === id)?.description
}

/** file.* commands belong to files/useFileCommands.ts, not the registry; search and the QAT list them from here. */
export const FILE_COMMANDS: { id: string; title: string; shortcut?: string; keywords?: string; description?: string }[] = [
  { id: 'file.new', title: 'New Document', shortcut: 'Mod+N', keywords: 'blank create window', description: 'Start a blank document in a new window.' },
  { id: 'file.open', title: 'Open…', shortcut: 'Mod+O', keywords: 'file recent browse', description: 'Open a document from this computer.' },
  { id: 'file.save', title: 'Save', shortcut: 'Mod+S', keywords: 'file store' },
  { id: 'file.saveAs', title: 'Save As…', shortcut: 'Mod+Shift+S', keywords: 'copy rename file', description: 'Save under a new name or in another folder.' },
  { id: 'file.exportPdf', title: 'Export as PDF…', keywords: 'save pdf acrobat' },
  { id: 'file.export', title: 'Export to Another Format…', keywords: 'markdown html text word convert' },
  { id: 'file.print', title: 'Print…', shortcut: 'Mod+P', keywords: 'printer paper' },
  { id: 'file.close', title: 'Close Window', shortcut: 'Mod+W' }
]

const GROUPS: [RegExp, string][] = [
  [/^file\./, 'File'], [/^edit\./, 'Editing'], [/^format\.(style|heading|normal|newStyle|modifyStyle|deleteStyle|updateStyle|styles)/, 'Styles'], [/^format\./, 'Formatting'],
  [/^insert\./, 'Insert'], [/^layout\./, 'Page Layout'], [/^design\./, 'Design'], [/^references\./, 'References'], [/^review\./, 'Review'], [/^(view|window|nav)\./, 'View'],
  [/^table\./, 'Tables'], [/^picture\./, 'Pictures and Shapes'], [/^claude\./, 'Claude'], [/^(app|help)\./, 'App and Help']
]
/** Category heading for lists of commands (shortcuts dialog, Quick Access Toolbar, search subtitles). */
export function commandGroup(id: string): string {
  const known = GROUPS.find(([re]) => re.test(id))
  if (known) return known[1]
  const prefix = id.split('.')[0]
  return prefix.charAt(0).toUpperCase() + prefix.slice(1).replace(/([a-z])([A-Z])/g, '$1 $2')
}

/** Commands a person can run without supplying an argument, for the shortcuts dialog and the QAT chooser. */
export function runnableCommands(): { id: string; title: string; group: string; description?: string }[] {
  const out = FILE_COMMANDS.map(f => ({ id: f.id, title: plainLabel(f.title), group: 'File', description: f.description }))
  for (const def of allCommands()) {
    const info = commandInfo(def)
    if (!info.internal && !info.needsArg) out.push({ id: def.id, title: plainLabel(info.title), group: commandGroup(def.id), description: info.description })
  }
  return out
}
