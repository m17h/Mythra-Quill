import { describe, expect, it, vi } from 'vitest'
vi.mock('electron', () => ({ app: { getPath: () => '.' }, BrowserWindow: class {}, ipcMain: { handle: vi.fn(), on: vi.fn() }, screen: {}, Menu: {} }))
import { toAccelerator } from './workspace'

describe('menu accelerators', () => {
  it('writes our key names the way Electron wants them', () => {
    expect(toAccelerator('Mod+Shift+K')).toBe('CmdOrCtrl+Shift+K')
    expect(toAccelerator('Mod+Ctrl+F')).toBe('CmdOrCtrl+Ctrl+F')
    expect(toAccelerator('Mod+Enter')).toBe('CmdOrCtrl+Return')
    expect(toAccelerator('Alt+F9')).toBe('Alt+F9')
    expect(toAccelerator('Mod+Num+')).toBe('CmdOrCtrl+numadd')
    expect(toAccelerator('Mod+§')).toBeUndefined()
  })
})
