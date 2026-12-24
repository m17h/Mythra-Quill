/** What the Claude mail merge tool gets from this window. */
import type { MergeHost } from '@core/api/forms'
import { toast } from '@renderer/state/ui'
import { useMailings } from './store'

export const mergeHost: MergeHost = {
  recipients: () => { const { list, source, kind } = useMailings.getState(); return list && source ? { list, name: source.name, kind: kind ?? 'letters' } : null },
  openMerged: doc => { void import('./actions').then(a => a.openInNewWindow(doc, a.mergedTitle(useMailings.getState().kind ?? 'letters'))).catch(e => toast(e instanceof Error ? e.message : String(e), 6000)) }
}
