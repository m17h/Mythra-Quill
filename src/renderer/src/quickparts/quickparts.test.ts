// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { EditorState, TextSelection } from 'prosemirror-state'
import { documentFromText } from '@core/model/document'
import { schema } from '@core/model/schema'
import { blockNameAtCaret, insertBuildingBlock, readBuildingBlock, type BuildingBlock } from '@core/proofing/buildingBlocks'
import { builtinBlocks } from './builtins'
import { allQuickParts, exportQuickParts, importQuickParts, saveQuickPart, useQuickParts } from './store'

/** The few parts of IndexedDB the store uses. */
const rows = new Map<string, unknown>()
const later = <T extends object>(r: T, event: keyof T): T => { queueMicrotask(() => (r[event] as (() => void) | undefined)?.()); return r }
Object.assign(globalThis, { indexedDB: { open: () => later({ onsuccess: undefined, result: { transaction: () => later({ oncomplete: undefined, objectStore: () => ({ put: (v: { id: string }) => rows.set(v.id, v), delete: (id: string) => rows.delete(id), getAll: () => later({ onsuccess: undefined, result: [...rows.values()] }, 'onsuccess') }) }, 'oncomplete') } }, 'onsuccess') } })

const typed = (text: string): EditorState => {
  const state = EditorState.create({ schema, doc: documentFromText('') }), tr = state.tr.insertText(text, 2)
  return state.apply(tr.setSelection(TextSelection.create(tr.doc, 2 + text.length)))
}
const own = (name: string, text: string): Omit<BuildingBlock, 'id' | 'modified'> => ({ name, category: 'General', description: '', gallery: 'autoText', insertAs: 'text', content: [{ type: 'text', text, marks: [{ type: 'bold' }] }] as never, styles: [], numbering: [] })

describe('quick parts', () => {
  it('every built-in block is valid and can be inserted by name', () => {
    expect(builtinBlocks().length).toBeGreaterThan(3)
    for (const b of builtinBlocks()) {
      expect(readBuildingBlock(b), b.name).not.toBeNull()
      const state = typed(b.name), hit = blockNameAtCaret(state, builtinBlocks())!
      expect(hit.block.id).toBe(b.id)
      let next = state
      expect(insertBuildingBlock(hit.block, hit)(state, tr => { next = state.apply(tr) })).toBe(true)
      next.doc.check()
      expect(next.doc.textContent.length).toBeGreaterThan(5)
    }
  })
  it('saves, replaces by name, exports and imports', async () => {
    await saveQuickPart(own('Regards', 'one'))
    await saveQuickPart(own('regards', 'two'))
    expect(useQuickParts.getState().own).toHaveLength(1)
    await saveQuickPart(own('Signature line', 'mine'))
    expect(allQuickParts().filter(b => b.name === 'Signature line')).toHaveLength(1)
    const file = exportQuickParts(useQuickParts.getState().own)
    useQuickParts.setState({ own: [] })
    expect(await importQuickParts(file)).toBe(2)
    expect(useQuickParts.getState().own.find(b => b.name === 'regards')?.content).toEqual(own('', 'two').content)
    await expect(importQuickParts('{}')).rejects.toThrow('not a Quick Parts file')
  })
})
