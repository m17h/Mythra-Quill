/** Review tab: Compare, Combine and the Accessibility Checker. */
import type { CommandDef } from '../registry'
import { dialogCmd, uiCmd } from './common'
import { togglePane } from './formatting'
import { useUi } from '@renderer/state/ui'

export function reviewToolCommands(): CommandDef[] {
  const available = (): boolean => Boolean(window.api?.app?.openResult)
  return [
    dialogCmd('review.compare', 'Compare…', { type: 'compare', mode: 'compare' }, { enabled: available }),
    dialogCmd('review.combine', 'Combine…', { type: 'compare', mode: 'combine' }, { enabled: available }),
    uiCmd('review.accessibility', 'Check Accessibility', () => togglePane('accessibility'), { checked: () => useUi.getState().rightPane === 'accessibility' })
  ]
}
