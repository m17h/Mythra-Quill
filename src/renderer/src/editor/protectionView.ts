/**
 * Keeps typing out of protected text before the browser changes the page (the transaction filter in
 * core/protection stops everything else), and moves between form controls with Tab.
 */
import { Plugin } from 'prosemirror-state'
import { activeRestriction, reportBlocked, textLocked } from '@core/protection'
import { focusNextControl } from './nodeviews/controlView'

export function protectionViewPlugin(): Plugin {
  return new Plugin({
    props: {
      attributes: (state): Record<string, string> => textLocked(state) ? { 'aria-readonly': 'true', class: 'q-protected' } : {},
      handleKeyDown(view, e) {
        if (e.key !== 'Tab' || e.ctrlKey || e.altKey || e.metaKey || activeRestriction(view.state) !== 'forms') return false
        const { from } = view.state.selection
        // Backwards from right after a control means that control, forwards means the next one.
        if (!focusNextControl(view, e.shiftKey ? from : from - 1, e.shiftKey)) reportBlocked(view.state)
        return true
      },
      handleDOMEvents: {
        beforeinput(view, e) {
          if (!textLocked(view.state) || (e.target as HTMLElement).closest?.('.q-control-field')) return false
          e.preventDefault()
          reportBlocked(view.state)
          return true
        }
      }
    }
  })
}
