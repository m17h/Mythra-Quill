/** One quick request to Claude from this window: streams text, can be cancelled, never joins the panel's chat. */
import type { QuickErrorKind, QuickEvent, QuickRequest } from '@core/quick'

export class QuickError extends Error { constructor(readonly kind: QuickErrorKind, message: string) { super(message) } }
export interface QuickHandlers { onText?(text: string): void; onRetry?(): void }
export interface QuickRun { id: string; done: Promise<string>; cancel(): void }
/** `done` rejects with this when the user cancels. */
export class QuickCancelled extends Error { constructor() { super('Cancelled') } }

const waiting = new Map<string, (event: QuickEvent) => void>()
let listening = false
function listen(): void {
  if (listening) return
  listening = true
  window.api.claude.onQuickEvent(event => waiting.get(event.id)?.(event))
}
export const quickAvailable = (): boolean => typeof window !== 'undefined' && Boolean(window.api?.claude?.quickStart)
/** Starts Claude Code early when a request is likely, so the first words come sooner. Sends nothing. */
export function prewarmQuick(): void { if (quickAvailable()) void window.api.claude.quickPrewarm().catch(() => {}) }

export function runQuick(request: Omit<QuickRequest, 'id'>, handlers: QuickHandlers = {}): QuickRun {
  const id = crypto.randomUUID()
  let cancel = (): void => {}
  const done = new Promise<string>((resolve, reject) => {
    if (!quickAvailable()) { reject(new QuickError('error', 'Claude is only available in the Mythra Quill desktop app.')); return }
    listen()
    let text = ''
    const settle = (fn: () => void): void => { waiting.delete(id); fn() }
    cancel = () => { if (!waiting.has(id)) return; settle(() => reject(new QuickCancelled())); void window.api.claude.quickCancel(id).catch(() => {}) }
    waiting.set(id, event => {
      if (event.type === 'text') { text += event.text; handlers.onText?.(text) }
      else if (event.type === 'retrying') handlers.onRetry?.()
      else if (event.type === 'done') settle(() => resolve(event.text || text))
      else if (event.type === 'error') settle(() => reject(new QuickError(event.kind, event.message)))
    })
    window.api.claude.quickStart({ ...request, id }).catch(err => { if (waiting.has(id)) settle(() => reject(new QuickError('error', cleanIpcError(err)))) })
  })
  return { id, done, cancel: () => cancel() }
}
/** Electron wraps errors thrown in the main process. */
export function cleanIpcError(err: unknown): string { return (err instanceof Error ? err.message : String(err)).replace(/^Error invoking remote method '[^']*': (?:\w*Error: )?/, '') }
