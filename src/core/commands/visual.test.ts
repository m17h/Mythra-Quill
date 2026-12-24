import { describe, expect, it } from 'vitest'
import type { Command } from 'prosemirror-state'
import type { Node as PMNode } from 'prosemirror-model'
import { createEditorState } from '../model/state'
import { createDocument, docAttrs, documentFromText } from '../model/document'
import { schema } from '../model/schema'
import { DEFAULT_THEME, THEMES, checkTheme, luminance, paletteOf, shadeColor, themeColorRef, tintColor } from '../model/themes'
import { DIAGRAM_LAYOUTS, checkDiagram, defaultDiagramText, diagramSource, diagramSvg, outlineText, parseOutline } from '../model/diagram'
import { SHAPES, shapePaths, validPath } from '../model/shapeGeometry'
import { drawSource } from '../model/generated'
import { applyTheme, themeByName } from './themes'
import { COVERS, coverText, hasCover, insertCover, insertBlankPage, removeCover } from './covers'
import { PICTURE_STYLES, checkPageBorders, boxBorders, mergeEffects, patchObject, pictureStylePatch, setPageBorders, shapeStyles, shapeStylePatch, stackObject, wordArtStyles } from './appearance'
import { insertChart, insertShape } from './objects'

const run = (doc: PMNode, ...cmds: Command[]): PMNode => { let s = createEditorState(doc); for (const c of cmds) { expect(c(s, tr => { s = s.apply(tr) })).toBe(true); s.doc.check() } return s.doc }
const all = (doc: PMNode, type: string): PMNode[] => { const out: PMNode[] = []; doc.descendants(n => { if (n.type.name === type) out.push(n) }); return out }

describe('themes', () => {
  it('has valid, readable themes with unique names', () => {
    expect(THEMES.length).toBeGreaterThanOrEqual(10); expect(new Set(THEMES.map(t => t.name)).size).toBe(THEMES.length)
    for (const t of THEMES) { checkTheme(t); expect(luminance(t.colors.light1) - luminance(t.colors.dark1)).toBeGreaterThan(0.5) }
  })
  it('gives every theme twelve different colours, so colours can be matched by value', () => { for (const t of THEMES) expect(new Set(Object.values(t.colors)).size, t.name).toBe(12) })
  it('makes the tints and shades Word makes', () => {
    expect(shadeColor('#156082', 191 / 255)).toBe('#0f4761')
    const variants = paletteOf({ ...DEFAULT_THEME, colors: { ...DEFAULT_THEME.colors, accent1: '#4472c4' } }).find(p => p.slot === 'accent1')!.variants
    expect(variants.map(v => v.color)).toEqual(['#d9e2f3', '#b4c6e7', '#8eaadb', '#2f5496', '#1f3864'])
    expect(tintColor('#4472c4', 1)).toBe('#4472c4')
    expect(themeColorRef(DEFAULT_THEME, '#0f4761')).toMatchObject({ slot: 'accent1', variant: { kind: 'shade' } }); expect(themeColorRef(DEFAULT_THEME, '#123123')).toBeUndefined()
  })
  it('restyles styles, text, shapes and charts, leaves other colours alone and can go back', () => {
    const base = createEditorState(documentFromText('Some text')), harbor = themeByName('Harbor'), a1 = DEFAULT_THEME.colors.accent1
    let doc = run(base.doc, applyTheme(DEFAULT_THEME), insertShape('rect', { fill: a1, stroke: '#123123' }), insertChart({}))
    const before = docAttrs(doc).styles
    doc = run(doc, applyTheme(harbor))
    expect(all(doc, 'shape')[0].attrs).toMatchObject({ fill: harbor.colors.accent1, stroke: '#123123' })
    expect(docAttrs(doc).settings.theme).toMatchObject({ name: 'Harbor' }); expect(JSON.stringify(docAttrs(doc).styles)).toContain(harbor.fonts.heading)
    expect(docAttrs(run(doc, applyTheme(DEFAULT_THEME))).styles).toEqual(before)
  })
})

describe('covers', () => {
  it('builds every cover with the document text and removes it again', () => {
    for (const c of COVERS) {
      const doc = run(documentFromText('Body'), insertCover(c.id, { title: 'My title', author: 'A. Writer' }))
      expect(hasCover(doc)).toBe(true); expect(JSON.stringify(doc.firstChild!.toJSON())).toContain('My title')
      expect(doc.child(1).attrs.pageNumberStart).toBe(1)
      const back = run(doc, removeCover); expect(back.textContent).toBe('Body'); expect(back.firstChild!.attrs.pageNumberStart).toBeNull()
    }
    expect(() => run(documentFromText('Body'), insertCover('nope'))).toThrow()
  })
  it('uses the Title paragraph when the properties have no title', () => {
    const src = createDocument(), json = src.toJSON() as { content: { content: unknown[] }[] }
    json.content[0].content = [{ type: 'paragraph', attrs: { id: 'x', styleId: 'Title' }, content: [{ type: 'text', text: 'Typed title' }] }]
    expect(JSON.stringify(run(schema.nodeFromJSON(json), insertCover('horizon')).firstChild!.toJSON())).toContain('Typed title')
    expect(coverText({ ...docAttrs(src).metadata, title: 'From properties' }).title).toBe('From properties')
  })
  it('inserts a blank page in one step', () => { const doc = run(documentFromText('ab'), insertBlankPage); expect(all(doc, 'page_break').length).toBeGreaterThanOrEqual(1); expect(doc.textContent).toBe('ab') })
})

describe('object appearance', () => {
  it('merges effects, dropping unset values', () => {
    expect(mergeEffects({ brightness: 120, softEdges: 5 }, { softEdges: 0, shadow: null })).toEqual({ brightness: 120 })
    expect(mergeEffects({ softEdges: 5 }, { softEdges: 0 })).toBeNull()
  })
  it('keeps colour corrections when a picture style is applied', () => {
    for (const s of PICTURE_STYLES) expect(pictureStylePatch({ effects: { saturation: 50, cornerRadius: 3 } }, s.id, DEFAULT_THEME).effects).toMatchObject({ saturation: 50 })
    expect(pictureStylePatch({ effects: { cornerRadius: 3 } }, 'plain', DEFAULT_THEME)).toEqual({ border: null, effects: null })
  })
  it('gives valid shape and WordArt styles in every theme', () => {
    for (const theme of THEMES) {
      expect(shapeStyles(theme)).toHaveLength(42)
      for (const s of shapeStyles(theme)) run(documentFromText('x'), insertShape('rect', shapeStylePatch({ kind: 'rect' }, s.id, theme)))
      expect(new Set(wordArtStyles(theme).map(s => s.id)).size).toBe(12)
    }
  })
  it('restacks floating objects', () => {
    const position = { h: { relative: 'page', offset: 10 }, v: { relative: 'page', offset: 10 } }, shape = (fill: string) => insertShape('rect', { fill, wrap: 'front', position })
    let doc = run(documentFromText('x'), shape('#111111'), shape('#222222'), shape('#333333'))
    const order = () => all(doc, 'shape').sort((a, b) => (a.attrs.position.z ?? 0) - (b.attrs.position.z ?? 0)).map(n => n.attrs.fill as string)
    const at = (fill: string) => { let p = -1; doc.descendants((n, pos) => { if (n.attrs.fill === fill) p = pos }); return p }
    const first = order()[0]
    doc = run(doc, stackObject(at(first), 'toFront')); expect(order()[2]).toBe(first)
    doc = run(doc, stackObject(at(first), 'backward')); expect(order()[1]).toBe(first)
  })
  it('refuses broken attributes', () => {
    const doc = run(documentFromText('x'), insertShape('rect', {})); let pos = -1; doc.descendants((n, p) => { if (n.type.name === 'shape') pos = p })
    expect(() => run(doc, patchObject(pos, () => ({ effects: { opacity: 4 } })))).toThrow('opacity')
    expect(() => checkPageBorders(boxBorders('single', 40, '#000000'))).toThrow('0.25-12')
    expect(run(doc, setPageBorders(boxBorders('double', 3, '#ff0000'))).firstChild!.attrs.pageBorders.left).toMatchObject({ style: 'double', color: '#ff0000' })
  })
  it('draws every shape as a valid path at any size', () => {
    for (const kind of Object.keys(SHAPES)) for (const [w, h] of [[120, 80], [20, 200], [1, 1]]) for (const p of shapePaths(kind, w, h)) { expect(validPath(p.d), kind).toBe(true); expect(p.d).not.toMatch(/NaN|Infinity/) }
  })
})

describe('diagrams', () => {
  it('reads an outline and writes it back', () => {
    expect(parseOutline('- One\n\tTwo\n    Three\n\n* Four')).toEqual([{ text: 'One', level: 0 }, { text: 'Two', level: 1 }, { text: 'Three', level: 2 }, { text: 'Four', level: 0 }])
    expect(outlineText(parseOutline('a\n\tb\nc'))).toBe('a\n\tb\nc')
  })
  it('draws every layout with escaped text, one item, or many', () => {
    for (const l of DIAGRAM_LAYOUTS) for (const text of [defaultDiagramText(l.id), 'One', Array.from({ length: 14 }, (_, i) => `Item <${i}> & more`).join('\n')]) {
      const svg = diagramSvg(diagramSource(l.id, parseOutline(text), DEFAULT_THEME)); expect(svg, l.id).not.toMatch(/NaN|undefined|Infinity/); expect(svg).not.toContain('<0>')
    }
  })
  it('checks sources from files before drawing them', () => {
    expect(() => checkDiagram({ kind: 'diagram', layout: 'x' })).toThrow('layout')
    expect(drawSource({ kind: 'icon', name: 'x', color: '#000000', strokeWidth: 2, node: [['script', {}]] })).toBeNull()
    const svg = atob(drawSource({ kind: 'icon', name: 'x', color: '#000000', strokeWidth: 2, node: [['path', { d: 'M0 0"/><script>', onload: 'x' }]] })!.split(',')[1]); expect(svg).not.toContain('<script>'); expect(svg).not.toContain('onload="')
  })
})
