import JSZip from 'jszip'
import { XMLParser, XMLValidator } from 'fast-xml-parser'
import type { Node as PMNode } from 'prosemirror-model'
import { exportDocx as serialize } from './export'
import { all, parse, pathTo } from './xml'

// Independent schema-sequence oracle: do not import the production sorting table.
const order: Record<string, string[]> = Object.fromEntries(Object.entries({
  pPr: 'pStyle keepNext keepLines pageBreakBefore framePr widowControl numPr suppressLineNumbers pBdr shd tabs suppressAutoHyphens kinsoku wordWrap overflowPunct topLinePunct autoSpaceDE autoSpaceDN bidi adjustRightInd snapToGrid spacing ind contextualSpacing mirrorIndents suppressOverlap jc textDirection textAlignment textboxTightWrap outlineLvl divId cnfStyle rPr sectPr pPrChange',
  rPr: 'rStyle rFonts b bCs i iCs caps smallCaps strike dstrike outline shadow emboss imprint noProof snapToGrid vanish webHidden color spacing w kern position sz szCs highlight u effect bdr shd fitText vertAlign rtl cs em lang eastAsianLayout specVanish oMath ins del moveFrom moveTo rPrChange',
  sectPr: 'headerReference footerReference footnotePr endnotePr type pgSz pgMar paperSrc pgBorders lnNumType pgNumType cols formProt vAlign noEndnote titlePg textDirection bidi rtlGutter docGrid printerSettings sectPrChange',
  tblPr: 'tblStyle tblpPr tblOverlap bidiVisual tblStyleRowBandSize tblStyleColBandSize tblW jc tblCellSpacing tblInd tblBorders shd tblLayout tblCellMar tblLook tblCaption tblDescription tblPrChange',
  tcPr: 'cnfStyle tcW gridSpan hMerge vMerge tcBorders shd noWrap tcMar textDirection tcFitText vAlign hideMark headers cellIns cellDel cellMerge tcPrChange',
  trPr: 'cnfStyle divId gridBefore gridAfter wBefore wAfter cantSplit trHeight tblHeader tblCellSpacing jc hidden ins del trPrChange'
}).map(([k, v]) => ['w:' + k, v.split(' ').map(n => 'w:' + n)]))
const required: Record<string, string[]> = {
  Relationship: ['Id', 'Type', 'Target'],
  'w:bookmarkStart': ['w:id', 'w:name'], 'w:bookmarkEnd': ['w:id'],
  'w:ins': ['w:id', 'w:author'], 'w:del': ['w:id', 'w:author'], 'w:rPrChange': ['w:id', 'w:author'], 'w:pPrChange': ['w:id', 'w:author'],
  'wp:docPr': ['id', 'name'], 'wp:extent': ['cx', 'cy'], 'wp:positionH': ['relativeFrom'], 'wp:positionV': ['relativeFrom'],
  'wp:anchor': ['simplePos', 'relativeHeight', 'behindDoc', 'locked', 'layoutInCell', 'allowOverlap'],
  'c:externalData': ['r:id'], 'w:headerReference': ['w:type', 'r:id'], 'w:footerReference': ['w:type', 'r:id']
}
export function assertXmlStructure(source: string, path = 'XML'): void {
  const valid = XMLValidator.validate(source)
  if (valid !== true) throw new Error(`${path}: ${JSON.stringify(valid)}`)
  const nodes = new XMLParser({ preserveOrder: true, ignoreAttributes: false, attributeNamePrefix: '', trimValues: false, parseTagValue: false }).parse(source)
  const visit = (items: Record<string, any>[]) => {
    for (const item of items) {
      const name = Object.keys(item).find(n => n !== ':@')!, children = item[name]
      if (!Array.isArray(children)) continue
      for (const attr of required[name] ?? []) if (item[':@']?.[attr] == null) throw new Error(`${path}: ${name} missing ${attr}`)
      if (['w:ins', 'w:del', 'w:rPrChange', 'w:pPrChange'].includes(name) && !/^[0-9]+$/.test(String(item[':@']?.['w:id']))) throw new Error(`${path}: invalid revision id`)
      const sequence = order[name]
      if (sequence) {
        let last = -1
        for (const c of children) {
          const key = Object.keys(c).find(n => n !== ':@')!
          if (key === '#text' || !key.startsWith('w:')) continue
          const rank = sequence.indexOf(key)
          if (rank < 0 || rank < last) throw new Error(`${path}: ${key} out of order in ${name}`)
          last = rank
        }
      }
      if (name === 'wp:anchor' || name === 'wp:inline') {
        const names = children.map((c: Record<string, any>) => Object.keys(c).find(n => n !== ':@')!).filter((n: string) => !n.startsWith('#'))
        const expected = name === 'wp:anchor' ? ['wp:simplePos', 'wp:positionH', 'wp:positionV', 'wp:extent', 'wp:effectExtent', 'wrap', 'wp:docPr', 'wp:cNvGraphicFramePr', 'a:graphic'] : ['wp:extent', 'wp:effectExtent', 'wp:docPr', 'wp:cNvGraphicFramePr', 'a:graphic']
        const mapped = names.map((n: string) => /^wp:wrap/.test(n) ? 'wrap' : n)
        if (mapped.join() !== expected.join()) throw new Error(`${path}: invalid ${name} child sequence: ${names}`)
      }
      visit(children)
    }
  }
  visit(nodes)
}
export async function assertPackage(bytes: Uint8Array): Promise<JSZip> {
  const zip = await JSZip.loadAsync(bytes), trees = new Map<string, string>()
  for (const [path, f] of Object.entries(zip.files)) if (!f.dir && /\.(xml|rels)$/.test(path)) { const source = await f.async('string'); assertXmlStructure(source, path); trees.set(path, source) }
  const relsByPart = new Map<string, Set<string>>()
  for (const [path, source] of trees) if (path.endsWith('.rels')) {
    const part = path === '_rels/.rels' ? '' : path.replace('/_rels/', '/').replace(/\.rels$/, ''), ids = new Set<string>()
    for (const r of all(parse(source), 'Relationship')) {
      if (ids.has(r.attrs.Id)) throw new Error(`${path}: duplicate relationship ${r.attrs.Id}`)
      ids.add(r.attrs.Id)
      if (r.attrs.TargetMode !== 'External' && !zip.file(pathTo(part, r.attrs.Target))) throw new Error(`${path}: missing target ${r.attrs.Target}`)
    }
    relsByPart.set(part, ids)
  }
  for (const [path, source] of trees) if (!path.endsWith('.rels')) for (const m of source.matchAll(/\br:(?:id|embed|link)="([^"]+)"/g)) if (!relsByPart.get(path)?.has(m[1])) throw new Error(`${path}: dangling relationship ${m[1]}`)
  const types = parse(trees.get('[Content_Types].xml') ?? ''), defaults = new Set(all(types, 'Default').map(d => d.attrs.Extension)), overrides = new Set(all(types, 'Override').map(d => d.attrs.PartName))
  for (const [path, f] of Object.entries(zip.files)) if (!f.dir && path !== '[Content_Types].xml' && !overrides.has('/' + path) && !defaults.has(path.split('.').at(-1)!)) throw new Error(`No content type for ${path}`)
  for (const [path, f] of Object.entries(zip.files)) if (path.endsWith('.xlsx')) await assertPackage(await f.async('uint8array'))
  return zip
}
/** All DOCX exports in the fidelity suites pass the same package/sequence checks. */
export async function exportDocx(doc: PMNode): Promise<Uint8Array> { const bytes = await serialize(doc); await assertPackage(bytes); return bytes }
