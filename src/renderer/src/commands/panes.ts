/** F6 / Shift+F6: move the focus around the window's areas, as in Word. */
import { focusEditor } from './focus'

const AREAS = ['.ProseMirror', '.statusbar', '.titlebar', '.ribbon', '.nav-pane', '.right-pane', '.claude-dock:not([hidden])']
const FOCUSABLE = 'button:not(:disabled):not([tabindex="-1"]), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex="0"]'
const visible = (el: HTMLElement): boolean => el.getClientRects().length > 0

export function cyclePane(dir: 1 | -1): void {
  const areas = AREAS.map(s => document.querySelector<HTMLElement>(s)).filter((e): e is HTMLElement => Boolean(e && visible(e)))
  const current = areas.findIndex(a => a.contains(document.activeElement))
  for (let step = 1; step <= areas.length; step++) {
    const area = areas[((current < 0 ? 0 : current) + dir * step + areas.length * 2) % areas.length]
    if (area.matches('.ProseMirror')) { focusEditor(); return }
    const first = area.querySelector<HTMLElement>('[aria-selected="true"]:not(:disabled)[tabindex="0"], [data-autofocus]') ?? [...area.querySelectorAll<HTMLElement>(FOCUSABLE)].find(visible)
    if (first) { first.focus({ preventScroll: true }); if (first === document.activeElement) return }
  }
}
