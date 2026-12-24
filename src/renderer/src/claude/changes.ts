/** What a reply changed in the document, from its finished tool calls, with a place to jump to. */
import { isReadTool } from '@core/api'
import type { ToolCard } from './chat'

const string = (v: unknown): string | undefined => typeof v === 'string' && v ? v : undefined
const field = (v: unknown, key: string): string | undefined => v && typeof v === 'object' ? string((v as Record<string, unknown>)[key]) : undefined
/** The block a tool call is about. */
export function blockOf(call: Pick<ToolCard, 'args' | 'result'>): string | undefined {
  const { args, result } = call, ids = Array.isArray(result?.ids) ? result.ids as unknown[] : []
  return string(result?.block) ?? field(args.target, 'block') ?? string(args.block) ?? string(args.table) ?? string(result?.id) ?? string(ids[0]) ?? string(args.after) ?? field(args.location, 'block')
}
const LABELS: Record<string, string> = {
  propose_edit: 'Suggested new wording', insert_content: 'Added text', insert_paragraphs: 'Added text', replace_text: 'Replaced text', edit_block: 'Rewrote a paragraph', delete_blocks: 'Removed text', move_block: 'Moved text',
  format_text: 'Formatted text', format_paragraphs: 'Formatted paragraphs', change_case: 'Changed case', manage_styles: 'Changed styles', page_setup: 'Changed page setup', headers_footers: 'Changed a header or footer',
  table_operation: 'Changed a table', comments: 'Commented', track_changes: 'Accepted or rejected changes', notes: 'Changed a note', fields_and_toc: 'Changed fields or contents', insert_object: 'Changed an object', set_metadata: 'Changed document properties',
  sort: 'Sorted', accessibility: 'Fixed accessibility problems'
}
export interface DocumentChange { key: string; label: string; block?: string; count: number }
export function documentChanges(tools: ToolCard[] = []): DocumentChange[] {
  const out: DocumentChange[] = []
  const add = (tool: string, args: Record<string, unknown>, result: Record<string, unknown> | undefined): void => {
    if (isReadTool(tool, args) || ['select_range', 'undo', 'redo', 'create_new_document'].includes(tool)) return
    if (tool === 'apply_operations') {
      const results = Array.isArray(result?.results) ? result.results as unknown[] : []
      if (Array.isArray(args.operations)) (args.operations as { tool?: unknown; args?: unknown }[]).forEach((op, i) => { if (typeof op?.tool === 'string') add(op.tool, (op.args ?? {}) as Record<string, unknown>, results[i] && typeof results[i] === 'object' ? results[i] as Record<string, unknown> : undefined) })
      return
    }
    const label = LABELS[tool] ?? tool.replaceAll('_', ' ').replace(/^./, c => c.toUpperCase()), block = blockOf({ args, result }), same = out.find(c => c.label === label && c.block === block)
    if (same) same.count++; else out.push({ key: `${label}:${block ?? out.length}`, label, block, count: 1 })
  }
  for (const t of tools) if (t.done && !t.error) add(t.tool, t.args, t.result)
  return out
}
