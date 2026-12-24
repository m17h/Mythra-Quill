/** The per-computer list of bibliography sources (Word's Master List), shared by all documents. */
import type { BibSource } from '@core/model/schema'
import { normalizeSource } from '@core/refs/sources'

const KEY = 'quill.sources'
export function masterSources(): BibSource[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown
    if (!Array.isArray(raw)) return []
    const out: BibSource[] = []
    for (const s of raw as Partial<BibSource>[]) try { out.push(normalizeSource(s, out.map(x => x.tag))) } catch { /* skip a damaged entry */ }
    return out
  } catch { return [] }
}
/** False when the list could not be stored (storage full or unavailable). */
export function setMasterSources(list: readonly BibSource[]): boolean {
  try { localStorage.setItem(KEY, JSON.stringify(list)); return true } catch { return false }
}
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
/** Add sources, replacing those with the same tag (or `replaceTag`). */
export function saveToMaster(sources: readonly BibSource[], replaceTag?: string): boolean {
  const list = masterSources()
  for (const s of sources) {
    const at = list.findIndex(x => same(x.tag, replaceTag ?? s.tag))
    if (at >= 0) list[at] = s; else list.push(s)
  }
  return setMasterSources(list)
}
export function removeFromMaster(tags: readonly string[]): boolean {
  return setMasterSources(masterSources().filter(s => !tags.some(t => same(t, s.tag))))
}
export const inMaster = (tag: string): boolean => masterSources().some(s => same(s.tag, tag))
