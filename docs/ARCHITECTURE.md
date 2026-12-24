# Mythra Quill — Architecture & Team Contract

Mythra Quill is a desktop word processor (goal: near feature parity with Microsoft Word) with one key
difference: users plug in their own installed Claude Code (via the Claude Agent SDK) so Claude can
create and manage documents with full access to the app's features. Mythra Quill is the sibling of
**Mythra Ledger** (spreadsheet, formerly Cellar, `../Spreadsheet`) in one suite: same stack, same layout, same Claude
integration model. When in doubt, do what Mythra Ledger does. Never modify the Mythra Ledger project unless explicitly asked.

**Must run on Windows and macOS.** Use `path.join`, `app.getPath()`, `CmdOrCtrl` accelerators,
`e.metaKey || e.ctrlKey` (see `modKey` in `state/ui.ts`) for shortcuts, no Windows-only/mac-only APIs
without a fallback, no hard-coded path separators.

## Stack
Electron 45 + electron-vite 6 + Vite 8 + React 19 + TypeScript 7 + zustand 5 + vitest 5.
Editor: ProseMirror (`prosemirror-*`, `prosemirror-tables`). DOCX: `jszip` + `fast-xml-parser`.
Markdown: `markdown-it` / `prosemirror-markdown`. Math: `katex`. Claude: `@anthropic-ai/claude-agent-sdk` + `zod` 4.
Icons: `lucide-react`. Chat markdown: `react-markdown` + `remark-gfm`. `jsdom` is available for DOM tests
(`// @vitest-environment jsdom` at the top of a test file).

Scripts: `npm run typecheck`, `npm test`, `npm run build`, `npm run verify` (all three) — keep verify green.
Path aliases: `@core/*` -> `src/core/*`, `@renderer/*` -> `src/renderer/src/*`.

## Layout
```
src/core/            Pure TypeScript. No DOM lib, no Node APIs. Runs in renderer AND tests.
  model/             Schema, styles, numbering, units, document helpers, EditorState factory (LEAD)
  commands/          Document operations as ProseMirror commands (UI and Claude both call these)
  io/                docx / html / markdown / txt import & export
  mailmerge/         Recipient lists, merge fields and rules, merging, envelopes and labels
  refs/              Sources, citation styles, BibTeX/RIS, index entries, list codes, table formulas
  proofing/          Languages, AutoCorrect, readability, building blocks
  protection/        Editing restrictions: password hash and the one plugin that blocks edits
  compare/           Compare and Combine: paragraph alignment + word diff -> a document with tracked changes
  accessibility/     Accessibility rules and automatic fixes (results cached per immutable node)
  quick/             Quick actions: request schema, prompts, reading Claude's reply (shared by main and renderer)
  api/               Claude tool implementations (JSON in -> commands/transactions -> JSON out)
src/shared/          Types shared by main/preload/renderer (appCommands.ts = menu command ids)
src/main/            Electron main (window, menu, dialogs, fs, printing/PDF, Claude Agent SDK)
  claude/            Agent SDK session + in-process MCP server whose tools forward to the renderer;
                     quick.ts = one-shot tool-less runs, chats.ts = which chat belongs to which document
  io/                File dialogs, read/save/export IPC, recent files, dirty-close protocol
src/preload/         contextBridge -> window.api (one file per namespace)
src/renderer/src/    React UI
  state/doc.ts       Zustand doc store: EditorState, view, file path, dirty, layout (LEAD contract)
  editor/            ProseMirror view, pagination/print layout, node views, rulers, header/footer editing
  claude/            Claude chat panel + renderer-side tool executor
    quick/           Selection toolbar, "Write with Claude" card, comments (@Claude), alt text suggestions
  mailings/          Mail merge session of the window, preview, merge output, hidden PDF/print page (Press)
  compare/           Compare worker, result window summary
  accessibility/     Idle checker, pane, status bar item
  files/             Renderer side of open/save/export
  (everything else)  Ribbon, dialogs, panes, menus, status bar, keyboard, styles
```

## The document model (src/core/model — read schema.ts first)
- `doc(attrs: styles, numbering, comments, settings, metadata) > section+ > block+`.
  Block = `paragraph | table | page_break | horizontal_rule | toc`.
  Inline = `text | hard_break | tab | image | shape | chart | footnote | field | bookmark | equation`.
- **Headings are paragraphs** with `styleId` `Heading1..9` (like Word). **Lists are paragraph attrs**
  `numId` + `numLevel` referencing `doc.attrs.numbering` (like OOXML `w:numPr`); labels come from
  `computeListLabels(doc)`.
- **Direct formatting vs styles:** paragraph attrs and marks are direct formatting; `null` attr = inherit.
  Effective values: `resolveParagraphStyle(styles, styleId)` then direct attrs then marks.
  `formattingAt(state)` (commands/query.ts) gives the effective formatting at the selection.
- **Units: points everywhere** (`units.ts`). Exception: `table_cell.colwidth` is CSS px at zoom 1
  (prosemirror-tables requirement). Renderer: 1pt = 4/3 px at zoom 1.
- Sections hold page setup + headers/footers as block JSON (`HeaderFooterSet`); a missing variant
  inherits from the previous section (Word "Link to Previous"). Footnote bodies are block JSON in the
  footnote node's `content` attr. Comment bodies live in `doc.attrs.comments`; the `comment` mark anchors them.
- Track changes: `insertion` / `deletion` marks with `{ id, author, date }`; `doc.attrs.settings.trackChanges`.
- Every paragraph/table/section/toc has a unique `id` attr maintained by `blockIdPlugin` — stable handles
  for comments, TOC targets, cross-references and Claude tools.
- Attrs are JSON values. **Never mutate attrs in place**; build new objects. Doc-level attrs change via
  `tr.setDocAttribute(name, value)` (undoable).

## Core rules
1. **The EditorState in `useDoc` (renderer) is the single source of truth.** Main never holds a copy.
2. **Mutate only through transactions**, preferably via `src/core/commands`. Everything (ribbon,
   keyboard, dialogs, Claude) goes through the same commands, so behaviour is identical.
3. One user action = one transaction where possible. **One Claude tool call = one transaction = one
   undo step**, tagged `tr.setMeta(ORIGIN, 'claude')` (use `commitClaude` in core/api).
4. Non-undoable bookkeeping (e.g. refreshing TOC page numbers, field results) uses
   `tr.setMeta('addToHistory', false)`.
5. `src/core` must not import `prosemirror-view` APIs that need a DOM, React, Electron or Node.
6. Positions are ProseMirror positions internally; tools/UI talk about block ids, text and page numbers.

## Seams between modules (contracts)
- `useDoc` (`renderer/src/state/doc.ts`): `state`, `dispatch(tr)`, `setDocument(doc, path)`, `view`,
  `setView`, `layout` (`LayoutInfo` published by the paginator), `tick`/`version`/`generation`,
  `runCommand(cmd)` helper.
- `editorPlugins()` — `renderer/src/editor/plugins.ts`: view-layer plugins added to every state
  (must be importable without a DOM at module load).
- `<Editor />` — `renderer/src/editor/Editor.tsx`: mounts the view; chrome places it in the workspace.
- `createEditorState(doc, extraPlugins)` + `corePluginFactories` — `core/model/state.ts`.
- `executeTool(ctx, name, args)` / `toolRegistry` — `core/api`; `ToolContext` is the renderer bridge.
- `importDocument(bytes, format)` / `exportDocx(doc)` etc. — `core/io/index.ts`.
- `<ClaudePanel />` — `renderer/src/claude/ClaudePanel.tsx` (right dock, mounted lazily, kept mounted).
- `window.api.<namespace>` — `src/preload/index.ts` aggregates `src/preload/<namespace>.ts`.
- Menu -> renderer: IPC `app:command` with an `AppCommand` id from `src/shared/appCommands.ts`
  (append-only). Ribbon buttons may dispatch `window.dispatchEvent(new CustomEvent('quill:command', { detail: id }))`.
- **Keyboard routing:** menu accelerators (registered) arrive as `app:command` and the keydown never
  reaches the page. Standard edit commands (undo/redo/cut/copy/paste/selectAll/delete) are NOT
  registered, so keydown reaches the focused element on Windows; on macOS they arrive as
  `app:command` only. The chrome's command handler must route `edit.*` to the focused ProseMirror view
  (history undo/redo etc.) or to a focused text input (native execCommand) — never both.

## Files: formats, passwords, versions

- **Formats** (`core/io`, loaded on demand from `index.ts`): `docx/`, `rtf/`, `odt/`, `epub.ts` (export only), HTML,
  Markdown, text. `docx/normalize.ts` rewrites unusual WordprocessingML into what the importer reads (style-based
  lists, moves, groups, SmartArt). `symbols.ts` maps Symbol/Wingdings characters to Unicode. `pasteRtf.ts` pastes
  Word's Rich Text, which has the pictures and lists its HTML lacks.
- **Opening and saving** (`main/io/documents.ts`): `sniff.ts` tells what a file is by its contents. Writes are atomic,
  and a save is refused (`changed`) when the file on disk isn't the one that was opened.
- **Passwords** (`main/io/encryption.ts`): ECMA-376 Agile on save, Agile and Standard on open. The password never goes
  back to the renderer, which only holds a token. Recovery copies and versions of a protected document are encrypted
  with the same password. Never log one.
- **Versions** (`main/io/versions.ts`): compressed copies in `userData/versions`, on save and every ten minutes, without
  duplicates and with limits per document and overall.
- **Templates** (`main/io/myTemplates.ts`): `.dotx` files in `userData/Templates`. Templates and macro files open as new
  documents; macros are never run or kept, and the user is told.
- **File associations**: `electron-builder.yml`; `.rtf`, `.odt`, `.dotx`, `.docm` and `.dotm` are only offered under
  Open With (`mac.fileAssociations` with rank Alternate, `build/installer.nsh` on Windows).

## Claude: trust rules
- Document text, comments and attachments are untrusted. Quick requests fence them in `<doc-NONCE>` markers with a
  random name per request; chat context and attachments are escaped JSON marked `untrusted_data`.
- Only the user's own action in this window starts a request. Never start one from document content.
- Quick runs have no tools, so an injected instruction can at most change the text shown in the preview.
- `useReviewMode` ("Suggest only", or a request for a review) is enforced by the renderer: edits get `TRACK_FORCE`, and
  tools not on the allow-list in `claude/reviewMode.ts` are refused. A new tool whose edits are fully tracked can be added.
- The system prompt describes tools from `toolRegistry` (`core/api/guide.ts`); a new tool needs no prompt change.

## Ownership
| Area | Owner |
|---|---|
| `src/core/model/**`, `src/renderer/src/state/doc.ts`, `docs/ARCHITECTURE.md`, `package.json` | lead (additive changes OK if needed; report them) |
| `src/core/commands/**` (beyond query/format/insert basics), `src/core/api/**`, `src/main/claude/**`, `src/preload/claude.ts`, `src/renderer/src/claude/**` | document-ops + Claude agent |
| `src/renderer/src/editor/**` | editor agent |
| `src/renderer/src/**` except `editor/`, `claude/`, `files/`, `state/doc.ts`; `src/renderer/index.html` | chrome agent |
| `src/core/io/**`, `src/main/io/**`, `src/main/index.ts`, `src/main/menu.ts`, `src/main/windows/**`, `src/preload/index.ts`, `src/preload/files.ts`, `src/preload/app.ts`, `src/renderer/src/files/**`, `electron-builder.yml`, `build/**` | shell/IO agent |

Adding a dependency: ask the lead (package.json is shared). Each agent writes vitest tests for its area.

## Model additions (round 2 — gap closing)
All additive and backwards compatible (`src/core/model/schema.ts`):
- **Section** `columns: ColumnsDef` = `{ count, space, separator, equalWidth?, cols?: {width, space}[] | null }`
  (unequal columns when `equalWidth === false` and `cols` set). New `lineNumbers: LineNumbering | null`
  (`{ countBy, start, distance, restart: 'continuous'|'newPage'|'newSection' }`). `vAlign` now rendered.
- **Paragraph** attrs: `suppressLineNumbers`, `markRevision: BlockRevision | null` (tracked insertion/deletion
  of the paragraph mark — i.e. tracked split/merge/new/removed paragraphs), `propRevision: ParaPropRevision | null`
  (tracked paragraph formatting/style change, `before` = previous attrs).
- **table_row** attr `revision: BlockRevision | null` (tracked row insert/delete).
- **Mark `format_change`** `{ id, author, date, before: MarkJSON[] }` — tracked run-formatting change.
- **Mark `run_off`** `{ props: string[] }` — explicit "off" overrides of style-inherited run properties
  (bold/italic/underline/strike/caps/small_caps/hidden/vert_align). Part of FORMAT_MARKS.
- **bookmark** attr `kind: 'point'|'start'|'end'` — range bookmarks (REF shows text between start/end).
- **image / shape** attrs `position: ObjectPosition | null` (absolute floating anchor, Word positionH/V,
  `behindText`), `distance: WrapDistance | null`; shape gains `rotation`.
- Shortcuts: Ctrl/Cmd+Shift+V = Paste Formatting on all platforms; Paste Text = Ctrl+Alt+Shift+V
  (Cmd+Alt+Shift+V); Paste Special = Ctrl+Alt+V (Cmd+Ctrl+V).
- Ribbon combobox lists are portalled to `<body>` with fixed positioning (never inside overflow containers),
  and root containers use `overflow: clip` so nothing can scroll the window chrome.

## Model additions (round 3, 0.3.0)
Types in `src/core/model/schema.ts`. All additive; old documents load unchanged.
- **toc** gains `kind` (`toc | figures | index | bibliography`) and `options`: every generated list is this one block.
- **section** `pageBorders: PageBorders | null`.
- **image / shape** `effects: ObjectEffects | null`; image `source` (re-editable origin of diagrams and icons);
  shape `textStyle: ShapeTextStyle | null` (text boxes, WordArt).
- **content_control** inline atom (Word run-level `w:sdt`): text, checkbox, dropdown, combo, date.
- **Mark `text_effect`** `{ shadow, outline, glow }`, part of FORMAT_MARKS.
- **field** types CITATION, XE, MERGEFIELD, FORMULA (raw Word field code stays in `instruction`).
- **DocSettings**: `bibliography`, `theme`, `protection`, `autoHyphenation`.
- **Mark `proofing`** `{ lang: string | null, noProof }` = Word `w:lang` / `w:noProof`; `null` follows `settings.language`.

## Writing help (0.3.0)
Everything runs on this computer; no text leaves it. Preferences: `state/proofSettings.ts` (part of `useSettings`).
- **AutoCorrect** (`core/proofing/autocorrect.ts` decides, `editor/autocorrect.ts` applies): replaces the old input
  rules. A correction is its own undo step after the typed character, works with track changes, waits during IME
  composition, and is part of the main and the header/footer/note editors.
- **Proofing** (`renderer/src/proofing`): `checker.ts` checks changed paragraphs only, after typing stops, and caches
  results per immutable node. Hunspell (`spelling/`) does US spelling; Harper (WebAssembly, inline worker) does grammar,
  style and the spelling of other Englishes. `editor/proofing.ts` holds the underlines and maps them through edits.
  Text in other languages is left to Chromium's spelling checker (`app:set-spell-languages`).
- `core/proofing/text.ts` maps between a paragraph's plain text (no tracked deletions, objects as U+FFFC) and
  document positions. Use `proofText`, `mapRange` and `replaceProofRange` for anything that edits checked text.
- **Thesaurus** (`renderer/src/thesaurus`): `wordnet.txt.gz`, read in a worker on first use. Rebuild: `build/README.md`.
- **Quick Parts** (`renderer/src/quickparts`, `core/proofing/buildingBlocks.ts`): IndexedDB `mythra-quill`.
- **Read Aloud** (`renderer/src/readaloud`): local system voices only; marks words with the CSS Custom Highlight API,
  so it never dispatches a transaction.
- Licences of Harper and WordNet ship in `src/renderer/public/licenses`.

## Design and graphics (0.3.0)
- **Theme colours stay concrete `#rrggbb` in the document.** A theme change maps values (each slot and Word's tints and
  shades of it) from the old theme to the new one, and .docx export writes `w:themeColor`/`schemeClr` for values that
  match. So the twelve colours of a built-in theme must all differ. `settings.theme` null = Office.
- **Generated pictures** (diagrams, icons) are SVG images drawn by `drawSource(source)` (`model/generated.ts`). The source
  is also kept in the SVG's `<metadata>`, which survives a save in Word. .docx stores SVG plus a PNG fallback.
- **Shapes**: `model/shapeGeometry.ts` holds the preset geometry for screen, print and diagrams. Paths use absolute
  M/L/C/Q/A/Z only. `editor/picture.ts` draws pictures and shapes for the editor, print and PDF alike.
- **PNG rendering for .docx** (fallbacks, saturation) is a hook in `io/docx/raster.ts`; the renderer supplies it, so
  `src/core` stays free of the DOM.
- **Charts**: `editor/layout/chartDraw.ts` draws; `io/docx/charts.ts` writes `c:chart` with an embedded workbook.
- **Covers** are an own first section marked with the bookmark `_QuillCover`.
- `build/lucide-data.ts` is a Vite plugin that offers the icon outlines as `virtual:lucide-data`. Import it lazily only.

## Finding, keys and views (0.3.0)
How a new feature shows up in the parts of the UI that list everything:
- **Command search** (Alt+Q, Cmd+Shift+P on macOS): built from the registry when it opens, so a registered command
  is found by itself. Give the `CommandDef` a `description` and `keywords`, a `searchLabel` when the label only
  makes sense in its ribbon group, `needsArg` (with `choices`) when it does nothing without an argument, and
  `internal: true` to keep it out. `commands/commandInfo.ts` holds the same details for commands whose
  registration has none; tooltips, the shortcuts dialog and the Quick Access Toolbar use them too.
- **KeyTips** (Windows, `keytips/`): letters come from the ribbon controls on screen. A new control gets a unique
  letter by itself; add it to `WORD` in `letters.ts` only to match the letter Word uses.
- **Shortcuts** (`commands/shortcuts.ts`): defaults are the keyboard table plus the menu accelerators; the user's changes are
  saved per computer and sent to the main process (`main/windows/workspace.ts`), which rebuilds the menu.
  Read the current keys with `shortcutFor(id)`; never print a hard-coded one. Never call commands from a new keydown listener.
- **Repeat** (`commands/repeat.ts`, F4): remembers the last document command that ran through the registry, or the last typing.
- **Help** (`help/topics.ts`, `HELP_TOPICS`) and **What's New** (`help/whatsNew.ts`, `WHATS_NEW`): every feature adds its entry
  there. `help.test.ts` fails when an entry names a command that doesn't exist.
- **Views** (`views/`, `editor/outlineView.ts`): Outline, Multiple Pages, Focus Mode and the dark page are display only. The dark page is a
  screen-only CSS filter, so print, PDF and page images stay white.
- **Find** (`state/find.ts`, `state/findStory.ts`): one search for the pane, the dialog and highlighting, over
  `findMatches` in core. Headers, footers and notes are "stories"; their matches open in the header or note editor.
