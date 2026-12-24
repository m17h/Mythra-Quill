/** Runs a comparison in a worker so the window stays usable, and keeps what a result window shows about its document. */
import { create } from 'zustand'
import type { CompareSummary } from '@core/compare'
import { useDoc } from '@renderer/state/doc'
import { useUi } from '@renderer/state/ui'
import type { CompareJob, CompareOutput, CompareReply } from './run'

export function startCompare(job: CompareJob): { done: Promise<CompareOutput>; cancel(): void } {
  let worker: Worker | null = null, stopped = false, stop = (): void => {}
  const done = new Promise<CompareOutput>((resolve, reject) => {
    stop = () => { stopped = true; worker?.terminate(); worker = null; reject(new Error('Cancelled')) }
    const here = (): void => { void import('./run').then(m => m.compareJob(job)).then(resolve, reject) }
    void import('./compare.worker?worker&inline').then(({ default: CompareWorker }) => {
      if (stopped) return
      worker = new CompareWorker()
      worker.onmessage = (e: MessageEvent<CompareReply>) => { worker?.terminate(); worker = null; if (e.data.ok) resolve(e.data.output); else reject(new Error(e.data.message)) }
      // The worker itself failed (not the comparison): do it in the window instead.
      worker.onerror = e => { e.preventDefault?.(); worker?.terminate(); worker = null; if (!stopped) here() }
      worker.postMessage(job)
    }).catch(() => { if (!stopped) here() })
  })
  return { done, cancel: () => stop() }
}

export interface CompareResultInfo { kind: 'compare' | 'combine'; original: string; revised: string; summary: CompareSummary }
/** Set in the window that shows a comparison, while that document is open. */
export const useCompareResult = create<{ info: CompareResultInfo | null; generation: number }>(() => ({ info: null, generation: -1 }))

/** A window opened for a comparison result asks for its details once, then shows the Reviewing pane with the summary. */
export async function receiveResultInfo(): Promise<void> {
  const raw = await window.api?.app?.resultInfo?.()
  if (!raw) return
  const info = JSON.parse(raw) as CompareResultInfo
  const show = (): void => {
    const s = useDoc.getState()
    useCompareResult.setState({ info, generation: s.generation })
    if (!s.filePath) useDoc.setState({ untitledName: info.kind === 'combine' ? 'Combined Document' : 'Compare Result' })
    useUi.getState().set({ rightPane: 'reviewing', ribbonTab: 'review' })
  }
  const start = useDoc.getState().generation
  if (start > 0) { show(); return }
  const off = useDoc.subscribe(s => { if (s.generation !== start) { off(); show() } })
}
