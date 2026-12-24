import { TextSelection } from 'prosemirror-state'
import { executeTool, needsIcons, type IconLibrary, type ToolContext } from '@core/api'
import type { ToolRequest } from '@core/api/protocol'
import { docAttrs, documentStats, findBlockById, paragraphText } from '@core/model/document'
import { paragraphAt, selectedText } from '@core/commands/query'
import { documentTitle, useDoc } from '../state/doc'
import { mergeHost } from '../mailings/host'
import { cancelApprovals, needsApproval, requestApproval, resolveApproval } from './approvals'

let started = false
let icons: IconLibrary | undefined
/** The outlines are a lazy chunk; tools run synchronously, so load it first. */
async function loadIcons(): Promise<void> {
  if (icons) return
  const lib = await import('../pictures/iconLibrary')
  icons = { search: lib.searchIcons, find: n => { const name = lib.resolveIcon(n), node = name && lib.iconNode(name); return name && node ? { name, node } : null } }
}
let replacingFromTool = false

export function toolContext(): ToolContext {
  const s = useDoc.getState()
  return {
    getState: () => useDoc.getState().state,
    dispatch: tr => useDoc.getState().dispatch(tr),
    replaceDocument: doc => { replacingFromTool = true; try { useDoc.getState().setDocument(doc, null) } finally { replacingFromTool = false } },
    dirty: s.dirty, filePath: s.filePath, fileName: s.filePath ?? documentTitle(s), layout: s.layout ?? undefined, merge: mergeHost, icons
  }
}

/** Lifetime is the renderer's, not the dock's: closing the dock must not strand MCP calls. */
export function ensureClaudeExecutor(): void {
  if (started || !window.api?.claude?.onToolRequest) return
  started = true
  const cancelled = new Set<string>()
  const completed = new Map<string, { result?: Record<string, unknown>; error?: string }>()
  const inFlight = new Set<string>()
  let currentSession = ''
  const staleSessions = new Set<string>()
  window.api.claude.onEvent(event => { if (event.type === 'session') currentSession = event.id })
  window.api.claude.onToolCancel(id => { cancelled.add(id); resolveApproval(id, false); if (cancelled.size > 500) cancelled.delete(cancelled.values().next().value!) })
  window.api.claude.onToolRequest(async (request: ToolRequest) => {
    const { requestId } = request
    if (completed.has(requestId)) { window.api.claude.respondToTool({ requestId, ...completed.get(requestId) }); return }
    if (inFlight.has(requestId)) return // The original pending approval will send the single response.
    if (cancelled.has(requestId) || staleSessions.has(request.sessionId) || Date.now() > request.deadline) { window.api.claude.respondToTool({ requestId, error: 'Cancelled, expired, or stale-document tool request.' }); return }
    inFlight.add(requestId)
    try {
      const generation = useDoc.getState().generation
      const document = useDoc.getState().state.doc
      if (needsIcons(request.tool, request.args)) await loadIcons()
      if (needsApproval(request.tool, request.args) && !await requestApproval(request)) throw new Error('User declined or confirmation expired. No changes made.')
      if (cancelled.has(requestId) || staleSessions.has(request.sessionId) || Date.now() > request.deadline || generation !== useDoc.getState().generation || document !== useDoc.getState().state.doc) throw new Error('Tool cancelled or document changed before approval. No changes made. Read the document again before retrying.')
      // Synchronous + transactional: stop cannot interrupt half a committed document change.
      const result = executeTool(toolContext(), request.tool, request.args)
      completed.set(requestId, { result })
      window.api.claude.respondToTool({ requestId, result })
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err)
      completed.set(requestId, { error }); window.api.claude.respondToTool({ requestId, error })
    } finally { inFlight.delete(requestId) }
    if (completed.size > 200) completed.delete(completed.keys().next().value!)
  })
  // An old model response must never act on a freshly opened/replaced document.
  useDoc.subscribe((state, previous) => {
    if (state.generation !== previous.generation && !replacingFromTool) {
      if (currentSession) staleSessions.add(currentSession)
      cancelApprovals()
      currentSession = ''
      void window.api.claude.newChat().catch(() => {})
    }
  })
}

const clip = (s: string, n: number) => s.length > n ? s.slice(0, n) + `… [${s.length - n} more chars; use read tools]` : s
/** Small, bounded per-turn context: where the user is and what is selected. */
export function liveContext(): Record<string, unknown> {
  const s = useDoc.getState()
  const { state } = s
  const para = paragraphAt(state)
  const attrs = docAttrs(state.doc)
  return {
    document: clip(documentTitle(s), 200), saved: !s.dirty, path: s.filePath ? clip(s.filePath, 1000) : null,
    words: documentStats(state.doc).words, pages: s.layout?.pageCount ?? null, currentPage: s.layout?.currentPage ?? null,
    trackChanges: attrs.settings.trackChanges, language: clip(attrs.settings.language, 100),
    addressing: 'Use stable block ids plus {find, occurrence} or {start,end} UTF-16 content offsets; inline objects count as 1. Multi-paragraph offsets may include endBlock. Read current ids after document replacement.',
    selection: state.selection.empty ? null : clip(selectedText(state), 2000),
    cursorBlock: para ? { id: para.node.attrs.id, style: para.node.attrs.styleId, text: clip(paragraphText(para.node), 600) } : null
  }
}

/** Select a block by id and scroll it into view (tool-card "Jump to"). */
export function jumpToBlock(id: string): boolean {
  const { state, dispatch, view } = useDoc.getState()
  const found = findBlockById(state.doc, id)
  if (!found) return false
  const pos = Math.min(found.pos + 1, state.doc.content.size)
  dispatch(state.tr.setSelection(TextSelection.near(state.doc.resolve(pos))).scrollIntoView())
  view?.focus()
  return true
}
