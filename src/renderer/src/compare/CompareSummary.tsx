/** Top of the Reviewing pane in a window that shows a comparison: what was compared, how much changed, next and previous. */
import type { JSX } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useDoc } from '@renderer/state/doc'
import { run } from '@renderer/commands/registry'
import { useCompareResult } from './client'

const n = (count: number, one: string, many = `${one}s`): string => `${count.toLocaleString()} ${count === 1 ? one : many}`
export function CompareSummary({ left }: { left: number }): JSX.Element | null {
  const { info, generation } = useCompareResult(), current = useDoc(s => s.generation)
  if (!info || generation !== current) return null
  const s = info.summary
  return <section className="compare-summary" aria-label="Comparison">
    <div><strong>{info.kind === 'combine' ? 'Combined' : 'Compared'}</strong></div>
    <dl><dt>Original</dt><dd title={info.original}>{info.original}</dd><dt>Revised</dt><dd title={info.revised}>{info.revised}</dd></dl>
    {s.total ? <ul><li>{n(s.insertions, 'insertion')}</li><li>{n(s.deletions, 'deletion')}</li>{s.moved > 0 && <li>{n(s.moved, 'moved paragraph')} (deleted and inserted)</li>}{s.formatting > 0 && <li>{n(s.formatting, 'formatting change')}</li>}{s.rows > 0 && <li>{n(s.rows, 'table row change')}</li>}</ul> : <p>The documents have the same text{info.kind === 'compare' ? ' and formatting for everything you chose to compare' : ''}.</p>}
    {s.notes.map(note => <p key={note} className="muted small">{note}</p>)}
    {s.total > 0 && <div className="row gap"><button type="button" className="btn" disabled={!left} onClick={() => run('review.previousChange')}><ChevronLeft size={13} /> Previous</button><button type="button" className="btn primary" disabled={!left} onClick={() => run('review.nextChange')}>Next <ChevronRight size={13} /></button><span className="muted small">{left.toLocaleString()} left</span></div>}
  </section>
}
