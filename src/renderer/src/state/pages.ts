/** Page geometry for navigation: where a page starts. */
import { paginationKey } from '@renderer/editor/pagination'
import { useDoc } from './doc'

/** First text position on the 1-based page `n`, or null while pages are not known. */
export function posOfPage(n: number): number | null {
  const { state } = useDoc.getState(), pages = paginationKey.getState(state)?.pages
  if (!pages?.length) return n === 1 ? 1 : null
  const page = pages[Math.max(0, Math.min(pages.length - 1, n - 1))]
  // Between two blocks: step into the block that starts the page.
  const $p = state.doc.resolve(Math.min(page.startPos, state.doc.content.size))
  return $p.parent.isTextblock ? page.startPos : page.startPos + 1
}
