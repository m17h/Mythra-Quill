/** Explicit opt-in only: exercises the production Agent SDK/CLI/MCP/renderer-tool path once. */
import { expect, it, vi } from 'vitest'
import type { WebContents } from 'electron'
import { join, resolve, sep } from 'node:path'
import { rm } from 'node:fs/promises'
import { createEditorState } from '../../core/model/state'
import { executeTool, type ToolContext } from '../../core/api'
import type { ClaudeEvent, ToolRequest } from '../../core/api/protocol'
vi.mock('electron', () => ({ app: { getVersion: () => '0.1.0', getPath: () => join(process.cwd(), 'src', 'main', 'claude', '.smoke-runtime') } }))
vi.mock('./settings', () => ({ getApiKey: () => undefined }))
import { findCli, probeLogin } from './runtime'
import { ClaudeSession } from './session'
it.runIf(process.env.QUILL_LIVE_SMOKE === '1')('live signed-in CLI smoke (one minimal read-only turn)', async context => {
  let cli: ReturnType<typeof findCli>
  try { cli = findCli() } catch { console.log('Quill runtime probe: no Claude CLI installed; skipping'); context.skip(); return }
  const login = await probeLogin(cli.path)
  console.log('Quill runtime probe:', JSON.stringify({ source: cli.source, loggedIn: login.loggedIn, method: login.method }))
  if (cli.source !== 'installed' || login.loggedIn !== true) { context.skip(); return }
  let state = createEditorState(), session: ClaudeSession | undefined, calls = 0
  const ctx: ToolContext = { getState: () => state, dispatch: tr => { state = state.apply(tr) }, replaceDocument: () => { throw new Error('Read-only smoke') } }
  let resolveFinished!: () => void, reject!: (err: Error) => void
  const finished = new Promise<void>((ok, fail) => { resolveFinished = ok; reject = fail })
  const timer = setTimeout(() => reject(new Error('Live smoke timed out')), 90000)
  const owner = {
    isDestroyed: () => false,
    send: (channel: string, data: unknown) => {
      if (channel === 'claude:tool-request') {
        const request = data as ToolRequest
        if (request.tool !== 'get_document_overview' || calls >= 1) { session!.receive({ requestId: request.requestId, error: 'Smoke only permits one overview call.' }); return }
        calls++
        try { session!.receive({ requestId: request.requestId, result: executeTool(ctx, request.tool, request.args) }) } catch (e) { reject(e as Error) }
      } else if (channel === 'claude:event') {
        const event = data as ClaudeEvent
        if (event.type === 'error') reject(new Error(event.message))
        if (event.type === 'result') { console.log('Quill SDK live result:', JSON.stringify({ calls, cost: event.cost, inputTokens: event.inputTokens, outputTokens: event.outputTokens, durationMs: event.durationMs })); resolveFinished() }
      }
    }
  } as unknown as WebContents
  try {
    session = new ClaudeSession(owner, { model: 'haiku', effort: 'low', allowWeb: false, allowLocalTools: false, cliPath: cli.path, hasApiKey: false })
    session.send({ text: 'Smoke test: call get_document_overview exactly once. Then reply only "OK". Do not call any other tools or edit anything.', context: { smoke: true } })
    await finished; expect(calls).toBe(1)
  } finally {
    clearTimeout(timer); session?.close()
    // Fixed, workspace-contained scratch directory created only by this harness.
    const scratch = resolve(process.cwd(), 'src', 'main', 'claude', '.smoke-runtime')
    if (!scratch.startsWith(resolve(process.cwd(), 'src', 'main', 'claude') + sep)) throw new Error('Scratch cleanup escaped owned directory')
    await rm(scratch, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 })
  }
}, 100000)
