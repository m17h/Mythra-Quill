import type { WebContents } from 'electron'
import { mkdirSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import type { Options, Query, SDKMessage, SDKUserMessage, WarmQuery } from '@anthropic-ai/claude-agent-sdk'
import { QUICK_SYSTEM, quickPrompt, quickRequestSchema, type QuickErrorKind, type QuickEvent } from '../../core/quick'
import type { ClaudeSettings } from '../../core/api/protocol'
import { cliOptions, resolveCli, sessionDirectory } from './runtime'
import { getApiKey, getSettings } from './settings'

/**
 * Quick actions (rewrite a selection, draft at the cursor, answer a comment, describe a picture).
 *
 * Every request is its own Claude Code run with one turn, no tools, no MCP servers and nothing saved: it can't touch
 * the document, the disk or the web, and it never joins the panel's chat. Only text comes back, and the window decides
 * what to do with it. A run can be started ahead of time ("warm"), so the first words arrive sooner.
 */
const WARM_FOR = 4 * 60_000
const MAX_RUNNING = 4
const MAX_RESULT = 200_000

interface Warm { key: string; query: Promise<WarmQuery>; timer: ReturnType<typeof setTimeout>; dead: boolean }
interface Running { owner: number; cancelled: boolean; query?: Query; stop: AbortController }
let warm: Warm | undefined
const running = new Map<string, Running>()

function options(settings: ClaudeSettings, abortController: AbortController): Options {
  const cwd = sessionDirectory(); mkdirSync(cwd, { recursive: true })
  return {
    ...cliOptions(resolveCli(settings.cliPath), getApiKey()), cwd, abortController,
    model: settings.model, effort: 'low', systemPrompt: QUICK_SYSTEM, includePartialMessages: true,
    maxTurns: 1, persistSession: false, settingSources: [], skills: [], plugins: [],
    tools: [], allowedTools: [], mcpServers: {}, strictMcpConfig: true, permissionMode: 'default',
    canUseTool: async () => ({ behavior: 'deny', message: 'Quick actions have no tools.' })
  }
}
const keyOf = (s: ClaudeSettings): string => JSON.stringify([s.model, s.cliPath, s.hasApiKey])
type Started = { query: Promise<WarmQuery>; stop: AbortController }
const controllers = new WeakMap<Promise<WarmQuery>, AbortController>()
function start(settings: ClaudeSettings): Started {
  const stop = new AbortController()
  const query = (async () => { const { startup } = await import('@anthropic-ai/claude-agent-sdk'); return startup({ options: options(settings, stop), initializeTimeoutMs: 30_000 }) })() // loaded on first use, not at launch
  controllers.set(query, stop)
  return { query, stop }
}
function drop(): void {
  const w = warm; warm = undefined
  if (!w) return
  clearTimeout(w.timer); w.dead = true
  void w.query.then(q => q.close(), () => {})
}
/** Starts Claude Code ahead of a likely request. Sends nothing to Claude; closes by itself if it isn't used. */
export function prewarmQuick(): void {
  const settings = getSettings(), key = keyOf(settings)
  if (warm?.key === key) { clearTimeout(warm.timer); warm.timer = setTimeout(drop, WARM_FOR); return }
  drop()
  const { query } = start(settings)
  const mine: Warm = warm = { key, query, dead: false, timer: setTimeout(drop, WARM_FOR) }
  query.catch(() => { if (warm === mine) { clearTimeout(mine.timer); warm = undefined } })
}
function take(settings: ClaudeSettings): Started {
  if (warm && warm.key === keyOf(settings)) { const w = warm; warm = undefined; clearTimeout(w.timer); return { query: w.query, stop: controllers.get(w.query)! } }
  drop()
  return start(settings)
}

export function classifyError(code: string | undefined, text: string): QuickErrorKind {
  if (code === 'authentication_failed' || code === 'oauth_org_not_allowed' || code === 'cloud_credential_error' || /not logged in|please run \/login|invalid api key|oauth token (?:has )?expired|\b401\b/i.test(text)) return 'signed-out'
  if (/was not found\. Install Claude Code|CLI override must|not a shell wrapper/i.test(text)) return 'not-installed'
  if (code === 'rate_limit' || code === 'billing_error' || /usage limit|rate limit|credit balance/i.test(text)) return 'limit'
  if (code === 'max_output_tokens' || /prompt is too long/i.test(text)) return 'too-long'
  if (/ENOTFOUND|ECONNREFUSED|ECONNRESET|EAI_AGAIN|ETIMEDOUT|ENETUNREACH|unable to connect|connection error|fetch failed|network/i.test(text)) return 'offline'
  return 'error'
}
const MESSAGES: Record<Exclude<QuickErrorKind, 'error'>, string> = {
  'signed-out': 'Claude Code isn’t signed in. Sign in with your own Claude account, then try again.',
  'not-installed': 'Claude Code was not found on this computer. Install it, or set its location in the Claude panel’s settings.',
  offline: 'Claude can’t be reached. Check your internet connection and try again.',
  limit: 'You’ve reached your Claude usage limit for now.',
  refused: 'Claude declined this request. Try wording it differently.',
  'too-long': 'That is too much text for one go. Select a shorter passage.'
}

export async function runQuick(owner: WebContents, raw: unknown): Promise<void> {
  const request = quickRequestSchema.parse(raw), { id } = request
  if (running.has(id)) throw new Error('This request is already running.')
  if ([...running.values()].filter(r => r.owner === owner.id).length >= MAX_RUNNING) throw new Error('Claude is already working on several requests. Wait for one to finish or cancel it.')
  let finished = false
  const send = (event: QuickEvent): void => {
    if (finished || owner.isDestroyed()) return
    if (event.type === 'done' || event.type === 'error') finished = true
    owner.send('claude:quick-event', event)
  }
  const fail = (code: string | undefined, text: string): void => { const kind = classifyError(code, text); send({ id, type: 'error', kind, message: kind === 'error' ? text || 'Claude could not finish this request.' : kind === 'limit' && text ? text : MESSAGES[kind] }) }
  let job: Started
  try { job = take(getSettings()) } catch (err) { fail(undefined, errorText(err)); return }
  const run: Running = { owner: owner.id, cancelled: false, stop: job.stop }
  running.set(id, run)
  send({ id, type: 'started' })
  let text = '', code: string | undefined, spawned: WarmQuery | undefined
  try {
    spawned = await job.query
    if (run.cancelled) return
    const prompt = quickPrompt(request, randomBytes(9).toString('hex'))
    run.query = spawned.query(request.image ? withImage(prompt, request.image) : prompt)
    for await (const msg of run.query as AsyncIterable<SDKMessage>) {
      if (run.cancelled) return
      if (msg.type === 'stream_event') {
        if (msg.event.type === 'content_block_delta' && msg.event.delta.type === 'text_delta') { text += msg.event.delta.text; send({ id, type: 'text', text: msg.event.delta.text }); if (text.length > MAX_RESULT) { fail('max_output_tokens', ''); return } }
      } else if (msg.type === 'assistant') {
        code = msg.error
      } else if (msg.type === 'system' && msg.subtype === 'api_retry') {
        // Offline, Claude Code would keep trying for minutes; say so after a second failed try.
        if (msg.error_status === null && msg.attempt >= 2) { fail(undefined, 'network'); return }
        send({ id, type: 'retrying' })
      } else if (msg.type === 'result') {
        if (msg.stop_reason === 'refusal') send({ id, type: 'error', kind: 'refused', message: MESSAGES.refused })
        else if (msg.subtype === 'success' && !msg.is_error && !code) send({ id, type: 'done', text: text || msg.result })
        else fail(code, msg.subtype === 'success' ? msg.result : msg.errors.join('\n'))
        return
      }
    }
    if (!run.cancelled) fail(code, 'Claude Code stopped before it finished.')
  } catch (err) { if (!run.cancelled) fail(code, errorText(err)) }
  finally { running.delete(id); run.query?.close(); spawned?.close(); if (run.cancelled) job.stop.abort() }
}
async function* withImage(text: string, image: { mediaType: 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp'; data: string }): AsyncGenerator<SDKUserMessage> {
  yield { type: 'user', parent_tool_use_id: null, message: { role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: image.mediaType, data: image.data } }, { type: 'text', text }] } }
}
export function cancelQuick(owner: number, id?: string): void {
  for (const [key, run] of running) if (run.owner === owner && (!id || key === id)) { run.cancelled = true; run.stop.abort(); run.query?.close(); running.delete(key) }
}
/** Settings changed or the app is closing. */
export function closeQuick(all = false): void { drop(); if (all) for (const run of new Set([...running.values()].map(r => r.owner))) cancelQuick(run) }
function errorText(err: unknown): string { return err instanceof Error ? err.message : String(err) }
