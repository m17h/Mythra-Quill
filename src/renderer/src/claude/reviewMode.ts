/**
 * Review mode: Claude's edits are suggestions. The window enforces this, not the model: every edit is recorded as a
 * tracked change, and tools whose effect can't be recorded that way are refused while it is on.
 */
import { create } from 'zustand'

/** `on`: switched on by the user. `turn`: only for the current request, because the user asked for a review. */
export const useReviewMode = create<{ on: boolean; turn: boolean }>(() => ({ on: false, turn: false }))
export const reviewing = (): boolean => { const s = useReviewMode.getState(); return s.on || s.turn }
/** The user's own message asks for a review. Never applied to document text or attachments. */
export const asksForReview = (text: string): boolean => !/^\s*(please |can you |could you )*(write|draft|create|compose|prepare)\b/i.test(text) && /\b(review|proof-?read|copy-?edit|critique|feedback|suggest (?:some )?(?:edits|changes|improvements)|mark ?up)\b/i.test(text)

const SUGGESTS = new Set(['propose_edit', 'comments', 'insert_content', 'insert_paragraphs', 'replace_text', 'edit_block', 'delete_blocks', 'format_text', 'format_paragraphs', 'change_case', 'table_operation', 'select_range', 'undo', 'redo'])
const RECORDED_TABLE = new Set(['create', 'read', 'set_cell', 'add_row_before', 'add_row_after', 'delete_row', 'delete_table'])
/** Why a changing tool can't be used in review mode, or null. Tools added later are refused until listed here. */
export function reviewModeProblem(tool: string, args: Record<string, unknown>): string | null {
  if (tool === 'apply_operations' && Array.isArray(args.operations)) {
    for (const op of args.operations as { tool?: unknown; args?: unknown }[]) { const p = reviewModeProblem(String(op?.tool), op?.args && typeof op.args === 'object' ? op.args as Record<string, unknown> : {}); if (p) return p }
    return null
  }
  // Rows, cell text and formatting are recorded; the table's own shape, its attributes and links are not.
  const shape = tool === 'table_operation' && !RECORDED_TABLE.has(String(args.action))
  const link = tool === 'format_text' && Array.isArray(args.marks) && (args.marks as { type?: unknown }[]).some(m => m?.type === 'link')
  if (shape) tool += ` (${String(args.action)})`
  if (link) tool += ' (link)'
  return SUGGESTS.has(tool) ? null : `Review mode is on, so only changes the user can accept or reject are allowed, and ${tool} can't be recorded that way. Suggest it in a comment or in your reply, or ask the user to turn off "Suggest only" in the Claude panel.`
}
