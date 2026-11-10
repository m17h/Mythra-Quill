/**
 * Font family list for the Font combo: system fonts via the Local Font Access API (queryLocalFonts,
 * Chromium/Electron) or the optional preload `api.app.fonts()`, with a curated cross-platform fallback.
 */
import { create } from 'zustand'
import { appExtras } from '@renderer/util/native'

export const FALLBACK_FONTS = [
  'Aptos', 'Aptos Display', 'Arial', 'Arial Black', 'Arial Narrow', 'Avenir', 'Baskerville', 'Book Antiqua', 'Bookman Old Style', 'Calibri', 'Calibri Light', 'Cambria', 'Cambria Math', 'Candara',
  'Century Gothic', 'Comic Sans MS', 'Consolas', 'Constantia', 'Corbel', 'Courier New', 'Franklin Gothic Medium', 'Futura', 'Garamond', 'Georgia', 'Gill Sans', 'Helvetica', 'Helvetica Neue',
  'Impact', 'Lucida Console', 'Lucida Sans Unicode', 'Menlo', 'Monaco', 'Optima', 'Palatino', 'Palatino Linotype', 'Segoe Print', 'Segoe Script', 'Segoe UI', 'Segoe UI Semibold', 'SF Pro Text',
  'Symbol', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana', 'Webdings', 'Wingdings'
]
export const FONT_SIZES = ['8', '9', '10', '10.5', '11', '12', '14', '16', '18', '20', '22', '24', '26', '28', '36', '48', '72']

interface FontStore { fonts: string[]; source: 'fallback' | 'system'; recent: string[]; load(): Promise<void>; useFont(name: string): void }

/** Unique, sorted family names (case-insensitive), always including the document theme fonts. */
export function normalizeFamilies(names: string[]): string[] {
  const seen = new Map<string, string>()
  for (const n of [...names, 'Aptos', 'Aptos Display']) { const t = n.trim(); if (t && !t.startsWith('.') && !seen.has(t.toLowerCase())) seen.set(t.toLowerCase(), t) }
  return [...seen.values()].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
}

let loading: Promise<void> | null = null
export const useFonts = create<FontStore>((set, get) => ({
  fonts: FALLBACK_FONTS,
  source: 'fallback',
  recent: [],
  load() {
    loading ??= (async () => {
      try {
        const q = (globalThis as unknown as { queryLocalFonts?: () => Promise<{ family: string }[]> }).queryLocalFonts
        let names: string[] = []
        if (q) names = (await q()).map(f => f.family)
        if (!names.length && appExtras().fonts) names = await appExtras().fonts!()
        if (names.length) set({ fonts: normalizeFamilies(names), source: 'system' })
      } catch { /* permission denied: keep the fallback list */ }
    })()
    return loading
  },
  useFont(name) { set({ recent: [name, ...get().recent.filter(f => f !== name)].slice(0, 5) }) }
}))
