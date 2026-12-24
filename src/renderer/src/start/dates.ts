/** "Today at 14:05", "Yesterday", "Monday", "12 March" for file lists and the pick-up note. */
export function friendlyDate(ms: number, now = Date.now()): string {
  const d = new Date(ms), day = (t: number): number => { const x = new Date(t); return new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime() }
  const days = Math.round((day(now) - day(ms)) / 86400000)
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  if (days <= 0) return `Today at ${time}`
  if (days === 1) return `Yesterday at ${time}`
  if (days < 7) return `${d.toLocaleDateString(undefined, { weekday: 'long' })} at ${time}`
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', ...(d.getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' }) })
}
