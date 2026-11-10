// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { importHtml } from './html'
import { exportHtml } from '@core/io'
import { plainText } from '@core/model/document'
describe('renderer HTML adapter', () => {
  it('uses the schema for headings, formatting, lists and tables', () => {
    const doc = importHtml('<h2>Heading</h2><p><strong>Bold</strong> <em>Italic</em><br>Next</p><ul><li>Item</li></ul><table><tr><td>Cell</td></tr></table><script>alert(1)</script>'); doc.check()
    expect(doc.firstChild!.firstChild!.attrs.styleId).toBe('Heading2'); expect(plainText(doc)).toContain('Heading'); expect(plainText(doc)).not.toContain('alert'); expect(doc.firstChild!.child(1).firstChild!.marks[0].type.name).toBe('bold'); expect(exportHtml(doc)).toContain('<table')
  })
  it('round trips inline formatting and section wrappers in exported HTML', () => { const a = importHtml('<p style="text-align:center"><span style="font-size:18pt;color:rgb(255, 0, 0)">Text</span></p>'); const b = importHtml(exportHtml(a)); expect(b.firstChild!.firstChild!.attrs.align).toBe('center'); expect(plainText(b)).toBe('Text') })
})
