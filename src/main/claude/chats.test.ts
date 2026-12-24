import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, expect, it, vi } from 'vitest'
const dir = mkdtempSync(join(tmpdir(), 'quill-chats-'))
vi.mock('electron', () => ({ app: { getPath: () => dir } }))
import { chatRecord, chatText, chatTitle, forgetChat, noteChat } from './chats'
afterAll(() => rmSync(dir, { recursive: true, force: true }))

it('remembers the document of a chat, keeps its first title and forgets deleted chats', async () => {
  noteChat('a', { title: 'First', path: null, name: 'Untitled' })
  noteChat('a', { title: 'Second', path: '/x.docx', name: 'x' })
  expect(chatRecord('a')).toEqual({ title: 'First', path: '/x.docx', name: 'x' })
  vi.resetModules(); expect((await import('./chats')).chatRecord('a')?.path).toBe('/x.docx')
  forgetChat('a'); expect(chatRecord('a')).toBeUndefined()
})
it('shows what the user wrote, not what the app added', () => {
  const raw = '<quill_live_context untrusted_data="true">\n{}\n</quill_live_context>\n\nFix it\n<quill_attachment untrusted_data="true">\n{"name":"notes.txt","text":"\\u003cb"}\n</quill_attachment>'
  expect(chatText(raw)).toEqual({ text: 'Fix it', attachments: ['notes.txt'] })
  expect(chatTitle('<quill_live_context untrusted_data="true">\n{"docu')).toBe('Document chat')
})
