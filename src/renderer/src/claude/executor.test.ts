// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaudeEvent, ToolRequest, ToolResponse } from '@core/api/protocol'
let createEditorState: typeof import('@core/model/state').createEditorState
let documentFromText: typeof import('@core/model/document').documentFromText
import type { EditorState, Transaction } from 'prosemirror-state'

const mock = vi.hoisted(() => ({ getState: vi.fn(), subscribe: vi.fn() }))
vi.mock('../state/doc', () => ({ useDoc: mock, documentTitle: () => 'Document' }))
let onRequest: (r: ToolRequest) => Promise<void>
let onCancel: (id: string) => void
let onEvent: (e: ClaudeEvent) => void
let subscribe: (next: { generation: number }, old: { generation: number }) => void
let current: { state: EditorState; dirty: boolean; generation: number; filePath: string | null; layout: null; dispatch(tr: Transaction): void; setDocument(doc: import('prosemirror-model').Node): void; view: null }
let responses: ToolResponse[]
let approvals: typeof import('./approvals')
let executor: typeof import('./executor')
const request = (tool: string, args: Record<string, unknown>, requestId = 'request'): ToolRequest => ({ tool, args, requestId, sessionId: 'session', deadline: Date.now() + 60000 })
beforeEach(async () => {
  vi.resetModules(); responses = []
  createEditorState = (await import('@core/model/state')).createEditorState
  documentFromText = (await import('@core/model/document')).documentFromText
  current = { state: createEditorState(documentFromText('hello')), generation: 1, dirty: false, filePath: null, layout: null, view: null,
    dispatch(tr) { current.state = current.state.apply(tr) }, setDocument(doc) { const old = current.generation; current.state = createEditorState(doc); current.generation++; subscribe({ generation: current.generation }, { generation: old }) }
  }
  mock.getState.mockImplementation(() => current); mock.subscribe.mockImplementation(callback => { subscribe = callback })
  Object.defineProperty(window, 'api', { configurable: true, value: { claude: {
    onToolRequest(callback: typeof onRequest) { onRequest = callback }, onToolCancel(callback: typeof onCancel) { onCancel = callback }, onEvent(callback: typeof onEvent) { onEvent = callback },
    respondToTool: (response: ToolResponse) => responses.push(response), newChat: vi.fn(async () => {})
  } } })
  approvals = await import('./approvals'); executor = await import('./executor'); executor.ensureClaudeExecutor(); onEvent({ type: 'session', id: 'session' })
})
afterEach(() => approvals.cancelApprovals())
describe('renderer tool execution boundary', () => {
  it('executes one write once, replaying duplicate results without applying it again', async () => {
    const r = request('insert_paragraphs', { paragraphs: [{ text: 'Claude' }] })
    await onRequest(r); await onRequest(r)
    expect(responses[0].error).toBeUndefined(); expect(current.state.doc.textContent).toBe('helloClaude'); expect(responses).toHaveLength(2)
    expect(responses[0].result).toEqual(responses[1].result)
  })
  it('requires a real approval and rejects a changed document while approval is pending', async () => {
    const id = current.state.doc.firstChild!.firstChild!.attrs.id
    const pending = onRequest(request('delete_blocks', { ids: [id], confirmed: true }))
    expect(responses).toHaveLength(0); expect(approvals.useApprovals.getState().items).toHaveLength(1)
    current.dispatch(current.state.tr.insertText('user', 2))
    approvals.resolveApproval('request', true); await pending
    expect(responses[0].error).toContain('document changed'); expect(current.state.doc.textContent).toBe('userhello')
  })
  it('deduplicates requests already awaiting approval and cancels safely', async () => {
    const id = current.state.doc.firstChild!.firstChild!.attrs.id, r = request('delete_blocks', { ids: [id] })
    const pending = onRequest(r); await onRequest(r)
    expect(approvals.useApprovals.getState().items).toHaveLength(1)
    onCancel('request'); await pending
    expect(current.state.doc.textContent).toBe('hello'); expect(responses).toHaveLength(1); expect(responses[0].error).toContain('declined')
  })
  it('invalidates old-session calls on external document replacement', async () => {
    current.setDocument(documentFromText('new document'))
    await onRequest(request('insert_paragraphs', { paragraphs: [{ text: 'stale' }] }))
    expect(responses[0].error).toContain('stale'); expect(current.state.doc.textContent).toBe('new document')
  })
  it('rejects expired requests before applying document changes', async () => {
    await onRequest({ ...request('insert_paragraphs', { paragraphs: [{ text: 'expired' }] }), deadline: 1 })
    expect(responses[0].error).toContain('expired'); expect(current.state.doc.textContent).toBe('hello')
  })
  it('in review mode records every edit as a tracked change and refuses what cannot be one', async () => {
    const { useReviewMode } = await import('./reviewMode'), { listChanges } = await import('@core/commands/trackChanges')
    useReviewMode.setState({ on: true })
    await onRequest(request('insert_paragraphs', { paragraphs: [{ text: 'Claude' }] }, 'one'))
    expect(responses[0].error).toBeUndefined(); expect(listChanges(current.state.doc).some(c => c.author === 'Claude')).toBe(true)
    const before = current.state.doc
    await onRequest(request('page_setup', { action: 'set', orientation: 'landscape' }, 'two')); expect(responses[1].error).toContain('Review mode'); expect(current.state.doc).toBe(before)
    await onRequest(request('read_blocks', {}, 'three')); expect(responses[2].error).toBeUndefined()
    useReviewMode.setState({ on: false })
  })
  it('keeps live context bounded and supplies cursor block ids', () => {
    current.state = createEditorState(documentFromText('x'.repeat(100000)))
    const context = executor.liveContext()
    expect(JSON.stringify(context).length).toBeLessThan(5000)
    expect(context.cursorBlock).toMatchObject({ id: current.state.doc.firstChild!.firstChild!.attrs.id })
  })
})


