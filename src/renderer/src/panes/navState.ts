/** Which tab of the Navigation pane is showing. */
import { create } from 'zustand'
import { useUi } from '@renderer/state/ui'

export type NavTab = 'headings' | 'pages' | 'results'
export const useNav = create<{ tab: NavTab }>(() => ({ tab: 'headings' }))
export function openNavigation(tab: NavTab): void {
  useNav.setState({ tab })
  useUi.getState().set({ showNavigation: true })
}
