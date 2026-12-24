/** Where the user was in each file (this computer only): "Pick up where you left off", and the last zoom. */
import { create } from 'zustand'
import type { Node as PMNode } from 'prosemirror-model'
import { editLocations } from '@renderer/editor/editLocations'
import { useEditorView } from '@renderer/editor/viewState'
import { outlineSectionAt } from '@core/commands'
import { paragraphText } from '@core/model/document'
import { useDoc, type DocState } from './doc'

export interface Place { /** Which paragraph (counting from 0) and how far into it. */ paragraph: number; offset: number; /** Its first words, to find it again when the file changed elsewhere. */ text: string; zoom: number; at: number }
const KEY = 'quill.places', ZOOM = 'quill.zoom', LIMIT = 60

function load(): Record<string, Place> { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Place> } catch { return {} } }
const start = (n: PMNode): string => paragraphText(n).slice(0, 60)

export function placeOf(doc: PMNode, pos: number, zoom: number, at = Date.now()): Place | null {
  let paragraph = -1, found: Place | null = null
  doc.descendants((n, p) => {
    if (found) return false
    if (n.type.name !== 'paragraph') return true
    paragraph++
    if (pos >= p && pos <= p + n.nodeSize) found = { paragraph, offset: Math.max(0, pos - p - 1), text: start(n), zoom, at }
    return false
  })
  return found
}
/** Document position of a remembered place, or null when that paragraph is gone. */
export function findPlace(doc: PMNode, place: Pick<Place, 'paragraph' | 'offset' | 'text'>): number | null {
  let i = -1, best: { pos: number; size: number; distance: number } | null = null
  doc.descendants((n, p) => {
    if (n.type.name !== 'paragraph') return true
    i++
    const distance = Math.abs(i - place.paragraph)
    if ((!best || distance < best.distance) && start(n) === place.text) best = { pos: p, size: n.content.size, distance }
    return false
  })
  const hit = best as { pos: number; size: number } | null
  return hit && hit.pos + 1 + Math.min(place.offset, hit.size)
}

function remember(s: Pick<DocState, 'state' | 'filePath'>): void {
  if (!s.filePath) return
  // The last edit is where work stopped; without one, the caret.
  const place = placeOf(s.state.doc, editLocations(s.state)[0] ?? s.state.selection.head, useEditorView.getState().zoom)
  if (!place) return
  const all = { ...load(), [s.filePath]: place }
  const keep = Object.entries(all).sort((a, b) => b[1].at - a[1].at).slice(0, LIMIT)
  try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(keep))) } catch { /* storage unavailable */ }
}

export interface PickUp { pos: number; at: number; label: string }
export const usePickUp = create<{ offer: PickUp | null }>(() => ({ offer: null }))

export function installLastPlace(): () => void {
  const zoom = Number(localStorage.getItem(ZOOM))
  if (zoom >= 0.1 && zoom <= 5) useEditorView.getState().set({ zoom })
  let timer: ReturnType<typeof setTimeout> | undefined
  const offZoom = useEditorView.subscribe((s, p) => { if (s.zoom !== p.zoom) { clearTimeout(timer); timer = setTimeout(() => { try { localStorage.setItem(ZOOM, String(s.zoom)) } catch { /* storage unavailable */ } }, 500) } })
  const offDoc = useDoc.subscribe((s, p) => {
    if (s.generation === p.generation) {
      if (usePickUp.getState().offer && s.version !== p.version) usePickUp.setState({ offer: null })
      return
    }
    remember(p)
    usePickUp.setState({ offer: null })
    const place = s.filePath ? load()[s.filePath] : undefined
    if (!place) return
    if (place.zoom >= 0.1 && place.zoom <= 5) useEditorView.getState().set({ zoom: place.zoom })
    const pos = findPlace(s.state.doc, place)
    if (pos === null || place.paragraph < 3) return
    const heading = outlineSectionAt(s.state.doc, pos)?.entry.text
    usePickUp.setState({ offer: { pos, at: place.at, label: heading || place.text || 'the same place' } })
  })
  const onUnload = (): void => remember(useDoc.getState())
  window.addEventListener('beforeunload', onUnload)
  return () => { offZoom(); offDoc(); clearTimeout(timer); window.removeEventListener('beforeunload', onUnload) }
}
