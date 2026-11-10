import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import type { IpcMainEvent, IpcMainInvokeEvent } from 'electron'
/** Compare the actual bundled renderer entry, not just the permissive file: scheme. */
export function trustedRendererUrl(url: string, devUrl?: string, entry = fileURLToPath(new URL('../renderer/index.html', import.meta.url))): boolean {
  try {
    const parsed = new URL(url)
    if (parsed.username || parsed.password) return false
    if (parsed.protocol === 'file:') {
      const normalize = (p: string) => process.platform === 'win32' ? resolve(p).toLowerCase() : resolve(p)
      return normalize(fileURLToPath(parsed)) === normalize(entry)
    }
    if (!devUrl) return false
    const dev = new URL(devUrl)
    return ['http:', 'https:'].includes(parsed.protocol) && parsed.origin === dev.origin && parsed.pathname === dev.pathname
  } catch { return false }
}
export function assertTrustedSender(event: IpcMainInvokeEvent | IpcMainEvent): void {
  if (!event.senderFrame || event.senderFrame !== event.sender.mainFrame) throw new Error('Claude IPC is restricted to the main app frame.')
  if (!trustedRendererUrl(event.sender.getURL(), process.env.ELECTRON_RENDERER_URL)) throw new Error('Untrusted renderer.')
}
