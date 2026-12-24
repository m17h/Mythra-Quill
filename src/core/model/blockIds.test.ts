import { describe, expect, it } from 'vitest'
import type { Node as PMNode } from 'prosemirror-model'
import { createDocument } from './document'
import { EditorState } from 'prosemirror-state'
import { createEditorState, fixBlockIds, withBlockIds } from './state'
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

  it('are filled in for imported documents without touching anything else', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const r = rng(seed * 7919)
      const blocks = randomBlocks(r, 30)
      // Every third block repeated: duplicates, also inside tables; paragraphs come without ids.
      const doc = createDocument([...blocks, ...blocks.filter((_, i) => i % 3 === 0)])
      const wanted = fixBlockIds(doc, EditorState.create({ doc }).tr).doc, got = withBlockIds(doc)
      const before = ids(doc), a = ids(wanted), b = ids(got)
      expect(new Set(b).size).toBe(b.length)
      expect(b.map((id, i) => id === before[i])).toEqual(a.map((id, i) => id === before[i]))
      const plain = (n: PMNode) => JSON.stringify(n.toJSON(), (k, v) => k === 'id' ? undefined : v)
      expect(plain(got)).toBe(plain(wanted))
      expect(withBlockIds(got)).toBe(got)
    }
  })
})
