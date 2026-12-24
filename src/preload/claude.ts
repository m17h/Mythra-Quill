import { ipcRenderer, type IpcRendererEvent } from 'electron'
import type { QuickEvent, QuickRequest } from '../core/quick'
import type { ChatDocument, ChatTurn, ClaudeEvent, ClaudeSettings, ClaudeStatus, HistoryMessage, SessionSummary, ToolRequest, ToolResponse } from '../core/api/protocol'
function subscribe<T>(channel: string, callback: (value: T) => void): () => void {
  const listener = (_event: IpcRendererEvent, value: T) => callback(value)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}
export const claudeApi = {
  openLink: (url: string): Promise<void> => ipcRenderer.invoke('claude:open-link', url),
  status: (): Promise<ClaudeStatus> => ipcRenderer.invoke('claude:status'),
  /** Opens a terminal running `claude auth login` (Anthropic's own sign-in flow). */
  login: (): Promise<void> => ipcRenderer.invoke('claude:login'),
  settings: (): Promise<ClaudeSettings> => ipcRenderer.invoke('claude:settings'),
  updateSettings: (settings: Partial<Omit<ClaudeSettings, 'hasApiKey'>> & { apiKey?: string }): Promise<ClaudeSettings> => ipcRenderer.invoke('claude:update-settings', settings),
  send: (turn: ChatTurn): Promise<void> => ipcRenderer.invoke('claude:send', turn),
  interrupt: (): Promise<void> => ipcRenderer.invoke('claude:interrupt'),
  newChat: (): Promise<void> => ipcRenderer.invoke('claude:new'),
  history: (): Promise<SessionSummary[]> => ipcRenderer.invoke('claude:history'),
  resume: (id: string): Promise<HistoryMessage[]> => ipcRenderer.invoke('claude:resume', id),
  deleteChat: (id: string): Promise<void> => ipcRenderer.invoke('claude:delete-chat', id),
  chatDocument: (document: ChatDocument): Promise<void> => ipcRenderer.invoke('claude:chat-document', document),
  /** Quick actions: one request, one reply, no tools and no chat. */
  quickPrewarm: (): Promise<void> => ipcRenderer.invoke('claude:quick-prewarm'),
  quickStart: (request: QuickRequest): Promise<void> => ipcRenderer.invoke('claude:quick-start', request),
  quickCancel: (id: string): Promise<void> => ipcRenderer.invoke('claude:quick-cancel', id),
  onQuickEvent: (callback: (event: QuickEvent) => void): (() => void) => subscribe('claude:quick-event', callback),
  onEvent: (callback: (event: ClaudeEvent) => void): (() => void) => subscribe('claude:event', callback),
  onToolRequest: (callback: (request: ToolRequest) => void): (() => void) => subscribe('claude:tool-request', callback),
  onToolCancel: (callback: (requestId: string) => void): (() => void) => subscribe('claude:tool-cancel', callback),
  respondToTool: (response: ToolResponse): void => ipcRenderer.send('claude:tool-response', response)
}
