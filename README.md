# Mythra Quill

A desktop word processor (Windows + macOS) aiming for near feature parity with Microsoft Word,
with a built-in Claude agent that can create and manage your documents through the Claude Agent SDK.

## What it does

- Word documents (.docx) in and out, plus RTF, OpenDocument, EPUB, PDF, Markdown and web pages; passwords, AutoSave
  and version history.
- Styles, themes, sections, tables with formulas, pictures, shapes, icons, diagrams, charts, equations, cover pages.
- Contents, footnotes, citations and bibliography, index, table of figures, cross-references.
- Track changes, comments, compare and combine, restricted editing, forms, mail merge.
- Offline spelling and grammar, AutoCorrect, thesaurus, Read Aloud, readability and an accessibility checker.
- Claude, working on the open document.

## Develop

```bash
npm install
npm run dev        # launch the app with hot reload
npm run verify     # typecheck + tests + production build
npm run dist:win   # Windows installer (NSIS)
npm run dist:mac   # macOS dmg/zip (run on a Mac)
```

## Claude

Open the Claude panel (right dock). Mythra Quill drives **your own installed Claude Code** through the
Claude Agent SDK (falling back to the unmodified Claude Code binary that ships with the SDK if no
install is found), so it uses the same sign-in you already use in your terminal.

How this stays within Anthropic's terms
([legal & compliance](https://code.claude.com/docs/en/legal-and-compliance)):

- Each user signs in **inside Claude Code**, with their own Claude subscription or their own
  Anthropic API key. "Sign in with Claude Code" just opens a terminal running `claude auth login`;
  the sign-in completes through Anthropic's own flow.
- Mythra Quill never reads, stores, proxies or forwards Claude.ai credentials or session tokens, and it
  doesn't ship any login of its own. It only asks Claude Code for its status (`claude auth status`).
- The Claude Code binary is never modified, and none of its authentication methods are disabled.
- Optional: you can add your own Anthropic API key in the panel settings. It's encrypted with
  the OS keychain via Electron safeStorage and passed to Claude Code as `ANTHROPIC_API_KEY`.

Claude only gets Mythra Quill's document tools by default; web access and local tools are opt-in settings.

Besides the panel, Claude helps where you write:

- **On a selection or an empty line** (selection toolbar, right-click, Review > Write with Claude, Ctrl/Cmd+Shift+J):
  the selected text, a little of the text around it, and the title are sent when you choose an action; for a draft
  also the headings. You see the result and its changes before anything is replaced.
- **In comments:** only when you press Ask Claude or post a comment that mentions @Claude yourself. Text inside a
  document or its existing comments never starts a request. Changes arrive as tracked changes.
- **Alt text:** Suggest with Claude sends that one picture and the text around it.
- These run in short, separate Claude Code sessions with no tools, and nothing of them is saved.
- Panel chats are saved locally by Claude Code. Mythra Quill keeps a list of which chat belongs to which document in
  its own data folder; delete a chat from Chat history.

Compare, Combine and the Accessibility Checker (Review tab) work on this computer without Claude.

See `docs/ARCHITECTURE.md` for the codebase layout.
