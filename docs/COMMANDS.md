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
| citations.ts | `insertCitation(code, opts?)`, `insertCitationPlaceholder(name)`, `setCitation(pos, code)`, `citationToText(pos)`, `saveSource(source, replaceTag?)`, `addSources(list, replace?)`, `deleteSources(tags)` (throws while cited), `setCitationStyle(style)`, `insertBibliography(heading?)`, `updateCitations` (Commands); `collectCitations(doc)`, `refreshCitations(tr)`, `bibliographyOf(settings)` |
| generatedLists.ts | `insertContents(opts, ctx)`, `insertTableOfFigures(opts, ctx)`, `insertIndex(opts, ctx)`, `setListAttrs(id, patch, ctx)`, `markIndexEntry(mark)`, `markAllIndexEntries(text, mark)`, `setIndexMark(pos, mark)`; `indexMarks(doc, ctx)`, `captionLabels(doc)`, `generatedLists(doc)` |
| tableFormulas.ts | `insertFormula(expression, numberFormat)`, `updateFormulas` (Commands); `previewFormula`, `suggestFormula(state)`, `cellReference(state)`, `NUMBER_FORMATS`, `FORMULA_FUNCTIONS`. Parser: `src/core/refs/formula.ts` |
| find.ts | `findAll(doc, query, opts: { caseSensitive?, wholeWord?, regex? })` -> `{from,to}[]`, `replaceMatch(range, replacement)`, `replaceAll(query, replacement, opts)` (Commands; replaceAll returns count via callback or `countMatches`) |
| styles.ts | `createStyle(def)`, `updateStyle(id, patch)`, `deleteStyle(id)`, `updateStyleFromSelection(id)`, `newStyleFromSelection(name)`, `setNumberingDef(def)` |
| text.ts | `changeCase(mode: 'upper'\|'lower'\|'title'\|'sentence'\|'toggle')`, `deleteBlocks(ids)`, `moveBlock(id, direction)` |
| headerFooter.ts | `setHeaderFooter(sectionId, kind: 'headers'\|'footers', variant: 'default'\|'first'\|'even', blocks: BlockJSON[] \| undefined)`, `effectiveHeaderFooter(doc, sectionIndex, kind, variant)` -> BlockJSON[] \| null (follows Link to Previous) |
| objects.ts | `setNodeAttrsAt(pos, patch)`, `insertBookmark(name)`, `insertCaption(label: 'Figure'\|'Table'\|'Equation', text, position: 'above'\|'below')`, `insertShape(kind, opts)`, `insertChart(opts)`, `insertEquation(latex, display)` |
| document.ts | `setMetadata(patch)`, `setSettings(patch)` |

## Round 2: revisions, fields, section setup and sorting

All commands below are exported from `@core/commands`, return ProseMirror `Command`, and dispatch
one transaction per invocation (the tracking plugin's correction is grouped into the same undo step).

- `setColumns(value: ColumnsDef | 'one'|'two'|'three'|'left'|'right', scope?: 'section'|'from_here')`
- `setLineNumbers(value: LineNumbering | null, scope?: 'section'|'from_here')`
- `suppressLineNumbers(value: boolean)` applies to selected paragraphs.
- `setSectionVAlign(value: 'top'|'center'|'bottom'|'both', scope?: 'section'|'from_here')`
- `setPageSetup(patch: Partial<SectionAttrs>, scope?: 'section'|'from_here')`
  (`from_here` inserts a continuous section break at the cursor; unavailable inside tables).
- `insertColumnBreak()` inserts `hard_break {type:'column'}`.
- `sortParagraphs({by:'text'|'number'|'date',order:'asc'|'desc',caseSensitive?,ignoreHeaderRow?})`
  requires contiguous sibling paragraphs; optional header means leave the first paragraph unchanged.
- `sortTable({keys:{column:number,type:'text'|'number'|'date',order:'asc'|'desc'}[],hasHeader:boolean,caseSensitive?})`
  uses zero-based columns, multiple stable keys; refuses merged cells. Dates use parseable date text
  (ISO recommended). Invalid numeric/date values sort last. Reordering preserves ids/formatting/revisions,
  rather than creating insertion/deletion copies. `TRACK_SKIP_STEPS` confines this bypass to those steps.
- `insertBookmark(name)` / `insertRangeBookmark(name)` wrap a nonempty selection with `start`/`end`
  bookmarks; an empty selection creates a `point`. Duplicate names are rejected case-insensitively.
- `insertCrossReference({kind:'heading'|'bookmark'|'caption'|'footnote',target:string,
  reference?:'text'|'page'|'number'|'aboveBelow',hyperlink?:boolean})` uses bookmark names or stable ids.
  Non-bookmark targets receive hidden native range bookmarks; fields use REF/PAGEREF/NOTEREF.
- `insertCaption(label:string,text:string,position:'above'|'below')` uses a native SEQ.
- `updateFields(ctx?: FieldContext)` recalculates reference/sequence/date/metadata/count/page fields.
  Context additionally accepts `pageOfPos?(pos):number|null`, legacy `pageOf?`,
  `displayPageOfPos?(pos):string|null`, `sectionPagesOfPos?(pos):number|null`, `sectionPages`,
  `numPages`, `fileName`, and `now`. Display labels take precedence for PAGE/PAGEREF.
  Header/footer and note-body JSON field caches are refreshed too.
  REF point/missing sources produce `Error! Reference source not found.`. Refresh is non-undoable.
- `updateToc(pageOf?:(pos)=>number|null, displayPageOfPos?:(pos)=>string|null)` prefers display labels.

Tracking now includes `Change.kind` = `insertion | deletion | format | paragraph_format |
paragraph_insert | paragraph_delete | row_insert | row_delete`; `Change.description` is human-readable.
Existing accept/reject one/all/selection and `changeNear` cover every kind. Additional commands:
`acceptChangesByAuthor(author)`, `rejectChangesByAuthor(author)`, and
`resolveTrackedChanges(accept:boolean, filter:{id?,author?,from?,to?})` (filters combine, ranges clip inline
records and include intersecting structural/property records). `filterChanges(changes,filter)` is read-only.
Run-formatting records preserve their first `before`; paragraph-property records preserve original attrs.
`toggleFormat` resolves style inheritance and `run_off`; `clearFormatting` removes `run_off` too.

Claude tool changes (strict schemas; normal approval rules still apply):
- `page_setup`: `columns` (ColumnsDef or preset), `lineNumbers`, `vAlign`, `scope:'section'|'from_here'`.
  Equivalent setup attrs are accepted via `attrs`; unequal columns require one width/space per column.
- `format_paragraphs`: `suppressLineNumbers` or the equivalent nullable direct attr.
- `track_changes`: `id`, `author`, `target` range or `all:true`; list includes all revision kinds/descriptions.
- `inspect_document`: `action:'inspect'|'remove'`, `items` of `comments | changes | properties | headersFooters | hidden | bookmarks`.
  Removing accepts tracked changes, is one undo step and requires renderer approval (`inspectDocument`, `removeInspected`).
- `fields_and_toc`: nonempty bookmark targets create ranges; cross-reference `name` is the source name/id,
  `referenceKind`, `reference`, `hyperlink` select the source and output; update uses real layout/metadata.
- New `references`: `{action, ...}` for sources, citations, styles, bibliography, table of figures, index, contents and
  table formulas (`src/core/api/references.ts`). `list` is a read; `delete_sources` needs approval. Citations in
  notes are listed with `inNote` and edited through `notes`.
- New `sort`: `{kind:'paragraphs'|'table',target?,table?,by?,order?,caseSensitive?,ignoreHeaderRow?,keys?,hasHeader?}`.
  Reordering requires renderer approval, including inside `apply_operations`.

- New `proofing`: `{action:'statistics'|'set_language'|'no_proofing',target?,language?,off?,includeNotes?}`. Without a
  target, `set_language` changes the document's language.

Proofing commands (0.3.0): `proofingAt(state)`, `setProofing({lang?, noProof?}, range?)`, `setDocumentLanguage(tag)`.
`insertBuildingBlock(block, replace?)` is in `core/proofing/buildingBlocks.ts`.

- New `propose_edit`: `{target, text}` rewrites a span as Claude's tracked changes, also when tracking is off. No approval.
- New `accessibility`: `{action:'check'|'fix', rule?, ids?}`. New `compare_document`: `{with:'saved'|attached name}`, read-only.

## Round 3: rewriting, comparing, accessibility

- `readPassage(doc, from, to)` -> `{text, objects, paragraphs}`: one line per paragraph, objects as `⟦n⟧`, line breaks as `↵`.
- `rewritePassage(tr, from, to, text)` applies new wording as the smallest set of edits; returns their number.
- `markdownBlocks(tr, md)`, `plainParagraphs`, `matchSurroundings`, `wholeParagraphs`, `replaceParagraphs`, `insertBelow`.
- `TRACK_FORCE` (transaction meta) records a transaction as tracked changes although Track Changes is off.
- `page_break` and `horizontal_rule` carry a `revision` attr too; `listChanges` reports them as `paragraph_insert` / `paragraph_delete`.
- `compareDocuments(original, revised, options)` / `combineDocuments(a, b, options)` in `@core/compare` -> `{doc, summary}`.
  Accepting everything gives the revised text, rejecting everything the original.
- `checkAccessibility(doc)`, `applyAccessibilityFix(tr, issue)`, `applyAccessibilityFixes(tr, issues)` in `@core/accessibility`.

Live SDK smoke is opt-in only: `QUILL_LIVE_SMOKE=1` enables `src/main/claude/live-smoke.test.ts`.
Normal `npm run verify` skips it and does not invoke a model. It probes `claude auth status --json`,
requires an installed signed-in CLI, and performs one read-only overview turn; no credentials are read.

## 0.3.0: forms, restricted editing and mail merge

Content controls (`contentControls.ts`; one `content_control` inline node each):
- `insertContentControl(type, props?)`, `fillControl(pos, value, typing?)`, `setControlProperties(pos, props)`,
  `removeContentControl(pos)` (its text stays), `resetControls`; `listControls(doc)` reads them.
  With Track Changes on, filling records the old and new control; in a protected form it only sets the value.
- `src/core/protection`: `startProtection({mode, ...hash})`, `stopProtection`, `setMarkedFinal(on)`,
  `setReadOnlyRecommended(on)`, `editAnyway`, `hashPassword(text)`, `verifyPassword(text, protection)`.
  `protectionPlugin` (in every editor state) is the only place that allows or blocks an edit. Transactions with
  `quill:origin: 'system'` and `addToHistory: false` (fields, block ids) always pass. Ask `activeRestriction(state)`
  or `textLocked(state)`; never test `settings.protection` yourself.

Mail merge (`src/core/mailmerge`, no DOM or Node): `readMergeFile`, `newRecipientList`, `activeRows`, `previewField`,
`mergeToDocument`, `mergeEach`, field code builders, and `stationery.ts` for envelopes and labels.
Recipients live in the window (`useMailings`) and are never written into the document. The path of the list used
with a document is kept on this computer in `merge-sources.json` (`src/main/merge.ts`).

Claude tools:
- `content_controls`: `list | create | fill | properties | remove`.
- `mail_merge`: `status | insert_field | preview | merge`. `merge` takes `rows`, or the list chosen in the window,
  and opens the result as a new document. Every tool answers with a clear error when the document is protected.

## Design and graphics (0.3.0)

Commands from `@core/commands`; each is one transaction and theme/cover changes are never tracked revisions.

- `applyTheme(patch: Partial<DocTheme>)` restyles styles, text, tables, shapes, charts, diagrams, icons, headers and
  notes by matching colours to the old theme's slots and tints. `themeByName(name)` finds a built-in theme.
- `setPageBorders(borders | null, 'document' | 'section')`, `boxBorders(style, width, color, extra?)`.
- `insertCover(id, text?)` (replaces an existing cover), `removeCover`, `hasCover(doc)`, `insertBlankPage`. `COVERS` lists the ids.
- `patchObject(pos, make)`, `setEffectsAt(pos, patch)` (null removes a key), `pictureStylePatch`, `shapeStylePatch`,
  `textStylePatch`, `insertWordArt(id, text, fontSize?)`, `stackObject(pos, move)`, `placeObjects(moves)`.

Claude tools (both allowed in `apply_operations`, except their read actions):
- `document_design`: `list` (read), `theme` {theme?, colors?, fonts?}, `page_borders` {borders | null, section?},
  `cover` {cover, title?, subtitle?, author?, date?}, `remove_cover` (asks for approval), `blank_page`.
- `graphics`: `list` and `search_icons` (read), `icon`, `diagram` (outline text; `update: true` edits the one at `target`),
  `word_art`, `style`, `effects`, `text_effect`, `order`.
- Icon outlines are a lazy renderer chunk. The executor loads them when `needsIcons(tool, args)` says so and passes
  them as `ToolContext.icons`.
- Claude may only insert SVG that equals `drawSource(source)`, so no foreign SVG gets in through a tool.

## Round 4: finding, moving and outlining (0.3.0)

- `findMatches(doc, spec: FindSpec)` / `replaceMatches(matches, spec, replacement: ReplaceSpec)` / `parseReplacement(text, syntax)`:
  text with Word's `^` codes, Word wildcards or regex; case, whole word, prefix, suffix; `format: FindFormat`;
  `scope: 'main'|'selection'|'headersFooters'|'notes'|'everywhere'`. Bad patterns throw `FindPatternError`.
  `matchDoc(doc, match)` gives the document a header/footer/note match's positions belong to.
- `outlineOf(doc)`, `outlineSection(doc, pos)`: headings and the content under them. `moveOutlineSection(pos, before)`,
  `moveOutlineSectionBy(pos, dir)`, `shiftOutlineLevel(pos, delta, withChildren?)`, `setOutlineLevel(level)`,
  `promoteSelection(delta)`, `deleteOutlineSection(pos)`. Moves across a section break are refused (they would change the page setup).
- `deleteWord(dir)`, `moveParagraphs(dir)`, `resetParagraph`, `unlinkFields(contextAt)`; helpers `wordBoundary`, `paragraphMove`,
  `fieldNear`, `growSelection` (F8).
- Claude tools: `outline_section`, and `search_text` / `replace_text` with `wildcards`, `codes`, `matchPrefix`, `matchSuffix`,
  `format`, `replacementFormat` and `scope`.
