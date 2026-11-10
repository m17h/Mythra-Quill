import { expect, it } from 'vitest'
import { run, setup } from './testHelpers'
import { insertSectionBreak } from './insert'
import { effectiveHeaderFooter, setHeaderFooter } from './headerFooter'
it('resolves Link to Previous and distinguishes explicitly empty headers', () => {
  let s = run(setup(), insertSectionBreak())
  const id0 = s.doc.child(0).attrs.id, id1 = s.doc.child(1).attrs.id
  const blocks = [{ type: 'paragraph', content: [{ type: 'text', text: 'Header' }] }]
  s = run(s, setHeaderFooter(id0, 'headers', 'default', blocks)); expect(effectiveHeaderFooter(s.doc, 1, 'headers', 'default')).toEqual(blocks)
  s = run(s, setHeaderFooter(id1, 'headers', 'default', [])); expect(effectiveHeaderFooter(s.doc, 1, 'headers', 'default')).toEqual([])
  s = run(s, setHeaderFooter(id1, 'headers', 'default', undefined)); expect(effectiveHeaderFooter(s.doc, 1, 'headers', 'default')).toEqual(blocks)
})
