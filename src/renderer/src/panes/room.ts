/** Panes never squeeze out the document: when one opens and the page has no room left, another one closes. */
import { useUi, type UiState } from '@renderer/state/ui'

export const PAGE_ROOM = 320
type Panes = Pick<UiState, 'showNavigation' | 'rightPane' | 'showClaude' | 'paneWidth' | 'claudeWidth' | 'composingComment'>
/** What to close so the document keeps its room (PURE). `opened` was just opened by the user and stays. */
export function panesToClose(s: Panes, width: number, opened: 'nav' | 'right' | 'claude' | null): Partial<Panes> {
  const nav = width < 1000 ? 220 : 270
  let room = width - (s.showNavigation ? nav : 0) - (s.rightPane ? s.paneWidth : 0) - (s.showClaude ? s.claudeWidth : 0)
  const out: Partial<Panes> = {}
  if (room < PAGE_ROOM && s.showNavigation && opened !== 'nav') { out.showNavigation = false; room += nav }
  // A comment being written is not thrown away, and the chat only closes for a pane the user opens.
  if (room < PAGE_ROOM && s.rightPane && opened !== 'right' && !s.composingComment) { out.rightPane = null; room += s.paneWidth }
  if (room < PAGE_ROOM && s.showClaude && opened && opened !== 'claude') out.showClaude = false
  return out
}
export function keepPageRoom(): () => void {
  const fit = (opened: 'nav' | 'right' | 'claude' | null): void => { const patch = panesToClose(useUi.getState(), window.innerWidth, opened); if (Object.keys(patch).length) useUi.getState().set(patch) }
  const off = useUi.subscribe((s, p) => {
    const opened = s.showClaude && !p.showClaude ? 'claude' : s.rightPane && !p.rightPane ? 'right' : s.showNavigation && !p.showNavigation ? 'nav' : null
    if (opened) fit(opened)
  })
  const onResize = (): void => fit(null)
  window.addEventListener('resize', onResize)
  return () => { off(); window.removeEventListener('resize', onResize) }
}
