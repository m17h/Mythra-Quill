/**
 * Background spelling underlines through the bundled Hunspell engine. Electron's native spellchecker
 * reports every word correct on some Windows installs, so its squiggles cannot be relied on. When the
 * editor exposes `setSpellingRanges(ranges)` (editor/spelling.ts, feature-detected through the bridge),
 * misspelled word ranges are recomputed after edits (debounced) and handed to it for decoration.
 */
import { useDoc } from '@renderer/state/doc'
import { setSpellingRanges, spellingDecorationsAvailable } from '@renderer/util/editorBridge'
import { wordsFrom } from '@renderer/panes/RightPanes'
import { isIgnored, misspelled, startSpelling, useSpelling } from './client'

let installed = false
export function installBackgroundSpelling(delay = 700): () => void {
  if (installed || !spellingDecorationsAvailable()) return () => {}
  installed = true
  let timer: ReturnType<typeof setTimeout> | undefined
  let run = 0
  const check = async () => {
    const id = ++run
    if (!await startSpelling()) return
    const doc = useDoc.getState().state.doc
    const words = wordsFrom(doc, 0, 50000)
    const bad = await misspelled(words.map(w => w.word))
    if (id !== run || useDoc.getState().state.doc !== doc) return
    setSpellingRanges(words.filter(w => bad.has(w.word) && !isIgnored(w.word)).map(w => ({ from: w.from, to: w.to })))
  }
  const schedule = () => { if (timer) clearTimeout(timer); timer = setTimeout(() => { void check() }, delay) }
  const offDoc = useDoc.subscribe((s, prev) => { if (s.state.doc !== prev.state.doc) schedule() })
  const offSpell = useSpelling.subscribe((s, prev) => { if (s.revision !== prev.revision || (s.status === 'ready' && prev.status !== 'ready')) schedule() })
  schedule()
  return () => { installed = false; if (timer) clearTimeout(timer); offDoc(); offSpell(); setSpellingRanges([]) }
}
