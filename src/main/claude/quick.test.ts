import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Options, SDKMessage, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import type { WebContents } from 'electron'
import type { QuickEvent } from '../../core/quick'

type Run = { options: Options; prompt?: string | AsyncIterable<SDKUserMessage>; feed(msg: unknown): void; end(): void; closed: boolean }
const mock = vi.hoisted(() => ({ runs: [] as Run[], fail: undefined as Error | undefined, model: 'sonnet' }))
vi.mock('@anthropic-ai/claude-agent-sdk', () => ({
  startup: async ({ options }: { options: Options }) => {
    if (mock.fail) throw mock.fail
    const queue: SDKMessage[] = []; let wake: (() => void) | undefined, over = false
    const run: Run = { options, closed: false, feed: m => { queue.push(m as SDKMessage); wake?.() }, end: () => { over = true; wake?.() } }
    mock.runs.push(run)
    const close = () => { run.closed = true; run.end() }
    return { close, query: (prompt: string) => { run.prompt = prompt; return { close, async *[Symbol.asyncIterator]() { while (true) { if (queue.length) yield queue.shift()!; else if (over) return; else await new Promise<void>(r => { wake = r }) } } } } }
  }
}))
vi.mock('./runtime', () => ({ cliOptions: () => ({}), resolveCli: () => '/fake/claude', sessionDirectory: () => 'node_modules/.cache/quill-session-test' }))
vi.mock('./settings', () => ({ getApiKey: () => undefined, getSettings: () => ({ model: mock.model, effort: 'max', allowWeb: true, allowLocalTools: true, cliPath: '', hasApiKey: false }) }))
import { cancelQuick, classifyError, closeQuick, prewarmQuick, runQuick } from './quick'

const uuid = (n: number) => `0b0f3a52-2c1f-4b61-9f0a-0a4a5f8f1c${String(n).padStart(2, '0')}`
function owner(id = 1) { const events: QuickEvent[] = []; return { events, web: { id, isDestroyed: () => false, send: (_c: string, e: QuickEvent) => events.push(e) } as unknown as WebContents } }
const delta = (text: string) => ({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text } } })
const result = (over: object = {}) => ({ type: 'result', subtype: 'success', is_error: false, stop_reason: 'end_turn', result: '', ...over })
const settle = () => new Promise(r => setTimeout(r, 0))
beforeEach(() => { mock.runs.length = 0; mock.fail = undefined; mock.model = 'sonnet' })
afterEach(() => closeQuick(true))

describe('quick actions (mocked SDK, no paid requests)', () => {
  it('streams a reply from a run that has no tools, no servers and keeps nothing, whatever the panel allows', async () => {
    const o = owner(), done = runQuick(o.web, { id: uuid(1), action: 'improve', text: 'Hello there' }); await settle()
    const { options, prompt } = mock.runs[0]
    expect(options).toMatchObject({ tools: [], allowedTools: [], mcpServers: {}, strictMcpConfig: true, settingSources: [], persistSession: false, maxTurns: 1, model: 'sonnet', effort: 'low' })
    expect(await options.canUseTool!('Bash', {}, {} as never)).toMatchObject({ behavior: 'deny' })
    expect(prompt).toContain('Hello there')
    mock.runs[0].feed(delta('Hi ')); mock.runs[0].feed(delta('there')); mock.runs[0].feed(result()); await done
    expect(o.events.map(e => e.type)).toEqual(['started', 'text', 'text', 'done'])
    expect(o.events.at(-1)).toMatchObject({ text: 'Hi there' })
    expect(mock.runs[0].closed).toBe(true)
  })
  it('uses a different marker name each time', async () => {
    const o = owner(); void runQuick(o.web, { id: uuid(1), action: 'improve', text: 'A' }); void runQuick(o.web, { id: uuid(2), action: 'improve', text: 'A' }); await settle()
    const names = mock.runs.map(r => /<doc-([0-9a-f]+) /.exec(String(r.prompt))![1])
    expect(names[0]).toHaveLength(18); expect(names[0]).not.toBe(names[1])
  })
  it('uses the run that was started ahead, unless the model changed', async () => {
    prewarmQuick(); prewarmQuick(); await settle(); expect(mock.runs).toHaveLength(1)
    const o = owner(); void runQuick(o.web, { id: uuid(1), action: 'improve', text: 'A' }); await settle()
    expect(mock.runs).toHaveLength(1)
    prewarmQuick(); await settle(); mock.model = 'opus'
    void runQuick(o.web, { id: uuid(2), action: 'improve', text: 'A' }); await settle()
    expect(mock.runs[1].closed).toBe(true); expect(mock.runs[2].options.model).toBe('opus')
  })
  it('stops when cancelled, only for the window that asked, and says nothing more', async () => {
    const o = owner(), done = runQuick(o.web, { id: uuid(1), action: 'improve', text: 'A' }); await settle()
    cancelQuick(2, uuid(1)); expect(mock.runs[0].closed).toBe(false)
    cancelQuick(1, uuid(1)); await done
    expect(mock.runs[0].closed).toBe(true); expect(o.events.map(e => e.type)).toEqual(['started'])
  })
  it('explains sign-in, connection, limits and refusals', async () => {
    const ask = async (...messages: unknown[]) => { const o = owner(), n = mock.runs.length, done = runQuick(o.web, { id: uuid(9), action: 'improve', text: 'A' }); await settle(); for (const m of messages) mock.runs[n].feed(m); await done; return o.events.at(-1) }
    expect(await ask({ type: 'assistant', error: 'authentication_failed' }, result({ is_error: true, result: 'Not logged in' }))).toMatchObject({ type: 'error', kind: 'signed-out' })
    const retry = (attempt: number) => ({ type: 'system', subtype: 'api_retry', attempt, error_status: null, error: 'unknown' })
    expect(await ask(retry(1), retry(2))).toMatchObject({ kind: 'offline' })
    expect(await ask({ type: 'assistant', error: 'rate_limit' }, result({ is_error: true, result: 'Resets at 5pm' }))).toMatchObject({ kind: 'limit', message: 'Resets at 5pm' })
    expect(await ask(result({ stop_reason: 'refusal' }))).toMatchObject({ kind: 'refused' })
    mock.fail = new Error('spawn failed'); const o = owner(); await runQuick(o.web, { id: uuid(3), action: 'improve', text: 'A' })
    expect(o.events.at(-1)).toMatchObject({ kind: 'error', message: 'spawn failed' })
    expect(classifyError(undefined, 'getaddrinfo ENOTFOUND api')).toBe('offline')
  })
  it('sends a picture as an image block', async () => {
    void runQuick(owner().web, { id: uuid(1), action: 'altText', image: { mediaType: 'image/png', data: 'AAAA' } }); await settle()
    const first = (await (mock.runs[0].prompt as AsyncIterable<SDKUserMessage>)[Symbol.asyncIterator]().next()).value as SDKUserMessage
    expect(first.message.content[0]).toMatchObject({ type: 'image', source: { media_type: 'image/png', data: 'AAAA' } })
  })
  it('limits how much runs at once and checks what it is given', async () => {
    const o = owner(); for (let i = 1; i <= 4; i++) void runQuick(o.web, { id: uuid(i), action: 'improve', text: 'A' })
    await expect(runQuick(o.web, { id: uuid(5), action: 'improve', text: 'A' })).rejects.toThrow('several requests')
    await expect(runQuick(o.web, { id: 'x', action: 'improve' })).rejects.toThrow()
  })
})
