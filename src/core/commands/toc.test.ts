import { expect, it } from 'vitest'
import { at, run, setup } from './testHelpers'
import { applyStyle } from './format'
import { insertToc, updateToc, tocEntries } from './toc'
it('builds TOC entries with stable paragraph targets and supplied page numbers', () => {
  let s = run(setup('Heading\nBody'), applyStyle('Heading1'))
  const id = tocEntries(s.doc)[0].target
  s = run(at(s, 11), insertToc()); s = run(s, updateToc(() => 3))
  let entries: unknown; s.doc.descendants(n => { if (n.type.name === 'toc') entries = n.attrs.entries })
  expect(entries).toEqual([{ text: 'Heading', level: 1, target: id, page: 3 }])
})
