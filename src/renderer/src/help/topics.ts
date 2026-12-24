/**
 * Quill's own help. TO DOCUMENT A FEATURE, ADD AN ENTRY HERE: it appears in Help and its search by itself.
 *
 * body: one string per paragraph. "- " starts a list item, "1. " a numbered step. **bold** marks ribbon and menu
 * names, {key:command.id} prints that command's current shortcut for this computer (nothing when it has none).
 * show: buttons that run a command, so readers can try what they read about.
 */
export type HelpSection = 'Getting started' | 'Writing and formatting' | 'Pages and layout' | 'Tables, pictures and charts' | 'References' | 'Reviewing' | 'Views and finding things' | 'Claude' | 'Files' | 'Keyboard and accessibility'
export interface HelpTopic {
  id: string
  title: string
  section: HelpSection
  /** Other words people use for this, for the search. */
  keywords?: string
  body: string[]
  show?: { label: string; command: string; arg?: unknown }[]
}

export const HELP_SECTIONS: HelpSection[] = ['Getting started', 'Writing and formatting', 'Pages and layout', 'Tables, pictures and charts', 'References', 'Reviewing', 'Views and finding things', 'Claude', 'Files', 'Keyboard and accessibility']

export const HELP_TOPICS: HelpTopic[] = [
  // ---------- Getting started ----------
  { id: 'where', title: 'Where things are', section: 'Getting started', keywords: 'ribbon tabs menu toolbar interface tour basics word user', body: [
    'The ribbon works like Word’s. Tabs run across the top; each holds groups of related buttons. A tab for tables or pictures appears when you click in a table or on a picture.',
    '- **Home**: font, paragraph, lists, styles, find and replace',
    '- **Insert**: pages, tables, pictures, shapes, charts, links, headers and footers, symbols',
    '- **Design**: style sets, paragraph spacing, watermark, page color',
    '- **Layout**: margins, orientation, paper size, columns, breaks, indents and spacing',
    '- **References**: table of contents, footnotes, captions, cross-references, fields',
    '- **Review**: spelling, word count, comments, tracked changes',
    '- **View**: page views, Outline, Focus Mode, ruler, Navigation pane, zoom, windows',
    'The small arrow in the corner of a group opens its full dialog. **File** has document info, templates, export, print and options.'
  ] },
  { id: 'search', title: 'Search for any command', section: 'Getting started', keywords: 'tell me alt q find feature button where lost', body: [
    'Click **Search** in the title bar or press {key:app.search}, type a few letters and press Enter. The search finds commands, menu choices such as “landscape”, styles, fonts and text in your document.',
    'The list shows each command’s shortcut, and grays out commands that need something else first, such as a selected picture.',
    'The last entry sends what you typed to Claude.'
  ], show: [{ label: 'Open Search', command: 'app.search' }] },
  { id: 'start', title: 'Start screen, recent and pinned files', section: 'Getting started', keywords: 'recent pin template welcome open new startup', body: [
    'Opening Mythra Quill without a file shows templates and the documents you used last. Pin a document to keep it at the top. **File > Open** shows the same list.',
    'To start with a blank page instead, clear **Show this screen when Mythra Quill starts**, or change it in **File > Options**.',
    'When you reopen a document, **Pick up where you left off** takes you to the place you last worked on. Your zoom level is kept too.'
  ] },
  { id: 'toolbar', title: 'Put your own buttons in the title bar', section: 'Getting started', keywords: 'quick access toolbar qat customize favorite', body: [
    'Right-click any ribbon button and choose **Add to Quick Access Toolbar**. Right-click it again to remove it.',
    'The arrow beside the toolbar lists common commands. **More Commands** lets you add any command and change the order.'
  ], show: [{ label: 'Customize the Toolbar', command: 'app.customizeToolbar' }] },

  // ---------- Writing and formatting ----------
  { id: 'styles', title: 'Styles and headings', section: 'Writing and formatting', keywords: 'heading title normal look consistent', body: [
    'Styles keep a document consistent: change the style and everything using it follows. Click in a paragraph and pick a style in **Home > Styles**.',
    'Headings do more than look big. They fill the Navigation pane, the table of contents and Outline view. Use {key:format.heading1}, {key:format.heading2} and {key:format.heading3} while typing.',
    'To change a style, right-click it and choose Modify, or format some text and choose to update the style to match it.'
  ], show: [{ label: 'Open Styles', command: 'format.styles' }] },
  { id: 'formatting', title: 'Copy and clear formatting', section: 'Writing and formatting', keywords: 'format painter reset remove direct plain', body: [
    '**Format Painter** on the Home tab copies the look of the selection to the next text you select. With the keyboard, use {key:edit.copyFormat} and {key:edit.pasteFormat}.',
    '- {key:format.clearCharacter} removes font formatting and keeps the style',
    '- {key:format.resetParagraph} removes indents and spacing that are not part of the style',
    '- **Clear All Formatting** goes back to Normal'
  ] },
  { id: 'repeat', title: 'Do the same thing again', section: 'Writing and formatting', keywords: 'f4 repeat redo ctrl y again', body: [
    'Press {key:edit.repeat} to repeat your last action somewhere else: formatting, a style, typed text, a new table row and more.',
    '{key:edit.redo} redoes what you undid. When there is nothing to redo, Ctrl+Y (⌘Y on a Mac) also repeats.'
  ] },
  { id: 'lists', title: 'Bulleted and numbered lists', section: 'Writing and formatting', keywords: 'bullets numbering multilevel restart indent', body: [
    'Use the list buttons in **Home > Paragraph**, or type “1.” or “*” and a space at the start of a line. Tab and Shift+Tab change the level; Enter on an empty item ends the list.',
    'Right-click a number to restart or continue the numbering.'
  ] },
  { id: 'paste', title: 'Paste without the formatting', section: 'Writing and formatting', keywords: 'paste special keep text only plain merge', body: [
    'The arrow under **Paste** offers keep source formatting, merge formatting, picture and text only. {key:edit.pasteText} pastes text only; {key:edit.pasteSpecial} shows every choice.'
  ] },

  // ---------- Pages ----------
  { id: 'pagesetup', title: 'Margins, paper and orientation', section: 'Pages and layout', keywords: 'page setup landscape portrait a4 letter size', body: [
    'Use **Layout > Page Setup**. Changes apply to the current section. For one landscape page in a portrait document, put a **Next Page** section break before and after it, then change the orientation in between.'
  ], show: [{ label: 'Open Page Setup', command: 'layout.pageSetup' }] },
  { id: 'headers', title: 'Headers, footers and page numbers', section: 'Pages and layout', keywords: 'top bottom page number first page different', body: [
    'Double-click the top or bottom of a page, or use **Insert > Header & Footer**. Press Esc to return to the text. A new section starts with the header of the one before it.',
    '**Insert > Page Number** puts numbers at the top, at the bottom or at the cursor.'
  ] },
  { id: 'breaks', title: 'Page, column and section breaks', section: 'Pages and layout', keywords: 'new page break columns', body: [
    '{key:insert.pageBreak} starts a new page. **Layout > Breaks** has column and section breaks. Turn on formatting marks ({key:view.toggleFormattingMarks}) to see and delete breaks.'
  ] },

  // ---------- Tables, pictures ----------
  { id: 'tables', title: 'Work with tables', section: 'Tables, pictures and charts', keywords: 'rows columns merge cells sort header', body: [
    'Insert a table from **Insert > Table**. Tab moves to the next cell, and in the last cell it adds a row. Drag a border to resize.',
    '**Table Layout** adds and deletes rows and columns, merges cells and repeats the header row on each page. **Table Design** has the looks.',
    '- {key:edit.moveParagraphUp} and {key:edit.moveParagraphDown} move the current row',
    '- {key:insert.tab} types a tab inside a cell'
  ] },
  { id: 'pictures', title: 'Pictures, shapes and charts', section: 'Tables, pictures and charts', keywords: 'image wrap text position crop size alt text graph', body: [
    'Add them from **Insert > Illustrations**, or paste or drag a picture in. Click one to see its tab, which has wrapping, position, size, rotation and alt text.',
    'A picture **In Line with Text** behaves like a letter. Choose another wrapping to place it freely.'
  ] },

  // ---------- References ----------
  { id: 'toc', title: 'Table of contents', section: 'References', keywords: 'toc contents index headings update page numbers', body: [
    'Give your headings a Heading style, then choose **References > Table of Contents**. After editing, press **Update Table** to refresh titles and page numbers.'
  ], show: [{ label: 'Update Table of Contents', command: 'references.updateToc' }] },
  { id: 'notes', title: 'Footnotes, captions and cross-references', section: 'References', keywords: 'endnote citation figure number refer link', body: [
    '{key:insert.footnote} adds a footnote and {key:insert.endnote} an endnote; numbers follow along when you move text.',
    '**Insert Caption** numbers figures and tables. **Cross-reference** points to a heading, caption, bookmark or note and updates with {key:references.updateFields}.',
    'To freeze a field as normal text, select it and press {key:references.unlinkFields}.'
  ] },

  // ---------- Review ----------
  { id: 'track', title: 'Track changes', section: 'Reviewing', keywords: 'revisions accept reject redline markup compare', body: [
    'Turn on **Review > Track Changes** ({key:review.trackChanges}). Insertions, deletions and formatting changes are marked with the author’s name, and Word shows them the same way.',
    'Go through them with **Previous** and **Next**, and **Accept** or **Reject** each one. The arrows under those buttons handle all changes at once.'
  ] },
  { id: 'comments', title: 'Comments', section: 'Reviewing', keywords: 'note reply resolve annotate', body: [
    'Select text and press {key:insert.comment}. Others can reply, resolve and reopen comments. **Show Comments** lists them all in a pane.'
  ] },
  { id: 'spelling', title: 'Spelling and word count', section: 'Reviewing', keywords: 'proof dictionary grammar words characters', body: [
    'Misspelled words have a red wavy line: right-click for suggestions or to add the word to your dictionary. {key:review.spelling} goes through the document.',
    'The word count is in the status bar; click it for characters, paragraphs and pages.'
  ] },

  // ---------- Views ----------
  { id: 'views', title: 'Choose a view', section: 'Views and finding things', keywords: 'print layout web read mode dark page zoom column spacing sepia', body: [
    'All of these are on the **View** tab.',
    '- **Print Layout** shows pages as they print',
    '- **Web Layout** shows one long page',
    '- **Read Mode** is for reading. Its bar sets column width, page color, text spacing and size',
    '- **Outline** shows headings and text as a collapsible structure',
    '- **Focus Mode** fills the screen with just the page. Esc leaves',
    '- **Multiple Pages** shows whole pages next to each other. Click one to edit it',
    '**Dark Page** darkens the page while the app is in dark mode. It only changes the screen: printing, PDFs and the file stay as they are.'
  ], show: [{ label: 'Focus Mode', command: 'view.focusMode' }, { label: 'Multiple Pages', command: 'view.multiplePages' }] },
  { id: 'outline', title: 'Rearrange a document in Outline view', section: 'Views and finding things', keywords: 'collapse expand promote demote level structure move section', body: [
    'Choose **View > Outline**. Click + or − beside a heading to open or close its content. Drag the sign to move the heading with everything under it.',
    'The **Outlining** tab promotes, demotes and moves headings, and **Show Level** hides everything below a level.',
    '- {key:outline.promote} and {key:outline.demote} change the level',
    '- {key:edit.moveParagraphUp} and {key:edit.moveParagraphDown} move paragraphs'
  ], show: [{ label: 'Open Outline View', command: 'view.outline' }] },
  { id: 'navigation', title: 'The Navigation pane', section: 'Views and finding things', keywords: 'headings pages thumbnails results sidebar jump drag reorder', body: [
    'Turn it on with **View > Navigation Pane** or {key:edit.find}.',
    '- **Headings** lists the headings. Click to jump, drag to reorder sections, right-click to promote, demote, select or delete',
    '- **Pages** shows small pictures of every page',
    '- **Results** lists matches for the search box with the words around them'
  ], show: [{ label: 'Show Headings', command: 'nav.showHeadings' }, { label: 'Show Pages', command: 'nav.showPages' }] },
  { id: 'find', title: 'Find and replace', section: 'Views and finding things', keywords: 'wildcards special characters formatting style match case whole word prefix suffix ^p regex count highlight', body: [
    '{key:edit.find} searches from the Navigation pane; {key:edit.replace} opens **Find and Replace**. **More** shows the options.',
    '- **Format** looks for a font, size, color, bold or a style, and can apply formatting to replacements. Leave the text empty to find formatting alone',
    '- **Special** adds codes: ^p paragraph mark, ^t tab, ^l line break, ^m page break, ^# any digit, ^$ any letter, ^? any character. In a replacement, ^& stands for the text that was found',
    '- **Search in** limits the search to the selection, headers and footers, or notes',
    '- **Use wildcards** works as in Word: ? * [a-z] [!x] {2,5} @ < > and ( ) groups reused as \\1',
    '- **Regular expressions** are there for those who prefer them'
  ], show: [{ label: 'Open Find and Replace', command: 'edit.replace' }] },
  { id: 'windows', title: 'Work with two documents', section: 'Views and finding things', keywords: 'side by side compare split new window arrange synchronous scrolling', body: [
    '**View > View Side by Side** puts two open documents next to each other and scrolls them together. Turn **Synchronous Scrolling** off to scroll them one at a time.',
    '**Split** shows two places in the same document. **Switch Windows** and **Arrange All** handle many documents.'
  ] },

  // ---------- Claude ----------
  { id: 'claude', title: 'Ask Claude to write or edit', section: 'Claude', keywords: 'ai assistant chat draft rewrite sign in', body: [
    'Click **Claude** in the title bar or press {key:view.toggleClaude}. Describe what you want: “turn this list into a table”, “make every heading blue”, “draft an introduction”. Claude sees your selection and edits the document directly.',
    'Every change can be undone with {key:edit.undo}. Changes that remove or replace a lot ask for your approval first.',
    'Claude runs through Claude Code on this computer with your own sign-in. The panel guides you the first time.'
  ], show: [{ label: 'Ask Claude', command: 'claude.focus' }] },
  { id: 'claude-privacy', title: 'What Claude can see', section: 'Claude', keywords: 'privacy data web files permission security', body: [
    'When you send a message, your selection and the parts of the document Claude needs go to Anthropic. Nothing is sent before that.',
    'Claude can only use the document at first. Web access and local tools are off until you turn them on in the panel’s settings.'
  ] },

  // ---------- Files ----------
  { id: 'formats', title: 'File formats', section: 'Files', keywords: 'docx word markdown html text pdf compatible convert open save', body: [
    'Mythra Quill saves Word documents (.docx) that open in Microsoft Word, and it opens documents made in Word.',
    'It also opens plain text, Markdown and web pages. **File > Export** makes a PDF, Markdown, web page or plain text copy.'
  ], show: [{ label: 'Export as PDF', command: 'file.exportPdf' }] },
  { id: 'recovery', title: 'If something goes wrong', section: 'Files', keywords: 'crash recover autosave lost undo', body: [
    'While a document has unsaved changes, Mythra Quill keeps a recovery copy on this computer. After a crash, it offers the copy the next time it starts.',
    'Undo ({key:edit.undo}) goes back step by step through everything since the document was opened, Claude’s edits included.'
  ] },

  // ---------- Keyboard ----------
  { id: 'keytips', title: 'Use the ribbon from the keyboard', section: 'Keyboard and accessibility', keywords: 'alt letters keytips access keys f10 menu bar windows', body: [
    'On Windows, press and release Alt to show a letter on every tab, then type letters to go on: Alt, H, B adds bullets... just as in Word. Esc goes back one step. Press F10 while the letters show for the menu bar.',
    'F6 moves between the document, the panes, the status bar and the ribbon. On a Mac, use F6 and the menu bar.'
  ] },
  { id: 'shortcuts', title: 'Change keyboard shortcuts', section: 'Keyboard and accessibility', keywords: 'keys hotkeys assign reset customize', body: [
    'Open **Customize Keyboard**, choose a command and press the keys you want. If they already belong to another command, you see which one before you decide. Your shortcuts are saved on this computer and shown in menus and tooltips.'
  ], show: [{ label: 'Customize Keyboard', command: 'app.customizeKeyboard' }, { label: 'All Shortcuts', command: 'help.shortcuts' }] },
  { id: 'selecting', title: 'Move and select with the keyboard', section: 'Keyboard and accessibility', keywords: 'extend f8 word paragraph jump last edit go back', body: [
    '- {key:nav.paragraphUp} and {key:nav.paragraphDown} move by paragraph; add Shift to select',
    '- {key:edit.deleteWordBackward} and {key:edit.deleteWordForward} delete a word',
    '- {key:edit.extendSelection} starts Extend Selection: the arrow keys select, a typed letter selects up to that letter, and pressing it again takes the word, sentence, paragraph, then everything. Esc stops',
    '- {key:nav.lastEdit} goes back to where you last edited, also right after opening a document',
    '- {key:nav.previousPage} and {key:nav.nextPage} move by page'
  ] },
  { id: 'accessibility', title: 'Accessibility', section: 'Keyboard and accessibility', keywords: 'screen reader motion contrast dark alt text', body: [
    'Every button has a name for screen readers, and everything can be reached from the keyboard. **File > Options** has dark mode and **Reduce animations**.',
    'For your readers: use heading styles, add alt text to pictures (**Picture Format > Alt Text**) and mark the header row of tables.'
  ] }
]
