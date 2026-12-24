/**
 * Preload: exposes a typed `window.api` to the renderer. Each feature owns a
 * sub-namespace defined in its own file (./files.ts, ./claude.ts).
 */
import { contextBridge } from 'electron'
import { claudeApi } from './claude'
import { filesApi } from './files'
import { appApi } from './app'
import { mergeApi } from './merge'

const api = {
  platform: process.platform,
  files: filesApi,
  app: appApi,
  claude: claudeApi,
  merge: mergeApi
}

export type AppApi = typeof api

contextBridge.exposeInMainWorld('api', api)
