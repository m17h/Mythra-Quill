import { describe, expect, it } from 'vitest'
import type { Node as PMNode } from 'prosemirror-model'
import { createDocument } from './document'
import { createEditorState, fixBlockIds } from './state'
import { randomBlocks, randomEdit, rng } from '@renderer/editor/randomEdits.testutil'

function ids(doc: PMNode): (string | null)[] {
  const out: (string | null)[] = []
  doc.descendants(n => { if (['paragraph', 'table', 'section', 'toc'].includes(n.type.name)) out.push(n.attrs.id as string | null); return !n.isInline && n.type.name !== 'paragraph' })
  return out
}

describe('block ids', () => {
  it('stay present and unique after any sequence of edits, as with a full check', () => {
    let fixed = 0
    for (let seed = 1; seed <= 25; seed++) {
      const r = rng(seed * 104729)
      let state = createEditorState(createDocument(randomBlocks(r, 25)))
      for (let i = 0; i < 100; i++) {
        const tr = randomEdit(state, r)
        if (!tr) continue
        const wanted = new Set(ids(tr.doc)).size !== ids(tr.doc).length
        const before = ids(tr.doc)
        state = state.apply(tr)
        const now = ids(state.doc)
        expect(now.every(Boolean) && new Set(now).size === now.length, `seed ${seed} step ${i}`).toBe(true)
        expect(fixBlockIds(state.doc, state.tr).docChanged).toBe(false)
        // The first block with an id keeps it.
        const seen = new Set<string>()
        before.forEach((id, k) => { if (id && !seen.has(id)) { seen.add(id); expect(now[k], `seed ${seed} step ${i}`).toBe(id) } })
        if (wanted) fixed++
      }
    }
    expect(fixed).toBeGreaterThan(100)
  }, 60000)
})
