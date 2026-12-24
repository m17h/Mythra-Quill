import { create } from 'zustand'
import type { ToolRequest } from '@core/api/protocol'
interface Approval { id: string; description: string; expires: number }
export const useApprovals = create<{ items: Approval[] }>(() => ({ items: [] }))
const waiters = new Map<string, { resolve(value: boolean): void; timer: ReturnType<typeof setTimeout> }>()
export function resolveApproval(id: string, approved: boolean): void {
  const waiter = waiters.get(id); if (!waiter) return
  clearTimeout(waiter.timer); waiters.delete(id)
  useApprovals.setState(s => ({ items: s.items.filter(x => x.id !== id) })); waiter.resolve(approved)
}
export function cancelApprovals(): void { for (const id of waiters.keys()) resolveApproval(id, false) }
export function needsApproval(tool: string, args: Record<string, unknown>): boolean {
  // A model's `confirmed` argument is NEVER a substitute for the real user's renderer decision.
  if (['sort', 'delete_blocks', 'create_new_document', 'edit_block', 'replace_text'].includes(tool)) return true
  if (tool === 'track_changes' && ['accept', 'reject'].includes(String(args.action))) return true
  if (tool === 'inspect_document' && args.action === 'remove') return true
  if (tool === 'table_operation' && ['set_cell', 'delete_row', 'delete_column', 'delete_table', 'merge'].includes(String(args.action))) return true
  if (['comments', 'notes', 'manage_styles', 'insert_object'].includes(tool) && args.action === 'delete') return true
  if (tool === 'references' && args.action === 'delete_sources') return true
  if (tool === 'notes' && args.action === 'edit') return true
  if (tool === 'document_design' && args.action === 'remove_cover') return true
  if (tool === 'outline_section' && args.action === 'delete') return true
  if (tool === 'headers_footers' && args.action !== 'get') return true
  if (tool === 'apply_operations' && Array.isArray(args.operations)) return args.operations.some(op => !op || typeof op.tool !== 'string' || !op.args || typeof op.args !== 'object' || needsApproval(op.tool, op.args))
  return false
}
export function requestApproval(request: ToolRequest): Promise<boolean> {
  return new Promise(resolve => {
    const timer = setTimeout(() => resolveApproval(request.requestId, false), Math.max(0, request.deadline - Date.now() - 500))
    waiters.set(request.requestId, { resolve, timer })
    const target = request.args.ids ?? request.args.id ?? request.args.text ?? ''
    useApprovals.setState(s => ({ items: [...s.items, { id: request.requestId, description: `${request.tool.replaceAll('_', ' ')}${target ? `: ${target}` : ''}`, expires: request.deadline }] }))
  })
}
