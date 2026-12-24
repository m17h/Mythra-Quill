/**
 * Hand a question to the Claude panel from elsewhere (command search, help). The panel is a lazily
 * loaded chunk, so the question waits here until the panel is mounted and collects it.
 */
import { useUi } from '@renderer/state/ui'

let pending: string | null = null
export function askClaude(text: string): void {
  pending = text
  useUi.getState().set({ showClaude: true })
  window.dispatchEvent(new CustomEvent('quill:claude', { detail: { kind: 'ask' } }))
}
/** The waiting question, handed out once. */
export function takeQuestion(): string | null { const q = pending; pending = null; return q }
