/** Shows a search result that is in a header, footer or note: opens that editor and selects the text in it. */
import { TextSelection } from 'prosemirror-state'
import type { FindMatch } from '@core/commands'
import { useEditorView } from '@renderer/editor/viewState'
import { paginationKey } from '@renderer/editor/pagination'
import { openNoteEditor } from '@renderer/editor/noteEditor'
import { scrollRangeIntoView } from '@renderer/editor/search'
import { activeNestedView } from '@renderer/util/editorBridge'
import { useDoc } from './doc'
import { sections } from '@core/model/document'

export function closeStories(): void {
  if (useEditorView.getState().headerFooter) useEditorView.getState().set({ headerFooter: null })
  else if (document.querySelector('.q-pop-note')) document.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
}
function selectNested(m: FindMatch, back: Element | null, tries = 25): void {
  const nested = activeNestedView()
  if (!nested) { if (tries) setTimeout(() => selectNested(m, back, tries - 1), 60); return }
  const size = nested.state.doc.content.size
  if (m.to > size) return
  nested.dispatch(nested.state.tr.setSelection(TextSelection.create(nested.state.doc, m.from, m.to)).scrollIntoView())
  nested.dom.scrollIntoView({ block: 'nearest' })
  // The search box keeps the keyboard, so Enter goes on to the next result.
  if (back instanceof HTMLElement && back.isConnected) back.focus({ preventScroll: true })
}
export function showStoryMatch(m: FindMatch): void {
  const { view } = useDoc.getState(), story = m.story
  if (!view || !story) return
  const back = document.activeElement?.closest('.ProseMirror') ? null : document.activeElement
  if (story.kind === 'note') {
    closeStories()
    scrollRangeIntoView(view, story.pos)
    requestAnimationFrame(() => {
      const dom = view.nodeDOM(story.pos)
      if (dom instanceof HTMLElement) { openNoteEditor(view, story.pos, dom.getBoundingClientRect()); selectNested(m, back) }
    })
    return
  }
  const index = sections(view.state.doc).findIndex(s => s.attrs.id === story.sectionId), st = paginationKey.getState(view.state)
  const page = st?.pages.findIndex(p => p.section === index && p.variant === story.variant) ?? -1
  if (page >= 0) scrollRangeIntoView(view, Math.min(st!.pages[page].startPos + 1, view.state.doc.content.size))
  useEditorView.getState().set({ mode: 'print', headerFooter: { sectionId: story.sectionId, kind: story.kind === 'headers' ? 'header' : 'footer', variant: story.variant, ...(page >= 0 ? { page } : {}) } })
  selectNested(m, back)
}
