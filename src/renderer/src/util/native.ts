/**
 * Optional preload APIs the chrome feature-detects (spellcheck context menu, spelling, fonts). The
 * shell/IO agent adds them to window.api.app; until then every accessor returns undefined.
 */
export interface ContextMenuInfo { misspelledWord: string; suggestions: string[]; x: number; y: number; isEditable?: boolean; selectionText?: string }
export interface AppExtras {
  onContextMenu(cb: (info: ContextMenuInfo) => void): () => void
  replaceMisspelling(word: string): void
  addToDictionary(word: string): void
  setSpellLanguages(languages: string[]): void
  spell: { isMisspelled(word: string): boolean; suggestions(word: string): string[] }
  fonts(): Promise<string[]>
  /** Electron clipboard (preload): html/text plus a PNG data URL when the clipboard holds an image. */
  readClipboard(): Promise<{ html?: string; text?: string; rtf?: string; image?: string | null }> | { html?: string; text?: string; rtf?: string; image?: string | null }
}

export function appExtras(): Partial<AppExtras> {
  const w = globalThis as unknown as { api?: { app?: Partial<AppExtras> } }
  return w.api?.app ?? {}
}

/** Dispatch a file.* command to the IO agent's handler (files/useFileCommands.ts). */
export function fileCommand(id: string, arg?: unknown): void {
  window.dispatchEvent(new CustomEvent('quill:command', { detail: arg === undefined ? id : { id, arg } }))
}
