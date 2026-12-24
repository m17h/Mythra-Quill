// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { TextSelection, type EditorState } from 'prosemirror-state'
import { Decoration, DecorationSet } from 'prosemirror-view'
import type { Node as PMNode } from 'prosemirror-model'
import { createDocument } from '@core/model/document'
import { createEditorState } from '@core/model/state'
import { editorPlugins } from './plugins'
import { buildFormatting, formattingKey } from './formatting'
import { viewOptionsKey } from './options'
import { buildDecorationTree, fastSet } from './decorationTree'
import { randomBlocks, randomEdit, rng } from './randomEdits.testutil'

type Raw = { local: Decoration[]; children: (number | Raw)[] }
/** The set as plain data: structure, positions, attributes and specs. */
function plain(set: DecorationSet): unknown {
  const group = (set as unknown as { members?: DecorationSet[] }).members
  if (group) return group.map(plain)
  const raw = set as unknown as Raw
  return {
    local: raw.local.map(d => { const t = (d as unknown as { type: { attrs?: unknown; side?: number; spec: Record<string, unknown> } }).type; return [d.from, d.to, t.attrs ?? null, t.side ?? null, t.spec.key ?? null, t.spec.eff ?? null, t.spec.noteNumber ?? null, t.spec.noteKind ?? null] }),
    children: raw.children.map(c => typeof c === 'number' ? c : plain(c as unknown as DecorationSet))
  }
}
const childSet = (set: DecorationSet, offset: number, node: PMNode) => (set as unknown as { forChild(o: number, n: PMNode): DecorationSet }).forChild(offset, node)
function sameLookups(a: DecorationSet, b: DecorationSet, node: PMNode): void {
  node.forEach((child, offset) => {
    const x = childSet(a, offset, child), y = childSet(b, offset, child)
    if (JSON.stringify(plain(x)) !== JSON.stringify(plain(y))) expect(plain(x)).toEqual(plain(y))
    if (!child.isLeaf) sameLookups(x, y, child)
  })
}
const flat = (set: DecorationSet): Decoration[] => set.find()

function check(state: EditorState, what: string): void {
  const now = formattingKey.getState(state)!, full = buildFormatting(state)
  const a = JSON.stringify(plain(now.decorations)), b = JSON.stringify(plain(full.decorations))
  if (a !== b) expect(plain(now.decorations), what).toEqual(plain(full.decorations))
  expect([...now.labels].map(([p, l]) => [p, l.label, l.numId, l.numLevel]), what).toEqual([...full.labels].map(([p, l]) => [p, l.label, l.numId, l.numLevel]))
  expect([...now.notes], what).toEqual([...full.notes])
}

describe('incremental formatting', () => {
  it('builds the same tree as DecorationSet.create', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const r = rng(seed)
      const state = createEditorState(createDocument(randomBlocks(r, 25)), editorPlugins())
      const decos = flat(buildFormatting(state).decorations)
      for (let i = 0; i < 30; i++) {
        const from = Math.floor(r() * state.doc.content.size), to = Math.min(state.doc.content.size, from + Math.floor(r() * 60))
        decos.push(r() < 0.5 || from === to ? Decoration.widget(from, () => document.createElement('i'), { key: `w${i}` }) : Decoration.inline(from, to, { class: `c${i}` }))
      }
      const mine = buildDecorationTree(state.doc, decos), theirs = DecorationSet.create(state.doc, [...decos])
      expect(plain(mine)).toEqual(plain(theirs))
      sameLookups(mine, theirs, state.doc)
      sameLookups(fastSet(theirs), theirs, state.doc)
    }
  })

  it('equals a full rebuild after any sequence of edits', () => {
    let applied = 0
    for (let seed = 1; seed <= 12; seed++) {
      const r = rng(seed * 7919)
      let state = createEditorState(createDocument(randomBlocks(r, 30)), editorPlugins())
      check(state, `seed ${seed} start`)
      for (let i = 0; i < 80; i++) {
        const k = r()
        if (k < 0.05) state = state.apply(state.tr.setMeta(viewOptionsKey, { showMarks: r() < 0.5, markup: r() < 0.5 ? 'all' : 'original', activeCommentId: r() < 0.5 ? 'c1' : null, mode: r() < 0.7 ? 'print' : 'web' }))
        else if (k < 0.15) state = state.apply(state.tr.setSelection(TextSelection.near(state.doc.resolve(Math.floor(r() * state.doc.content.size)))))
        else { const tr = randomEdit(state, r); if (!tr) continue; state = state.apply(tr); applied++ }
        check(state, `seed ${seed} step ${i}`)
      }
    }
    expect(applied).toBeGreaterThan(500)
  }, 60000)

  it('keeps the decorations of untouched blocks', () => {
    const state = createEditorState(createDocument(randomBlocks(rng(5), 40)), editorPlugins())
    const next = state.apply(state.tr.insertText('typed', state.doc.content.size - 3))
    const sets = (s: EditorState) => ((formattingKey.getState(s)!.decorations as unknown as Raw).children[2] as Raw).children.filter(c => typeof c !== 'number')
    const before = new Set(sets(state))
    expect(sets(next).filter(c => !before.has(c)).length).toBeLessThanOrEqual(1)
  })
})
