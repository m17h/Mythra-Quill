/** Bring page numbers, lists, citations and formulas up to date before printing or saving a PDF. */
import * as core from '@core/commands'
import { useDoc } from '@renderer/state/doc'
import { fieldContext } from '@renderer/commands/actions/layout'
import { whenPaginated } from './pagination'

export async function refreshFieldsForPrint(): Promise<void> {
  // A longer list can push headings to other pages, so a second pass settles the numbers.
  for (let pass = 0; pass < 2; pass++) {
    const { state, dispatch } = useDoc.getState()
    let changed = false
    core.updateFields(fieldContext())(state, tr => { if (tr.docChanged) { changed = true; dispatch(tr) } })
    if (!changed) return
    await new Promise(r => requestAnimationFrame(() => r(null)))
    await whenPaginated(4000)
  }
}
