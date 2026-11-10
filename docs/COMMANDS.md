# Command contract (src/core/commands)

Existing (lead): `query.ts` (selectedParagraphs, paragraphAt, ancestorOfType, sectionAt, marksAtSelection,
isMarkActive, markAttrs, formattingAt, selectedText), `format.ts` (toggleFormat, setFormat, removeFormat,
toggleVertAlign, clearFormatting, stepFontSize, setParagraphAttrs, setAlignment, setLineSpacing, indent,
applyStyle, upsertNumbering, toggleList, changeListLevel, restartNumbering, selectAll), `insert.ts`
(insertText, insertInline, insertBlock, insertPageBreak, insertHorizontalRule, insertTab, insertLineBreak,
createTable, insertTable, insertImage, insertLink, insertSectionBreak, setSectionAttrs, setAllSectionAttrs,
splitParagraph).

To be implemented by the document-ops agent, exported from `@core/commands` with THESE names
(`Command` = ProseMirror `(state, dispatch?) => boolean`). The chrome agent codes against these names.

| File | Exports |
|---|---|
| tables.ts | `isInTable(state)`, `addRowBefore`, `addRowAfter`, `addColumnBefore`, `addColumnAfter`, `deleteRow`, `deleteColumn`, `deleteTable`, `mergeCells`, `splitCell`, `toggleHeaderRow`, `setCellAttrs(patch)`, `setTableAttrs(patch)`, `setRowAttrs(patch)`, `distributeColumns`, `selectCurrentTable` (Commands, wrapping prosemirror-tables where possible), `tableToText(sep)`, `textToTable(sep)` |
| comments.ts | `addComment(text, author)`, `replyToComment(parentId, text, author)`, `editComment(id, text)`, `resolveComment(id, resolved)`, `deleteComment(id)` (Commands); `listComments(doc)` -> `{ def: CommentDef, from, to, quote, replies: CommentDef[] }[]` |
| trackChanges.ts | `trackChangesPlugin()` (appended to `corePluginFactories`), `setTrackChangesAuthor(name)`, `toggleTrackChanges`, `acceptChange(id)`, `rejectChange(id)`, `acceptAllChanges`, `rejectAllChanges`, `acceptChangesInSelection`, `rejectChangesInSelection`, `listChanges(doc)` -> `{ id, kind: 'insertion'\|'deletion', author, date, from, to, text }[]`, `changeNear(state, dir: 1\|-1)` -> `{from,to}\|null` |
| notes.ts | `insertNote(kind: 'footnote'\|'endnote', text?)`, `setNoteContent(pos, blocks: BlockJSON[])`, `listNotes(doc)` -> `{ pos, id, kind, number, text }[]`, `convertNotes(from, to)` |
| fields.ts | `insertField(fieldType, opts?)`, `insertPageNumber(where?)`, `insertDateTime(format, asField)`, `formatDate(date, wordFormat)`, `fieldResult(node, ctx)`, `updateFields(ctx: { page?, numPages?, fileName?, now? })` -> Command (addToHistory false) |
| toc.ts | `insertToc(opts?: { levels?, title? })`, `updateToc(pageOf?: (pos) => number \| null)` (Command), `tocEntries(doc, levels)` |
| find.ts | `findAll(doc, query, opts: { caseSensitive?, wholeWord?, regex? })` -> `{from,to}[]`, `replaceMatch(range, replacement)`, `replaceAll(query, replacement, opts)` (Commands; replaceAll returns count via callback or `countMatches`) |
| styles.ts | `createStyle(def)`, `updateStyle(id, patch)`, `deleteStyle(id)`, `updateStyleFromSelection(id)`, `newStyleFromSelection(name)`, `setNumberingDef(def)` |
| text.ts | `changeCase(mode: 'upper'\|'lower'\|'title'\|'sentence'\|'toggle')`, `deleteBlocks(ids)`, `moveBlock(id, direction)` |
| headerFooter.ts | `setHeaderFooter(sectionId, kind: 'headers'\|'footers', variant: 'default'\|'first'\|'even', blocks: BlockJSON[] \| undefined)`, `effectiveHeaderFooter(doc, sectionIndex, kind, variant)` -> BlockJSON[] \| null (follows Link to Previous) |
| objects.ts | `setNodeAttrsAt(pos, patch)`, `insertBookmark(name)`, `insertCaption(label: 'Figure'\|'Table'\|'Equation', text, position: 'above'\|'below')`, `insertShape(kind, opts)`, `insertChart(opts)`, `insertEquation(latex, display)` |
| document.ts | `setMetadata(patch)`, `setSettings(patch)` |
