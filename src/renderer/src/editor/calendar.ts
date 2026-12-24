/** Month calendar for date controls. Arrow keys move by day and week, Page Up/Down by month, as in Word. */
const same = (a: Date, b: Date) => a.toDateString() === b.toDateString()
export const addMonths = (d: Date, n: number): Date => { const last = new Date(d.getFullYear(), d.getMonth() + n + 1, 0).getDate(); return new Date(d.getFullYear(), d.getMonth() + n, Math.min(d.getDate(), last)) }
/** First day of the week for the system's region: 0 = Sunday. */
export function weekStart(locale = navigator.language): number {
  try { const l = new Intl.Locale(locale) as Intl.Locale & { getWeekInfo?(): { firstDay: number }; weekInfo?: { firstDay: number } }; return (l.getWeekInfo?.() ?? l.weekInfo)!.firstDay % 7 } catch { return 0 }
}
/** The six weeks shown for a month. */
export function monthDays(month: Date, first: number): Date[] {
  const start = new Date(month.getFullYear(), month.getMonth(), 1), back = (start.getDay() - first + 7) % 7
  return Array.from({ length: 42 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), 1 - back + i))
}

export function openCalendar(host: HTMLElement, value: Date | null, on: { pick: (d: Date) => void; cancel: () => void }): void {
  const today = new Date(), first = weekStart()
  let at = value ?? today
  const button = (text: string, label: string, run: () => void, cls = '') => { const b = document.createElement('button'); b.type = 'button'; b.textContent = text; if (label) b.setAttribute('aria-label', label); b.className = cls; b.addEventListener('click', run); return b }
  const head = document.createElement('div'), title = document.createElement('strong'), grid = document.createElement('div'), foot = document.createElement('div')
  head.className = 'q-cal-head'; grid.className = 'q-cal-grid'; foot.className = 'q-cal-foot'
  title.setAttribute('aria-live', 'polite')
  grid.setAttribute('role', 'grid')
  const move = (d: Date, focus = true) => { at = d; draw(focus) }
  head.append(button('‹', 'Previous month', () => move(addMonths(at, -1), false)), title, button('›', 'Next month', () => move(addMonths(at, 1), false)))
  foot.append(button('Today', '', () => on.pick(today)))
  const draw = (focus: boolean) => {
    title.textContent = at.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
    grid.textContent = ''
    const days = monthDays(at, first)
    const row = (cells: HTMLElement[]) => { const r = document.createElement('div'); r.setAttribute('role', 'row'); r.append(...cells); grid.append(r) }
    row(days.slice(0, 7).map(d => { const h = document.createElement('span'); h.setAttribute('role', 'columnheader'); h.setAttribute('aria-label', d.toLocaleDateString(undefined, { weekday: 'long' })); h.textContent = d.toLocaleDateString(undefined, { weekday: 'narrow' }); return h }))
    for (let w = 0; w < 6; w++) row(days.slice(w * 7, w * 7 + 7).map(d => {
      const b = button(String(d.getDate()), d.toLocaleDateString(undefined, { dateStyle: 'full' }), () => on.pick(d), `${d.getMonth() !== at.getMonth() ? 'other ' : ''}${same(d, today) ? 'today ' : ''}`)
      b.setAttribute('role', 'gridcell'); b.tabIndex = same(d, at) ? 0 : -1
      b.setAttribute('aria-selected', String(value !== null && same(d, value)))
      return b
    }))
    if (focus) grid.querySelector<HTMLElement>('[tabindex="0"]')?.focus({ preventScroll: true })
  }
  host.setAttribute('role', 'dialog'); host.setAttribute('aria-label', 'Choose a date')
  host.append(head, grid, foot)
  host.addEventListener('keydown', e => {
    e.stopPropagation()
    if (e.key === 'Escape') { e.preventDefault(); on.cancel(); return }
    if (e.key === 'Tab') { const f = [...host.querySelectorAll<HTMLElement>('button:not([tabindex="-1"])')], i = f.indexOf(document.activeElement as HTMLElement); e.preventDefault(); f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length]?.focus(); return }
    if (!grid.contains(e.target as Node)) return
    const by: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }
    const to = e.key in by ? new Date(at.getFullYear(), at.getMonth(), at.getDate() + by[e.key]) : e.key === 'PageUp' ? addMonths(at, e.shiftKey ? -12 : -1) : e.key === 'PageDown' ? addMonths(at, e.shiftKey ? 12 : 1) : e.key === 'Home' ? new Date(at.getFullYear(), at.getMonth(), 1) : e.key === 'End' ? new Date(at.getFullYear(), at.getMonth() + 1, 0) : null
    if (to) { e.preventDefault(); move(to) }
  })
  draw(true)
}
