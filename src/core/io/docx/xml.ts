import { XMLParser, XMLBuilder } from 'fast-xml-parser'
export interface X { name: string; attrs: Record<string, string>; children: X[]; text: string }
const local = (s: string) => s.split(':').at(-1)!
/** The XML parser leaves &#8217; as it is; XML markup characters stay escaped. */
const numericReferences = (xml: string): string => !xml.includes('&#') ? xml : xml.replace(/&#(?:x([\da-f]{1,6})|(\d{1,7}));/gi, (_, hex, dec) => { const code = hex ? parseInt(hex, 16) : Number(dec); return code > 0x10ffff || code === 0 ? '' : NAMED[code] ?? String.fromCodePoint(code) })
const NAMED: Record<number, string> = { 34: '&quot;', 38: '&amp;', 39: '&apos;', 60: '&lt;', 62: '&gt;' }
export function parse(xml: string): X {
  // Do not expand document-defined entities (OOXML does not require a DTD).
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('DTD is not allowed in document XML')
  const parser = new XMLParser({ preserveOrder: true, ignoreAttributes: false, attributeNamePrefix: '', trimValues: false, parseTagValue: false, maxNestedTags: 4000 })
  const convert = (items: Record<string, any>[]): X[] => items.flatMap(item => {
    const key = Object.keys(item).find(k => k !== ':@')!
    if (key === '#text' || key === '#cdata') return [{ name: '#text', attrs: {}, children: [], text: String(item[key]) }]
    if (!key || key.startsWith('?') || key.startsWith('#')) return []
    return [{ name: local(key), attrs: Object.fromEntries(Object.entries(item[':@'] ?? {}).map(([k, v]) => [local(k), String(v)])), children: convert(item[key] ?? []), text: '' }]
  })
  return { name: 'root', attrs: {}, children: convert(parser.parse(numericReferences(xml))), text: '' }
}
export const kids = (x: X | undefined, name: string): X[] => x?.children.filter(c => c.name === name) ?? []
export const child = (x: X | undefined, name: string): X | undefined => kids(x, name)[0]
export const val = (x: X | undefined, name: string): string | undefined => child(x, name)?.attrs.val
export const all = (x: X | undefined, name: string): X[] => x ? [...(x.name === name ? [x] : []), ...x.children.flatMap(c => all(c, name))] : []
export const txt = (x: X | undefined): string => x ? x.text + x.children.map(txt).join('') : ''
export const on = (x: X | undefined): boolean => !!x && !['0', 'false', 'off'].includes(x.attrs.val)
export const esc = (s: unknown): string => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
export const tag = (name: string, attrs: Record<string, unknown> = {}, body = ''): string => `<${name}${Object.entries(attrs).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => ` ${k}="${esc(v)}"`).join('')}${body ? `>${body}</${name}>` : '/>'}`
export const w = (name: string, value?: unknown): string => tag(`w:${name}`, { 'w:val': value })
export const xml = (body: string): string => '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + body
export const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" mc:Ignorable="w14"'
export const wrap = (name: string, body: string): string => xml(`<w:${name} ${NS}>${body}</w:${name}>`)
/** Normalize the property-container sequences required by WordprocessingML's XSD. */
export function orderedXml(source: string): string {
  const orders: Record<string, string[]> = Object.fromEntries(Object.entries({
    pPr: 'pStyle keepNext keepLines pageBreakBefore framePr widowControl numPr suppressLineNumbers pBdr shd tabs suppressAutoHyphens kinsoku wordWrap overflowPunct topLinePunct autoSpaceDE autoSpaceDN bidi adjustRightInd snapToGrid spacing ind contextualSpacing mirrorIndents suppressOverlap jc textDirection textAlignment textboxTightWrap outlineLvl divId cnfStyle rPr sectPr pPrChange',
    rPr: 'rStyle rFonts b bCs i iCs caps smallCaps strike dstrike outline shadow emboss imprint noProof snapToGrid vanish webHidden color spacing w kern position sz szCs highlight u effect bdr shd fitText vertAlign rtl cs em lang eastAsianLayout specVanish oMath ins del moveFrom moveTo w14:glow w14:shadow w14:reflection w14:textOutline w14:textFill rPrChange',
    style: 'name aliases basedOn next link autoRedefine hidden uiPriority semiHidden unhideWhenUsed qFormat locked personal personalCompose personalReply rsid pPr rPr tblPr trPr tcPr tblStylePr',
    tblPr: 'tblStyle tblpPr tblOverlap bidiVisual tblStyleRowBandSize tblStyleColBandSize tblW jc tblCellSpacing tblInd tblBorders shd tblLayout tblCellMar tblLook tblCaption tblDescription tblPrChange',
    tcPr: 'cnfStyle tcW gridSpan hMerge vMerge tcBorders shd noWrap tcMar textDirection tcFitText vAlign hideMark headers cellIns cellDel cellMerge tcPrChange',
    trPr: 'cnfStyle divId gridBefore gridAfter wBefore wAfter cantSplit trHeight tblHeader tblCellSpacing jc hidden ins del trPrChange',
    sectPr: 'headerReference footerReference footnotePr endnotePr type pgSz pgMar paperSrc pgBorders lnNumType pgNumType cols formProt vAlign noEndnote titlePg textDirection bidi rtlGutter docGrid printerSettings sectPrChange',
    lvl: 'start numFmt lvlRestart pStyle isLgl suff lvlText lvlPicBulletId legacy lvlJc pPr rPr',
    settings: 'writeProtection view zoom removePersonalInformation removeDateAndTime displayBackgroundShape printPostScriptOverText printFractionalCharacterWidth printFormsData embedTrueTypeFonts embedSystemFonts saveSubsetFonts saveFormsData mirrorMargins alignBordersAndEdges bordersDoNotSurroundHeader bordersDoNotSurroundFooter gutterAtTop hideSpellingErrors hideGrammaticalErrors activeWritingStyle proofState formsDesign attachedTemplate linkStyles stylePaneFormatFilter stylePaneSortMethod documentType mailMerge revisionView trackRevisions doNotTrackMoves doNotTrackFormatting documentProtection autoFormatOverride styleLockTheme styleLockQFSet defaultTabStop autoHyphenation consecutiveHyphenLimit hyphenationZone doNotHyphenateCaps showEnvelope summaryLength clickAndTypeStyle defaultTableStyle evenAndOddHeaders bookFoldRevPrinting bookFoldPrinting bookFoldPrintingSheets drawingGridHorizontalSpacing drawingGridVerticalSpacing displayHorizontalDrawingGridEvery displayVerticalDrawingGridEvery doNotUseMarginsForDrawingGrid drawingGridHorizontalOrigin drawingGridVerticalOrigin doNotShadeFormData noPunctuationKerning characterSpacingControl printTwoOnOne strictFirstAndLastChars noLineBreaksAfter noLineBreaksBefore savePreviewPicture doNotValidateAgainstSchema saveInvalidXml doNotDemarcateInvalidXml saveXmlDataOnly useXSLTWhenSaving saveThroughXslt showXMLTags alwaysMergeEmptyNamespace updateFields hdrShapeDefaults footnotePr endnotePr compat docVars rsids mathPr attachedSchema themeFontLang clrSchemeMapping doNotIncludeSubdocsInStats doNotAutoCompressPictures forceUpgrade captions readModeInkLock smartTagType schemaLibrary shapeDefaults doNotEmbedSmartTags decimalSymbol listSeparator',
    pBdr: 'top left bottom right between bar', tblBorders: 'top left bottom right insideH insideV', tcBorders: 'top left bottom right insideH insideV', pgBorders: 'top left bottom right',
    tblCellMar: 'top left bottom right', tcMar: 'top left bottom right'
  }).map(([name, list]) => [name, list.split(' ')]))
  const options = { preserveOrder: true, ignoreAttributes: false, attributeNamePrefix: '', trimValues: false, parseTagValue: false, maxNestedTags: 4000 }
  const nodes = new XMLParser(options).parse(source) as Record<string, any>[]
  const visit = (items: Record<string, any>[]) => { for (const item of items) for (const [name, children] of Object.entries(item)) if (Array.isArray(children)) { visit(children); const order = orders[local(name)]; if (order) children.sort((a, b) => { const rank = (x: Record<string, any>) => { const key = Object.keys(x).find(k => k !== ':@') ?? '', i = key.startsWith('w14:') ? order.indexOf(key) : order.indexOf(local(key)); return i < 0 ? order.length : i }; return rank(a) - rank(b) }) } }
  visit(nodes)
  return new XMLBuilder({ ...options, suppressEmptyNode: true }).build(nodes)
}
export const pathTo = (part: string, target: string): string => {
  const p = target.startsWith('/') ? [] : part.split('/').slice(0, -1)
  for (const s of target.split('/')) { if (s === '..') p.pop(); else if (s && s !== '.') p.push(s) }
  return p.join('/')
}
