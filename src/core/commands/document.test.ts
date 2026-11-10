import { expect, it } from 'vitest'
import { run, setup } from './testHelpers'
import { setMetadata, setSettings } from './document'
it('patches attrs immutably and keeps defaults', () => {
  const old = setup(); let s = run(old, setMetadata({ title: 'Title' })); s = run(s, setSettings({ language: 'fr-FR' }))
  expect(old.doc.attrs.metadata.title).toBe(''); expect(s.doc.attrs.metadata.title).toBe('Title'); expect(s.doc.attrs.settings).toMatchObject({ language: 'fr-FR', defaultTabStop: 36 })
})
