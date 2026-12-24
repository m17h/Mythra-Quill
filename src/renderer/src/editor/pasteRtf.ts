/** Paste from Word through its Rich Text, which carries pictures, lists and footnotes the HTML doesn't. */
import { Plugin } from 'prosemirror-state'
import { CellSelection } from 'prosemirror-tables'
import type { EditorView } from 'prosemirror-view'

/** Looks for Word's marks without loading the Rich Text reader. */
export const looksLikeWord = (html: string): boolean => /schemas-microsoft-com:office:word|Word\.Document|Microsoft Word/i.test(html.slice(0, 20000))

/** Puts the Rich Text at the selection. False when it isn't the better source or can't be read; paste the HTML then. */
export async function insertRtf(view: EditorView, rtf: string, html: string): Promise<boolean> {
  try {
    const { pasteRtf, prefersRtf } = await import('@core/io/pasteRtf')
    if (view.isDestroyed || !prefersRtf(rtf, html)) return false
    const tr = pasteRtf(view.state, rtf)
    if (!tr) return false
    view.dispatch(tr)
    return true
  } catch (e) { console.warn('Paste as Rich Text:', e); return false }
}

export function pasteRtfPlugin(): Plugin {
  return new Plugin({
    props: {
      handlePaste(view, event) {
        const data = event.clipboardData, rtf = data?.getData('text/rtf') ?? '', html = data?.getData('text/html') ?? ''
        if (!rtf || html && !looksLikeWord(html) || !html && data?.getData('text/plain') === '' || view.state.selection instanceof CellSelection) return false
        const text = data?.getData('text/plain') ?? ''
        event.preventDefault()
        void insertRtf(view, rtf, html).then(done => { if (done || view.isDestroyed) return; if (html) view.pasteHTML(html); else view.pasteText(text) })
        return true
      }
    }
  })
}
