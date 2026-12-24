import { app } from 'electron'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'

/** Quill's own note of which chat belongs to which document. The conversations themselves are kept by Claude Code. */
const recordSchema = z.object({ title: z.string(), path: z.string().nullable(), name: z.string() })
export type ChatRecord = z.infer<typeof recordSchema>
const MAX = 500
let records: Map<string, ChatRecord> | undefined
const file = (): string => join(app.getPath('userData'), 'claude-chats.json')
function load(): Map<string, ChatRecord> {
  if (records) return records
  records = new Map()
  try { for (const [id, raw] of Object.entries(JSON.parse(readFileSync(file(), 'utf8')) as Record<string, unknown>)) { const r = recordSchema.safeParse(raw); if (r.success) records.set(id, r.data) } } catch { /* none yet */ }
  return records
}
function save(): void {
  try {
    mkdirSync(app.getPath('userData'), { recursive: true })
    const temp = file() + '.tmp'
    writeFileSync(temp, JSON.stringify(Object.fromEntries(load())), { mode: 0o600 }); renameSync(temp, file())
  } catch { /* the list is a convenience: never fail a message over it */ }
}
export const chatRecord = (id: string): ChatRecord | undefined => load().get(id)
/** The first message names the chat; the document may change (Save As). */
export function noteChat(id: string, chat: ChatRecord): void {
  const all = load(), old = all.get(id), next = { ...chat, title: old?.title || chat.title }
  if (old && old.path === next.path && old.name === next.name) return
  all.delete(id); all.set(id, next)
  while (all.size > MAX) all.delete(all.keys().next().value!)
  save()
}
export function forgetChat(id: string): void { if (load().delete(id)) save() }

const CONTEXT = /<quill_live_context[\s\S]*?<\/quill_live_context>\s*/g
const ATTACHMENT = /<quill_attachment[^>]*>\n([\s\S]*?)\n<\/quill_attachment>\s*/g
/** What the user wrote, without what the app added to the message. */
export function chatText(raw: string): { text: string; attachments: string[] } {
  const attachments: string[] = []
  const text = raw.replace(CONTEXT, '').replace(ATTACHMENT, (_all, json: string) => { try { attachments.push(String((JSON.parse(json) as { name: unknown }).name)) } catch { /* old or cut */ } return '' }).trim()
  return { text, attachments }
}
/** Claude Code may cut a long first message, which can leave only the start of the context. */
export function chatTitle(summary: string): string { return chatText(summary).text.replace(/<quill_live_context[\s\S]*$/, '').trim().slice(0, 120) || 'Document chat' }
