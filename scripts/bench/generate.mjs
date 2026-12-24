/**
 * Deterministic benchmark documents: raw OOXML (independent of the app's own exporter), the same bytes'
 * worth of content on every run. Mixes headings, body text with direct formatting, numbered and bulleted
 * lists, tables with a repeating header row, pictures, footnotes, comments and tab-aligned lines.
 */
import JSZip from 'jszip'
import { deflateSync, crc32 } from 'node:zlib'

const WORDS = 'the of and to in is that for it as was with be by on not he his but at are this have from or had an they which one you were all her she there would their we him been has when who will no more if out so up said what its about than into them can only other time new some could these two may first then do any like my now over such our man me even most made after also did many off before must well back through years where much your way down should because long each just state those people too mr how little good world make very year still see own work men day get here old between both life being under three never know same last another while us might great go come since against right came take used himself few house american use place during without again home around small however found mrs part school thought went say general once upon war every left got united number course until always away public something fact water less though put think almost head enough took far yet better display modern area'.split(' ')

/** mulberry32: a tiny seeded generator, so every document is reproducible. */
function rng(seed) {
  let a = seed >>> 0
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}

function png(width, height, rgb) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body) >>> 0, body.length + 4)
    return out
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 2
  const raw = Buffer.alloc((width * 3 + 1) * height)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const o = y * (width * 3 + 1) + 1 + x * 3
    raw[o] = (rgb[0] + x) & 255; raw[o + 1] = (rgb[1] + y) & 255; raw[o + 2] = rgb[2]
  }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"'
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'

/** Build a document of roughly `pages` Letter pages. Returns the .docx bytes. */
export async function generateDocx(pages) {
  const rand = rng(1000 + pages)
  const int = (a, b) => a + Math.floor(rand() * (b - a + 1))
  const words = n => Array.from({ length: n }, () => WORDS[Math.floor(rand() * WORDS.length)]).join(' ')
  const sentence = () => { const s = words(int(8, 18)); return s[0].toUpperCase() + s.slice(1) + '.' }
  const run = (text, rpr = '') => `<w:r>${rpr ? `<w:rPr>${rpr}</w:rPr>` : ''}<w:t xml:space="preserve">${text}</w:t></w:r>`
  const p = (inner, ppr = '') => `<w:p>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ''}${inner}</w:p>`

  const body = [], notes = [], comments = []
  let images = 0, chapter = 0, orderedLists = 0
  const noteRef = () => { const id = notes.length + 1; notes.push(`<w:footnote w:id="${id}">${p(`<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteRef/></w:r>${run(' ' + sentence())}`)}</w:footnote>`); return `<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteReference w:id="${id}"/></w:r>` }
  const commented = text => { const id = comments.length; comments.push(`<w:comment w:id="${id}" w:author="Reviewer" w:date="2026-01-01T00:00:00Z" w:initials="R">${p(run(sentence()))}</w:comment>`); return `<w:commentRangeStart w:id="${id}"/>${run(text)}<w:commentRangeEnd w:id="${id}"/><w:r><w:commentReference w:id="${id}"/></w:r>` }
  const paragraph = (withNote, withComment) => {
    const parts = []
    const n = int(4, 8)
    for (let i = 0; i < n; i++) {
      const roll = rand()
      parts.push(run(sentence() + ' ', roll < 0.12 ? '<w:b/>' : roll < 0.22 ? '<w:i/>' : roll < 0.26 ? '<w:color w:val="C00000"/>' : ''))
      if (withComment && i === 1) parts.push(commented(words(4)), run(' '))
      if (withNote && i === 2) parts.push(noteRef(), run(' '))
    }
    return p(parts.join(''), rand() < 0.2 ? '<w:jc w:val="both"/>' : '')
  }
  const list = numId => { for (let i = 0, n = int(4, 7); i < n; i++) body.push(p(run(sentence()), `<w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="${i > 1 && i < 4 ? 1 : 0}"/><w:numId w:val="${numId}"/></w:numPr>`)) }
  const table = () => {
    const rows = int(5, 12)
    const cell = text => `<w:tc><w:tcPr><w:tcW w:w="2340" w:type="dxa"/></w:tcPr>${p(run(text))}</w:tc>`
    const row = (cells, header) => `<w:tr>${header ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}${cells.map(cell).join('')}</w:tr>`
    body.push(`<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="9360" w:type="dxa"/><w:tblLook w:firstRow="1"/></w:tblPr><w:tblGrid>${'<w:gridCol w:w="2340"/>'.repeat(4)}</w:tblGrid>${row(['Item', 'Owner', 'Status', 'Notes'], true)}${Array.from({ length: rows }, () => row([words(2), words(2), words(1), words(int(3, 12))], false)).join('')}</w:tbl>`, p(''))
  }
  const image = () => {
    const i = images++ % 3
    body.push(p(`<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="2743200" cy="1371600"/><wp:docPr id="${images}" name="Picture ${images}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${images}" name="image${i + 1}.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdImg${i + 1}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="2743200" cy="1371600"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`, '<w:jc w:val="center"/>'))
  }
  const tabs = () => { for (let i = 0; i < 3; i++) body.push(p(`${run(words(2))}<w:r><w:tab/></w:r>${run(words(2))}<w:r><w:tab/></w:r>${run(String(int(10, 999)))}`, '<w:tabs><w:tab w:val="left" w:pos="2880"/><w:tab w:val="right" w:leader="dot" w:pos="9000"/></w:tabs>')) }

  // One chapter fills about CHAPTER_PAGES pages with the fonts and margins below.
  const CHAPTER_PAGES = 4
  for (let c = 0; c < Math.max(1, Math.round(pages / CHAPTER_PAGES)); c++) {
    chapter++
    body.push(p(run(`Chapter ${chapter}: ${words(4)}`), '<w:pStyle w:val="Heading1"/>'))
    for (let s = 0; s < 3; s++) {
      body.push(p(run(words(int(3, 6))), '<w:pStyle w:val="Heading2"/>'))
      for (let i = 0; i < 4; i++) body.push(paragraph(i === 1, i === 2 && s === 0))
      if (s === 0) { list(2); tabs() }
      if (s === 1) { list(10 + orderedLists++); image() }
      if (s === 2) table()
      for (let i = 0; i < 2; i++) body.push(paragraph(i === 0, false))
    }
  }
  const sect = '<w:sectPr><w:headerReference w:type="default" r:id="rIdHdr"/><w:footerReference w:type="default" r:id="rIdFtr"/><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>'

  const level = (i, fmt, text) => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 * (i + 1)}" w:hanging="360"/></w:pPr></w:lvl>`
  const numbering = `<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${level(0, 'bullet', '•')}${level(1, 'bullet', '◦')}</w:abstractNum>`
    + `<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>${level(0, 'decimal', '%1.')}${level(1, 'lowerLetter', '%2.')}</w:abstractNum>`
    + '<w:num w:numId="2"><w:abstractNumId w:val="0"/></w:num>'
    + Array.from({ length: orderedLists }, (_, i) => `<w:num w:numId="${10 + i}"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>`).join('')
  const style = (id, name, rest, based = 'Normal') => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/>${id === 'Normal' ? '' : `<w:basedOn w:val="${based}"/>`}${rest}</w:style>`
  const styles = `<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>`
    + style('Normal', 'Normal', '')
    + style('Heading1', 'heading 1', '<w:pPr><w:keepNext/><w:spacing w:before="360" w:after="80"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="36"/></w:rPr>')
    + style('Heading2', 'heading 2', '<w:pPr><w:keepNext/><w:spacing w:before="240" w:after="60"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="28"/></w:rPr>')
    + style('ListParagraph', 'List Paragraph', '<w:pPr><w:ind w:left="720"/><w:contextualSpacing/></w:pPr>')
    + '<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4"/><w:left w:val="single" w:sz="4"/><w:bottom w:val="single" w:sz="4"/><w:right w:val="single" w:sz="4"/><w:insideH w:val="single" w:sz="4"/><w:insideV w:val="single" w:sz="4"/></w:tblBorders></w:tblPr></w:style>'

  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
  const WML = 'application/vnd.openxmlformats-officedocument.wordprocessingml'
  const parts = { styles: ['styles', `<w:styles ${NS}>${styles}</w:styles>`], numbering: ['numbering', `<w:numbering ${NS}>${numbering}</w:numbering>`], footnotes: ['footnotes', `<w:footnotes ${NS}><w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote><w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>${notes.join('')}</w:footnotes>`], comments: ['comments', `<w:comments ${NS}>${comments.join('')}</w:comments>`], header1: ['header', `<w:hdr ${NS}>${p(run('Benchmark document'))}</w:hdr>`], footer1: ['footer', `<w:ftr ${NS}>${p(`${run('Page ')}<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>`, '<w:jc w:val="center"/>')}</w:ftr>`] }
  const ids = { header1: 'rIdHdr', footer1: 'rIdFtr' }
  const zip = new JSZip()
  const put = (name, data) => zip.file(name, data, { date: new Date(Date.UTC(2026, 0, 1)) })
  put('[Content_Types].xml', `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="${WML}.document.main+xml"/>${Object.entries(parts).map(([file, [type]]) => `<Override PartName="/word/${file}.xml" ContentType="${WML}.${type}+xml"/>`).join('')}</Types>`)
  put('_rels/.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`)
  put('word/document.xml', `${XML}<w:document ${NS}><w:body>${body.join('')}${sect}</w:body></w:document>`)
  for (const [file, [, xml]] of Object.entries(parts)) put(`word/${file}.xml`, XML + xml)
  put('word/_rels/document.xml.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${Object.entries(parts).map(([file, [type]]) => `<Relationship Id="${ids[file] ?? 'rId_' + file}" Type="${REL}/${type}" Target="${file}.xml"/>`).join('')}${[1, 2, 3].map(i => `<Relationship Id="rIdImg${i}" Type="${REL}/image" Target="media/image${i}.png"/>`).join('')}</Relationships>`)
  ;[[40, 90, 160], [160, 80, 40], [60, 140, 70]].forEach((c, i) => put(`word/media/image${i + 1}.png`, png(320, 160, c)))
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}
