import { describe, expect, it } from 'vitest'
import { schema } from '../model/schema'
import { orderedLevels, type NumberingDef } from '../model/numbering'
import { symbolText, unicodeBullets, unicodeSymbols } from './symbols'

describe('symbol fonts', () => {
  it('maps private-use characters to Unicode', () => {
    expect(symbolText('\uf0b7\uf061\uf0d6\uf0e5\uf0f2\uf0a3', 'Symbol')).toBe('•α√∑∫≤')
    expect(symbolText('\uf0a7\uf0d8\uf0fc\uf076', 'Wingdings')).toBe('▪➢✓❖')
    expect(symbolText('\uf0b7', 'Calibri')).toBeNull()
    expect(symbolText('\uf0ff', 'Wingdings')).toBeNull()
  })
  it('converts bullets and runs, and keeps what it does not know', () => {
    const def: NumberingDef = { id: '1', kind: 'bullet', levels: orderedLevels().map(l => ({ ...l, format: 'bullet', text: '\uf0a7', font: 'Wingdings' })) }
    def.levels[1] = { ...def.levels[1], text: 'o', font: 'Courier New' }
    unicodeBullets([def])
    expect(def.levels[0]).toMatchObject({ text: '▪' }); expect(def.levels[0].font).toBeUndefined()
    expect(def.levels[1]).toMatchObject({ text: 'o', font: 'Courier New' })
    const font = schema.marks.font_family.create({ name: 'Wingdings' }), bold = schema.marks.strong ?? schema.marks.bold
    const p = schema.nodes.paragraph.create(null, [schema.text('\uf0fc', [font, bold.create()].sort((a, b) => a.type.name < b.type.name ? -1 : 1)), schema.text('\uf0ff', [font])])
    const next = unicodeSymbols(p)
    expect(next.child(0).text).toBe('✓'); expect(next.child(0).marks.map(m => m.type.name)).toEqual([bold.name])
    expect(next.child(1).eq(p.child(1))).toBe(true)
  })
})
