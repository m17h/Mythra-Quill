import { ipcRenderer } from 'electron'
import type { RecentDetail, SideBySideState, WindowInfo } from '../main/windows/workspace'

export type { RecentDetail, SideBySideState, WindowInfo }

function listen<T>(channel: string, cb: (value: T) => void): () => void {
  const handler = (_event: Electron.IpcRendererEvent, value: T) => cb(value)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}
/** Windows, native-menu shortcuts, full screen and the start screen (main/windows/workspace.ts). */
export const workspaceApi = {
  /** Default accelerators of the native menu, by command id. */
  menuShortcuts: (): Promise<Record<string, string>> => ipcRenderer.invoke('workspace:menu-shortcuts'),
  setShortcuts: (overrides: Record<string, string[]>): void => ipcRenderer.send('workspace:set-shortcuts', overrides),
  /** Opens the application menu as a pop-up (keyboard access while Alt shows KeyTips). */
  menuBar: (): void => ipcRenderer.send('workspace:menu-bar'),
  setFullScreen: (on: boolean): void => ipcRenderer.send('workspace:full-screen', on),
  onLeftFullScreen: (cb: () => void): (() => void) => listen('workspace:left-full-screen', cb),
  startScreen: (): Promise<boolean> => ipcRenderer.invoke('workspace:start-screen'),
  recent: (): Promise<RecentDetail[]> => ipcRenderer.invoke('workspace:recent'),
  removeRecent: (path: string): Promise<void> => ipcRenderer.invoke('workspace:remove-recent', path),
  windows: (): Promise<WindowInfo[]> => ipcRenderer.invoke('workspace:list'),
  focusWindow: (id: number): void => ipcRenderer.send('workspace:focus', id),
  nextWindow: (): void => ipcRenderer.send('workspace:next'),
  arrangeAll: (): void => ipcRenderer.send('workspace:arrange'),
  /** Starts View Side by Side with another window (the next one when omitted), or stops it. */
  sideBySide: (id?: number): void => ipcRenderer.send('workspace:compare', id),
  setSync: (on: boolean): void => ipcRenderer.send('workspace:sync', on),
  onSideBySide: (cb: (state: SideBySideState) => void): (() => void) => listen('workspace:side-by-side', cb),
  sendScroll: (dx: number, dy: number): void => ipcRenderer.send('workspace:scroll', dx, dy),
  onScroll: (cb: (delta: { dx: number; dy: number }) => void): (() => void) => listen('workspace:scroll', cb)
}
