/** Print, PDF and page pictures: lays the document out for paper, hands it to the main process, puts the screen back. */
import { docAttrs } from '@core/model/document'
import { lockPrintLayout, preparePrint } from '@renderer/editor/print'
import { refreshFieldsForPrint } from '@renderer/editor/refreshFields'
import { documentTitle, useDoc } from '@renderer/state/doc'
import type { PdfOptions } from '../../../shared/files'

export async function printDocument(): Promise<void> {
  const restore = await preparePrint()
  try { await refreshFieldsForPrint(); lockPrintLayout(); await window.api.app.print() } finally { restore() }
}
/** Headings drawn as styled paragraphs get their role back, so the PDF's tags and bookmarks know them. */
function markHeadings(): () => void {
  const marked: HTMLElement[] = [], doc = useDoc.getState().state.doc, view = useDoc.getState().view
  if (view) doc.descendants((n, pos) => {
    if (n.type.name !== 'paragraph') return true
    const level = outlineLevel(n.attrs.styleId, n.attrs.outlineLevel)
    if (level !== null && n.textContent.trim()) { const el = view.nodeDOM(pos); if (el instanceof HTMLElement && !/^H[1-6]$/.test(el.tagName)) { el.setAttribute('role', 'heading'); el.setAttribute('aria-level', String(level)); marked.push(el) } }
    return false
  })
  return () => { for (const el of marked) { el.removeAttribute('role'); el.removeAttribute('aria-level') } }
  function outlineLevel(styleId: string, own: number | null): number | null {
    const style = docAttrs(doc).styles.styles, seen = new Set<string>()
    let level = own
    for (let id: string | undefined = styleId; level === null && id && !seen.has(id);) { seen.add(id); const def = style.find(s => s.id === id); level = def?.para?.outlineLevel ?? null; id = def?.basedOn ?? undefined }
    return level !== null && level < 9 && !/^TOC/.test(styleId) ? level + 1 : null
  }
}
/** Resolves to the saved path, or null when the user cancels. */
export async function exportPdf(options: PdfOptions = {}): Promise<string | null> {
  const { files } = window.api, s = useDoc.getState(), meta = docAttrs(s.state.doc).metadata
  const path = await files.choosePdf(s.filePath ?? s.untitledName)
  if (!path) return null
  const restore = await preparePrint(), title = document.title
  let unmark = () => {}
  try {
    await refreshFieldsForPrint(); lockPrintLayout(); unmark = markHeadings()
    document.title = options.title?.trim() || meta.title || documentTitle(s)
    return await files.writePdf(path, { ...options, info: { title: document.title, author: meta.author, subject: meta.subject, keywords: meta.keywords } }, useDoc.getState().layout?.pageCount ?? s.layout?.pageCount)
  } finally { document.title = title; unmark(); restore() }
}
