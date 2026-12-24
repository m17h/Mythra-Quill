import { describe, expect, it } from 'vitest'
import { documentFromText, plainText } from '@core/model/document'
import { createEditorState } from '@core/model/state'
import { acceptAllChanges, listChanges, rejectAllChanges } from '@core/commands'
import { exportDocx } from '@core/io/docx/export'
import { importDocx } from '@core/io/docx/import'
import { compareJob } from './run'

describe('comparison job', () => {
  it('reads Word files or open documents and returns a Word file whose changes give back both texts', async () => {
    const original = 'First paragraph.\nSecond one stays.\nThird goes away.', revised = 'First new paragraph.\nSecond one stays.\nAn ending.'
    const { bytes, summary } = await compareJob({ original: { bytes: await exportDocx(documentFromText(original)) }, revised: { json: documentFromText(revised).toJSON() }, options: { author: 'Tester' }, combine: false })
    const doc = await importDocx(bytes), decide = (cmd: typeof acceptAllChanges) => { let s = createEditorState(doc); cmd(s, tr => { s = s.apply(tr) }); return plainText(s.doc) }
    expect(summary.total).toBeGreaterThan(0); expect(new Set(listChanges(doc).map(c => c.author))).toEqual(new Set(['Tester'])); expect(decide(acceptAllChanges)).toBe(revised); expect(decide(rejectAllChanges)).toBe(original)
  })
})
