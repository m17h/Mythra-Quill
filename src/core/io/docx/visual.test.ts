import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import type { Command } from 'prosemirror-state'
import type { Node as PMNode } from 'prosemirror-model'
import { createEditorState } from '../../model/state'
import { docAttrs, documentFromText } from '../../model/document'
import { schema } from '../../model/schema'
import { DEFAULT_THEME } from '../../model/themes'
import { SHAPES } from '../../model/shapeGeometry'
import { diagramImage, diagramSource, parseOutline } from '../../model/diagram'
import { applyTheme, themeByName } from '../../commands/themes'
import { hasCover, insertCover } from '../../commands/covers'
import { boxBorders, insertWordArt, setPageBorders } from '../../commands/appearance'
import { insertChart, insertShape } from '../../commands/objects'
import { insertImage } from '../../commands/insert'
import { effectExtent } from './effects'
import { exportDocx } from './export'
import { importDocx } from './import'

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
const run = (doc: PMNode, ...cmds: Command[]): PMNode => { let s = createEditorState(doc); for (const c of cmds) expect(c(s, tr => { s = s.apply(tr) })).toBe(true); s.doc.check(); return s.doc }
const one = (doc: PMNode, type: string): PMNode => { let out: PMNode | null = null; doc.descendants(n => { if (!out && n.type.name === type) out = n }); return out! }
const files = async (doc: PMNode) => { const zip = await JSZip.loadAsync(await exportDocx(doc)); return { zip, text: async (name: string) => (await zip.file(name)?.async('string')) ?? '' } }
const marked = (text: string, type: string, attrs: object): PMNode => { const j = documentFromText(text).toJSON() as { content: { content: { content: { marks?: unknown }[] }[] }[] }; j.content[0].content[0].content[0].marks = [{ type, attrs }]; return schema.nodeFromJSON(j) }
const again = async (doc: PMNode) => { const out = await importDocx(await exportDocx(doc)); out.check(); return out }

describe('docx: themes, borders, covers', () => {
  it('writes theme1.xml and theme references and reads them back', async () => {
    const doc = run(documentFromText('Hi'), applyTheme(themeByName('Harbor'))), f = await files(doc), theme = themeByName('Harbor')
    expect(await f.text('word/theme/theme1.xml')).toContain(theme.colors.accent1.slice(1).toUpperCase()); expect(await f.text('word/styles.xml')).toMatch(/w:themeColor="accent1"/)
    const back = docAttrs(await again(doc)); expect(back.settings.theme).toMatchObject({ colors: theme.colors, fonts: theme.fonts })
    expect(back.styles.styles.find(s => s.id === 'Heading1')).toMatchObject(JSON.parse(JSON.stringify({ run: docAttrs(doc).styles.styles.find(s => s.id === 'Heading1')!.run })))
  })
  it('takes colours from the theme of a Word file, with tints', async () => {
    const f = await files(marked('Hi', 'text_color', { color: '#ff0000' }))
    f.zip.file('word/document.xml', (await f.text('word/document.xml')).replace(/<w:color [^>]*>/, '<w:color w:val="FF0000" w:themeColor="accent1" w:themeShade="BF"/>'))
    const theme = await f.text('word/theme/theme1.xml'); f.zip.file('word/theme/theme1.xml', theme.replace(/(<a:accent1>\s*<a:srgbClr val=")[0-9A-F]{6}/i, '$14472C4'))
    expect(JSON.stringify((await importDocx(await f.zip.generateAsync({ type: 'uint8array' }))).toJSON())).toContain('#2f5496')
  })
  it('keeps page borders, per side, shadow and page choice', async () => {
    const borders = { ...boxBorders('double', 1.5, '#336699', { offsetFrom: 'text', display: 'firstPage', shadow: true }), left: null }
    const doc = run(documentFromText('Hi'), setPageBorders(borders)); expect(await (await files(doc)).text('word/document.xml')).toMatch(/<w:pgBorders [^>]*w:display="firstPage"/)
    expect((await again(doc)).firstChild!.attrs.pageBorders).toMatchObject({ offsetFrom: 'text', display: 'firstPage', shadow: true, top: { style: 'double', width: 1.5, color: '#336699', space: 24 } })
  })
  it('still knows the cover after saving', async () => { const back = await again(run(documentFromText('Body'), insertCover('sidebar', { title: 'T1' }))); expect(hasCover(back)).toBe(true); expect(back.childCount).toBe(2) })
})

describe('docx: pictures, shapes, text', () => {
  it('keeps picture effects, crop, rotation and flips', async () => {
    const effects = { brightness: 120, contrast: 80, opacity: 0.6, flipH: true, shadow: { x: 3, y: 3, blur: 8, color: '#000000', opacity: 0.5 }, softEdges: 6, shape: 'ellipse' }
    const doc = run(documentFromText('x'), insertImage({ src: PNG, width: 100, height: 60, ...{ effects, rotation: 30, crop: { top: 10, left: 5, right: 0, bottom: 0 } } }))
    const xml = await (await files(doc)).text('word/document.xml')
    for (const part of ['<a:lum ', '<a:alphaModFix ', '<a:srcRect ', 'flipH="1"', 'prst="ellipse"', '<a:softEdge ', '<a:outerShdw ', 'rot="1800000"']) expect(xml).toContain(part)
    const back = one(await again(doc), 'image').attrs; expect(back).toMatchObject({ rotation: 30, crop: { top: 10, left: 5 } })
    expect(back.effects).toMatchObject({ brightness: 120, contrast: 80, opacity: 0.6, flipH: true, softEdges: 6, shape: 'ellipse', shadow: { blur: 8, color: '#000000' } })
  })
  it('round-trips every shape kind with fill, dash and text', async () => {
    const kinds = Object.keys(SHAPES), doc = run(documentFromText('x'), ...kinds.map(k => insertShape(k, { fill: '#112233', text: SHAPES[k].open ? '' : k })))
    const back = await again(doc), got: string[] = []; back.descendants(n => { if (n.type.name === 'shape') got.push(n.attrs.kind) }); expect(got.sort()).toEqual([...kinds].sort())
  })
  it('keeps WordArt and text effects', async () => {
    const doc = run(documentFromText('glowing'), insertWordArt('gradientDuo', 'Party', 40)), back = one(await again(doc), 'shape').attrs
    expect(back).toMatchObject({ text: 'Party', textStyle: { size: 40, bold: true, gradient: { from: DEFAULT_THEME.colors.accent1, to: DEFAULT_THEME.colors.accent2 } } })
    const text = marked('glowing', 'text_effect', { shadow: true, outline: '#ff0000', glow: '#00ff00' })
    const mark = (d: PMNode) => { let m: unknown; d.descendants(n => { m ??= n.marks.find(x => x.type.name === 'text_effect')?.attrs }); return m }
    expect(mark(await again(text))).toMatchObject({ outline: '#ff0000', glow: '#00ff00', shadow: true })
  })
  it('saves a diagram as SVG with its source, still editable after reopening', async () => {
    const source = diagramSource('cycle', parseOutline('A\nB & C'), DEFAULT_THEME), doc = run(documentFromText('x'), insertImage(diagramImage(source))), f = await files(doc)
    expect(await f.text('word/document.xml')).toContain('svgBlip'); expect(Object.keys(f.zip.files).some(n => /media\/.*\.svg$/.test(n))).toBe(true)
    expect(one(await again(doc), 'image').attrs.source).toEqual(JSON.parse(JSON.stringify(source)))
  })
  it('keeps chart options and embeds a workbook', async () => {
    const options = { grouping: 'stacked', legendPosition: 'right', dataLabels: 'value', xTitle: 'Month', yTitle: 'Sales' }, doc = run(documentFromText('x'), insertChart({ chartType: 'column', legend: true, categories: ['Jan', 'Feb'], series: [{ name: 'North', values: [1, 2.5] }], title: 'Year', options })), f = await files(doc)
    expect(Object.keys(f.zip.files).some(n => /embeddings\/.*\.xlsx$/.test(n))).toBe(true)
    expect(one(await again(doc), 'chart').attrs).toMatchObject({ chartType: 'column', title: 'Year', categories: ['Jan', 'Feb'], series: [{ name: 'North', values: [1, 2.5] }], options: { grouping: 'stacked', legendPosition: 'right', dataLabels: 'value', xTitle: 'Month', yTitle: 'Sales' } })
  })
  it('reserves the turned box of an inline object, not of a floating one', () => {
    expect(effectExtent({ width: 100, height: 50, rotation: 90, wrap: 'inline' })).toMatchObject({ l: 0, t: 25 * 12700, b: 25 * 12700 })
    expect(effectExtent({ width: 100, height: 50, rotation: 90, wrap: 'front', position: {} })).toEqual({ l: 0, t: 0, r: 0, b: 0 })
  })
})
