import { app, ipcMain, safeStorage, shell, type IpcMainInvokeEvent, type IpcMainEvent } from 'electron'
import { mkdirSync } from 'node:fs'
import { z } from 'zod'
import { ATTACHMENT_LIMITS, type ClaudeStatus, type HistoryMessage, type SessionSummary } from '../../core/api/protocol'
import { chatRecord, chatText, chatTitle, forgetChat, noteChat } from './chats'
import { cancelQuick, closeQuick, prewarmQuick, runQuick } from './quick'
import type { ClaudeSession } from './session'
import { getApiKey, getSettings, updateSettings } from './settings'
import { findCli, openLoginTerminal, probeLogin, sessionDirectory } from './runtime'
import { assertTrustedSender } from './trusted'

// The Agent SDK is large and nothing needs it until Claude is used: loaded on first use, not at launch.
const loadSdk = () => import('@anthropic-ai/claude-agent-sdk')
const loadSession = () => import('./session')

const sessions = new Map<number, ClaudeSession>()
const linked = new Set<number>()
let registered = false
function watchOwner(event: IpcMainInvokeEvent): void {
  const id = event.sender.id
  if (linked.has(id)) return
  linked.add(id)
  event.sender.once('destroyed', () => { cancelQuick(id); sessions.get(id)?.close(); sessions.delete(id); linked.delete(id) })
  event.sender.on('did-start-navigation', (_e, _url, inPlace, mainFrame) => { if (mainFrame && !inPlace) { cancelQuick(id); sessions.get(id)?.close(); sessions.delete(id) } })
}
const trusted = assertTrustedSender
async function history(): Promise<SessionSummary[]> {
  const { listSessions } = await loadSdk()
  mkdirSync(sessionDirectory(), { recursive: true })
  return (await listSessions({ dir: sessionDirectory(), limit: 100, includeWorktrees: false })).map(s => { const known = chatRecord(s.sessionId); return { id: s.sessionId, title: known?.title || chatTitle(s.summary), updatedAt: s.lastModified, ...(known ? { document: { path: known.path, name: known.name } } : {}) } })
}
async function validateSession(id: string): Promise<void> { if (!(await history()).some(s => s.id === id)) throw new Error('Session not found in Mythra Quill history.') }

const documentSchema = z.strictObject({ path: z.string().max(4096).nullable(), name: z.string().max(300) })
const attachmentsSchema = z.array(z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('text'), name: z.string().max(300), text: z.string().max(ATTACHMENT_LIMITS.text) }),
  z.strictObject({ kind: z.literal('image'), name: z.string().max(300), mediaType: z.enum(['image/png', 'image/jpeg', 'image/gif', 'image/webp']), data: z.string().max(ATTACHMENT_LIMITS.image).regex(/^[A-Za-z0-9+/]+={0,2}$/) }),
  z.strictObject({ kind: z.literal('pdf'), name: z.string().max(300), data: z.string().max(ATTACHMENT_LIMITS.image).regex(/^[A-Za-z0-9+/]+={0,2}$/) })
])).max(ATTACHMENT_LIMITS.count).refine(files => files.reduce((sum, f) => sum + (f.kind === 'text' ? f.text.length : f.data.length), 0) <= ATTACHMENT_LIMITS.total, 'The attached files are too large.')

/** Per-WebContents sessions: no global BrowserWindow, no cross-window tool replies. */
export function registerClaudeIpc(): void {
  if (registered) return; registered = true
  ipcMain.handle('claude:settings', event => { trusted(event); return getSettings() })
  ipcMain.handle('claude:open-link', async (event, raw: unknown) => {
    trusted(event); const url = new URL(z.string().max(8192).parse(raw))
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error('Only ordinary HTTP(S) links can be opened.')
    await shell.openExternal(url.href)
  })
  ipcMain.handle('claude:update-settings', (event, raw: unknown) => {
    trusted(event); const result = updateSettings(raw)
    for (const session of sessions.values()) session.close()
    closeQuick()
    return result
  })
  ipcMain.handle('claude:status', async event => {
    trusted(event)
    const secureStorage = safeStorage.isEncryptionAvailable()
    try {
      const { path: cliPath, source: cliSource } = findCli(getSettings().cliPath)
      const base = { cliPath, cliSource, secureStorage }
      if (getApiKey()) return { ...base, ready: true, auth: 'api-key', message: 'Using the Anthropic API key you added in Mythra Quill settings.' } satisfies ClaudeStatus
      if (process.env.CLAUDE_CODE_USE_BEDROCK === '1' || process.env.CLAUDE_CODE_USE_VERTEX === '1') return { ...base, ready: true, auth: 'api-key', message: 'Using the cloud provider configured for Claude Code.' } satisfies ClaudeStatus
      const login = await probeLogin(cliPath)
      if (login.loggedIn) return { ...base, ready: true, auth: 'claude-code', authMethod: login.method, message: login.method === 'claude.ai' ? 'Signed in to Claude Code with your Claude account.' : 'Signed in to Claude Code.' } satisfies ClaudeStatus
      if (login.loggedIn === false) return { ...base, ready: false, auth: 'missing', message: 'Claude Code is installed but not signed in. Sign in with your own Claude account (or add your own API key).' } satisfies ClaudeStatus
      return { ...base, ready: true, auth: 'unknown', message: 'Could not check the Claude Code sign-in. If replies fail, run “claude” in a terminal and sign in.' } satisfies ClaudeStatus
    } catch (err) { return { ready: false, auth: 'missing', message: err instanceof Error ? err.message : String(err), secureStorage } satisfies ClaudeStatus }
  })
  ipcMain.handle('claude:login', event => { trusted(event); openLoginTerminal(findCli(getSettings().cliPath).path) })
  ipcMain.handle('claude:history', event => { trusted(event); return history() })
  ipcMain.handle('claude:resume', async (event, raw: unknown) => {
    trusted(event); const id = z.string().uuid().parse(raw); await validateSession(id)
    const { ClaudeSession } = await loadSession(), { getSessionMessages } = await loadSdk()
    if ([...sessions.values()].some(s => s.owner.id !== event.sender.id && s.id === id && !s.closed)) throw new Error('This chat is open in another window. Start a new chat instead.')
    sessions.get(event.sender.id)?.close()
    watchOwner(event)
    const session = new ClaudeSession(event.sender, getSettings(), id); session.id = id; sessions.set(event.sender.id, session)
    const messages = await getSessionMessages(id, { dir: sessionDirectory(), limit: 300 })
    return messages.flatMap(m => {
      if (m.parent_tool_use_id || (m.type !== 'user' && m.type !== 'assistant')) return []
      const content = (m.message as { content?: unknown })?.content
      const text = typeof content === 'string' ? content : Array.isArray(content) ? content.filter(b => b.type === 'text').map(b => b.text).join('\n') : ''
      const { text: clean, attachments } = chatText(text)
      return clean ? [{ id: m.uuid, role: m.type, text: clean, ...(attachments.length ? { attachments } : {}) } satisfies HistoryMessage] : []
    })
  })
  ipcMain.handle('claude:new', event => { trusted(event); sessions.get(event.sender.id)?.close(); sessions.delete(event.sender.id) })
  ipcMain.handle('claude:send', async (event, raw: unknown) => {
    trusted(event)
    const turn = z.object({ text: z.string().trim().min(1).max(50000), context: z.record(z.string(), z.unknown()), attachments: attachmentsSchema.optional(), document: documentSchema.optional() }).parse(raw)
    if (JSON.stringify(turn.context).length > 20000) throw new Error('Live context too large.')
    const { ClaudeSession } = await loadSession()
    if (event.sender.isDestroyed()) return
    const settings = getSettings()
    const id = event.sender.id
    let session = sessions.get(id)
    if (!session || session.closed) {
      watchOwner(event)
      session = new ClaudeSession(event.sender, settings, session?.id || undefined); sessions.set(id, session)
    }
    if (turn.document) session.chat = { title: turn.text.replace(/\s+/g, ' ').slice(0, 120), ...turn.document }
    session.send(turn)
    if (session.id && session.chat) noteChat(session.id, session.chat)
  })
  ipcMain.handle('claude:delete-chat', async (event, raw: unknown) => {
    trusted(event); const id = z.uuid().parse(raw); await validateSession(id)
    if ([...sessions.values()].some(s => s.owner.id !== event.sender.id && s.id === id && !s.closed)) throw new Error('This chat is open in another window.')
    const own = sessions.get(event.sender.id); if (own?.id === id) { own.close(); sessions.delete(event.sender.id) }
    const { deleteSession } = await loadSdk()
    await deleteSession(id, { dir: sessionDirectory() }); forgetChat(id)
  })
  /** The document of a chat got a name or a new one (Save As). */
  ipcMain.handle('claude:chat-document', (event, raw: unknown) => {
    trusted(event); const document = documentSchema.parse(raw), session = sessions.get(event.sender.id)
    if (session?.chat) { session.chat = { ...session.chat, ...document }; if (session.id) noteChat(session.id, session.chat) }
  })
  ipcMain.handle('claude:quick-prewarm', event => { trusted(event); try { prewarmQuick() } catch { /* the request itself reports what is wrong */ } })
  ipcMain.handle('claude:quick-start', (event, raw: unknown) => { trusted(event); watchOwner(event); return runQuick(event.sender, raw) })
  ipcMain.handle('claude:quick-cancel', (event, raw: unknown) => { trusted(event); cancelQuick(event.sender.id, z.uuid().parse(raw)) })
  ipcMain.handle('claude:interrupt', async event => { trusted(event); await sessions.get(event.sender.id)?.interrupt() })
  ipcMain.on('claude:tool-response', (event, raw: unknown) => {
    try { trusted(event) } catch { return }
    const parsed = z.object({ requestId: z.string().uuid(), result: z.record(z.string(), z.unknown()).optional(), error: z.string().optional() }).safeParse(raw)
    if (parsed.success) sessions.get(event.sender.id)?.receive(parsed.data)
  })
  app.on('before-quit', () => { closeQuick(true); for (const s of sessions.values()) s.close() })
}
