import { describe, expect, it } from 'vitest'
import { createDocument } from '@core/model/document'
import { schema } from '@core/model/schema'
import { changeClass, describeChange, paragraphFormatDescription, summarize, wordRunDescription } from './revisions'
import type { Change } from '@core/commands'

const change = (kind: Change['kind'], extra: Partial<Change> = {}): Change => ({ id: 'c1', kind, author: 'Ann', date: '', from: 0, to: 1, text: '', description: '', ...extra })

describe('revision descriptions (Word wording)', () => {
  it('describes run formatting', () => {
    expect(wordRunDescription('Formatted: Bold')).toBe('Formatted: Font: Bold')
    expect(wordRunDescription('Formatted: Bold, Size: 14, Colour: #FF0000')).toBe('Formatted: Font: Bold, Font: 14 pt, Font color: #FF0000')
    expect(wordRunDescription('Formatted: Removed Italic')).toBe('Formatted: Not Italic')
  })
  it('describes paragraph property changes', () => {
    expect(paragraphFormatDescription({ indentLeft: 0 }, { indentLeft: 36 }, 'in')).toBe('Formatted: Indent: Left 0.5"')
    expect(paragraphFormatDescription({ indentFirstLine: 0, align: null }, { indentFirstLine: -18, align: 'center' }, 'in')).toBe('Formatted: Indent: Hanging 0.25", Centered')
    expect(paragraphFormatDescription({ styleId: 'Normal', spaceAfter: 8 }, { styleId: 'Heading1', spaceAfter: 12 }, 'in', id => id === 'Heading1' ? 'Heading 1' : id)).toBe('Formatted: Style: Heading 1, Space After: 12 pt')
    expect(paragraphFormatDescription({ lineSpacing: 1, lineRule: 'auto' }, { lineSpacing: 2, lineRule: 'auto' }, 'in')).toBe('Formatted: Line spacing: double')
    expect(paragraphFormatDescription({ id: 'a' }, { id: 'b' }, 'in')).toBe('Formatted')
  })
  it('describes structural revisions and reads propRevision from the document', () => {
    expect(describeChange(createDocument([]), change('paragraph_insert'), 'in')).toBe('Inserted paragraph')
    expect(describeChange(createDocument([]), change('row_delete'), 'in')).toBe('Deleted row')
    expect(describeChange(createDocument([]), change('insertion'), 'in')).toBe('Inserted')
    const para = schema.nodes.paragraph.create({ indentLeft: 36, propRevision: { id: 'r', author: 'Ann', date: '', before: { indentLeft: 0 } } }, schema.text('x'))
    const doc = createDocument([para])
    let pos = -1
    doc.descendants((n, p) => { if (pos < 0 && n.type.name === 'paragraph') pos = p; return pos < 0 })
    expect(describeChange(doc, change('paragraph_format', { from: pos }), 'in')).toBe('Formatted: Indent: Left 0.5"')
  })
  it('classifies and counts', () => {
    expect(changeClass('row_insert')).toBe('insertion')
    expect(changeClass('paragraph_delete')).toBe('deletion')
    expect(changeClass('paragraph_format')).toBe('format')
    expect(summarize([change('insertion'), change('deletion'), change('format'), change('paragraph_format'), change('row_insert')])).toEqual({ insertions: 1, deletions: 1, formatting: 2, other: 1 })
  })
})
