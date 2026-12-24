import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('electron', () => ({ app: { getPath: () => tmpdir() }, BrowserWindow: {}, dialog: {}, ipcMain: {}, shell: {} }))
import { safeFileName, writeNew } from './merge'

let folder: string
beforeEach(async () => { folder = await mkdtemp(join(tmpdir(), 'quill-merge-')) })
afterEach(() => rm(folder, { recursive: true, force: true }))

describe('merged files', () => {
  it('turns record values into names that work on Windows and macOS', () => {
    expect(safeFileName('Smith / Sons: "A|B"?')).toBe('Smith Sons A B')
    expect(safeFileName('../../etc/passwd')).not.toMatch(/[\\/]/)
    expect(safeFileName('Acme Inc...')).toBe('Acme Inc')
    expect(safeFileName('CON')).toBe('Document CON')
    expect(safeFileName(' \t')).toBe('Document')
    expect(safeFileName('x'.repeat(400))).toHaveLength(150)
  })
  it('never overwrites a file', async () => {
    const data = (s: string) => new TextEncoder().encode(s)
    expect([await writeNew(folder, 'Ada', 'docx', data('1')), await writeNew(folder, 'Ada', 'docx', data('2')), await writeNew(folder, 'Ada', 'docx', data('3'))]).toEqual(['Ada.docx', 'Ada (2).docx', 'Ada (3).docx'])
    expect(await readFile(join(folder, 'Ada.docx'), 'utf8')).toBe('1')
    expect(await readdir(folder)).toHaveLength(3)
  })
})
