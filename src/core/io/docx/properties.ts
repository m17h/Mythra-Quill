import type { X } from './xml'
import { child, kids, val, on, tag, w } from './xml'
import { defaultStyleSheet, type StyleSheet, type RunProps } from '../../model/styles'
export type Props = Record<string, any>
const color = (s: string | undefined) => s && s !== 'auto' && s !== 'none' ? (s.startsWith('#') ? s : '#' + s) : undefined
export const rgb = (s: string) => s?.replace(/^#/, '')
const builtins = new Map(defaultStyleSheet().styles.flatMap(s => [[s.id.toLowerCase(), s.id], [s.name.replace(/[\s_-]/g, '').toLowerCase(), s.id]] as [string, string][]))
export const styleId = (s = 'Normal'): string => {
  const key = s.replace(/[\s_-]/g, '').toLowerCase()
  return builtins.get(key) ?? (/^toc\d$/.test(key) ? key.toUpperCase() : s)
}
export function readBorders(x?: X): Props | undefined {
  if (!x) return undefined
  return Object.fromEntries(x.children.map(e => [e.name, { style: e.attrs.val ?? 'single', width: Number(e.attrs.sz ?? 4) / 8, color: color(e.attrs.color) ?? '#000000', ...(e.attrs.space ? { space: Number(e.attrs.space) } : {}) }]))
}
export function writeBorders(name: string, b?: Props): string { return b ? tag(`w:${name}`, {}, Object.entries(b).map(([k, e]) => tag(`w:${k}`, { 'w:val': e.style, 'w:sz': Math.round(e.width * 8), 'w:color': rgb(e.color), 'w:space': e.space })).join('')) : '' }
export function readRun(x?: X): Props {
  const p: Props = {}
  for (const [k, n] of Object.entries({ bold: 'b', italic: 'i', strike: 'strike', doubleStrike: 'dstrike', caps: 'caps', smallCaps: 'smallCaps', hidden: 'vanish' })) if (child(x, n)) p[k] = on(child(x, n))
  const font = child(x, 'rFonts'); if (font) p.fontFamily = font.attrs.ascii ?? font.attrs.hAnsi ?? font.attrs.eastAsia
  if (val(x, 'sz')) p.fontSize = Number(val(x, 'sz')) / 2
  if (child(x, 'u')) { const u = val(x, 'u') ?? 'single'; p.underline = ['0', 'false', 'off', 'none'].includes(u) ? 'none' : u }
  if (val(x, 'color')) p.color = color(val(x, 'color'))
  if (val(x, 'highlight')) p.highlight = highlightColors[val(x, 'highlight')!] ?? color(val(x, 'highlight'))
  if (child(x, 'shd')?.attrs.fill) p.highlight = color(child(x, 'shd')!.attrs.fill)
  if (val(x, 'vertAlign')) p.vertAlign = val(x, 'vertAlign')
  if (val(x, 'spacing')) p.charSpacing = Number(val(x, 'spacing')) / 20
  return p
}
export const highlightColors: Record<string, string> = { yellow: '#ffff00', green: '#00ff00', cyan: '#00ffff', magenta: '#ff00ff', blue: '#0000ff', red: '#ff0000', darkBlue: '#000080', darkCyan: '#008080', darkGreen: '#008000', darkMagenta: '#800080', darkRed: '#800000', darkYellow: '#808000', darkGray: '#808080', lightGray: '#c0c0c0', black: '#000000', white: '#ffffff' }
export function writeRun(p: RunProps | Props): string {
  let out = ''
  for (const [k, n] of Object.entries({ bold: 'b', italic: 'i', strike: 'strike', doubleStrike: 'dstrike', caps: 'caps', smallCaps: 'smallCaps', hidden: 'vanish' })) if ((p as Props)[k] != null) out += w(n, (p as Props)[k] ? 1 : 0)
  if (p.fontFamily) out += tag('w:rFonts', { 'w:ascii': p.fontFamily, 'w:hAnsi': p.fontFamily, 'w:eastAsia': p.fontFamily })
  if (p.fontSize != null) out += w('sz', Math.round(p.fontSize * 2))
  if (p.underline) out += w('u', p.underline)
  if (p.color) out += w('color', rgb(p.color))
  if (p.highlight) { const name = Object.keys(highlightColors).find(k => highlightColors[k].toLowerCase() === p.highlight!.toLowerCase()); out += name ? w('highlight', name) : tag('w:shd', { 'w:val': 'clear', 'w:fill': rgb(p.highlight) }) }
  if (p.vertAlign) out += w('vertAlign', p.vertAlign)
  if (p.charSpacing != null) out += w('spacing', Math.round(p.charSpacing * 20))
  return out
}
export function readPara(x?: X): Props {
  const p: Props = {}, ind = child(x, 'ind')?.attrs, spacing = child(x, 'spacing')?.attrs
  if (val(x, 'pStyle')) p.styleId = styleId(val(x, 'pStyle'))
  if (val(x, 'jc')) p.align = ({ both: 'justify', start: 'left', end: 'right' } as Props)[val(x, 'jc')!] ?? val(x, 'jc')
  if (ind) { if (ind.left ?? ind.start) p.indentLeft = Number(ind.left ?? ind.start) / 20; if (ind.right ?? ind.end) p.indentRight = Number(ind.right ?? ind.end) / 20; if (ind.firstLine || ind.hanging) p.indentFirstLine = ind.hanging ? -Number(ind.hanging) / 20 : Number(ind.firstLine) / 20 }
  if (spacing) { if (spacing.before) p.spaceBefore = Number(spacing.before) / 20; if (spacing.after) p.spaceAfter = Number(spacing.after) / 20; if (spacing.line) { p.lineRule = spacing.lineRule ?? 'auto'; p.lineSpacing = Number(spacing.line) / (p.lineRule === 'auto' ? 240 : 20) } }
  for (const k of ['keepNext', 'keepLines', 'pageBreakBefore', 'widowControl', 'contextualSpacing', 'suppressLineNumbers']) if (child(x, k)) p[k] = on(child(x, k))
  if (val(x, 'outlineLvl')) p.outlineLevel = Number(val(x, 'outlineLvl'))
  const num = child(x, 'numPr'); if (val(num, 'numId') && val(num, 'numId') !== '0') { p.numId = val(num, 'numId'); p.numLevel = Number(val(num, 'ilvl') ?? 0) }
  if (child(x, 'tabs')) p.tabs = kids(child(x, 'tabs'), 'tab').map(t => ({ pos: Number(t.attrs.pos ?? 0) / 20, align: t.attrs.val ?? 'left', leader: t.attrs.leader ?? 'none' }))
  if (child(x, 'shd')) p.shading = color(child(x, 'shd')!.attrs.fill)
  if (child(x, 'pBdr')) p.borders = readBorders(child(x, 'pBdr'))
  if (child(x, 'bidi')) p.direction = on(child(x, 'bidi')) ? 'rtl' : 'ltr'
  const frame = child(x, 'framePr'); if (frame?.attrs.dropCap) p.dropCap = { type: frame.attrs.dropCap, lines: Number(frame.attrs.lines ?? 3) }
  const mark = child(child(x, 'rPr'), 'ins') ?? child(child(x, 'rPr'), 'del')
  if (mark) p.markRevision = { ...readRevision(mark), type: mark.name === 'ins' ? 'insert' : 'delete' }
  const change = child(x, 'pPrChange')
  if (change) p.propRevision = { ...readRevision(change), before: readPara(child(change, 'pPr')) }
  return p
}
export const readRevision = (x: X): Props => ({ id: x.attrs.id ?? '', author: x.attrs.author ?? '', date: x.attrs.date ?? '' })
export function revisionAttrs(p: Props): Props {
  let hash = 0; for (const c of String(p.id ?? '')) hash = (hash * 31 + c.charCodeAt(0)) >>> 0
  return { 'w:id': /^[0-9]+$/.test(String(p.id)) ? p.id : hash % 2147483647, 'w:author': p.author ?? '', 'w:date': p.date || undefined }
}
export function writePara(p: Props, nums: Map<string, number> = new Map()): string {
  let out = p.styleId ? w('pStyle', p.styleId) : ''
  if (p.align) out += w('jc', p.align === 'justify' ? 'both' : p.align)
  const ind: Props = {}; for (const [k, n] of [['indentLeft', 'left'], ['indentRight', 'right']]) if (p[k] != null) ind[`w:${n}`] = Math.round(p[k] * 20)
  if (p.indentFirstLine != null) ind[p.indentFirstLine < 0 ? 'w:hanging' : 'w:firstLine'] = Math.round(Math.abs(p.indentFirstLine) * 20)
  if (Object.keys(ind).length) out += tag('w:ind', ind)
  const sp: Props = {}; if (p.spaceBefore != null) sp['w:before'] = Math.round(p.spaceBefore * 20); if (p.spaceAfter != null) sp['w:after'] = Math.round(p.spaceAfter * 20)
  if (p.lineSpacing != null) { sp['w:line'] = Math.round(p.lineSpacing * ((p.lineRule ?? 'auto') === 'auto' ? 240 : 20)); sp['w:lineRule'] = p.lineRule ?? 'auto' }
  if (Object.keys(sp).length) out += tag('w:spacing', sp)
  for (const k of ['keepNext', 'keepLines', 'pageBreakBefore', 'widowControl', 'contextualSpacing', 'suppressLineNumbers']) if (p[k] != null) out += w(k, p[k] ? 1 : 0)
  if (p.outlineLevel != null) out += w('outlineLvl', p.outlineLevel)
  if (p.numId) out += tag('w:numPr', {}, w('ilvl', p.numLevel ?? 0) + w('numId', nums.get(p.numId) ?? (Number(p.numId) || 1)))
  if (p.tabs) out += tag('w:tabs', {}, p.tabs.map((t: Props) => tag('w:tab', { 'w:val': t.align, 'w:pos': Math.round(t.pos * 20), 'w:leader': t.leader })).join(''))
  if (p.shading) out += tag('w:shd', { 'w:val': 'clear', 'w:fill': rgb(p.shading) })
  out += writeBorders('pBdr', p.borders)
  if (p.direction) out += w('bidi', p.direction === 'rtl' ? 1 : 0)
  if (p.dropCap) out += tag('w:framePr', { 'w:dropCap': p.dropCap.type, 'w:lines': p.dropCap.lines })
  if (p.markRevision) out += tag('w:rPr', {}, tag(p.markRevision.type === 'delete' ? 'w:del' : 'w:ins', revisionAttrs(p.markRevision)))
  if (p.propRevision) out += tag('w:pPrChange', revisionAttrs(p.propRevision), tag('w:pPr', {}, writePara({ ...p.propRevision.before, propRevision: null, markRevision: null }, nums)))
  return out
}
export function readStyles(root?: X): StyleSheet {
  const sheet = defaultStyleSheet(); if (!root) return sheet
  const defaults = child(root, 'docDefaults')
  // Word's own defaults apply where the file states none (10 pt Times New Roman, no spacing).
  sheet.defaults = { run: { fontFamily: 'Times New Roman', fontSize: 10, color: '#000000', ...readRun(child(child(defaults, 'rPrDefault'), 'rPr')) }, para: { align: 'left', spaceBefore: 0, spaceAfter: 0, lineSpacing: 1, lineRule: 'auto', widowControl: true, ...readPara(child(child(defaults, 'pPrDefault'), 'pPr')) } }
  for (const s of kids(root, 'style')) {
    const id = styleId(s.attrs.styleId), t = child(s, 'tblPr'), cell = child(s, 'tcPr'), cond = kids(s, 'tblStylePr')
    const def: any = { id, name: val(s, 'name') ?? id, type: s.attrs.type ?? 'paragraph', basedOn: val(s, 'basedOn') ? styleId(val(s, 'basedOn')) : undefined, next: val(s, 'next') ? styleId(val(s, 'next')) : undefined, run: readRun(child(s, 'rPr')), para: readPara(child(s, 'pPr')), quick: on(child(s, 'qFormat')), hidden: on(child(s, 'hidden')), priority: Number(val(s, 'uiPriority') ?? 99), builtin: s.attrs.customStyle !== '1' && (builtins.has(id.toLowerCase()) || /^TOC[1-9]$/.test(id)) }
    if (def.type === 'table') { def.table = { borders: readBorders(child(t, 'tblBorders')), fill: color(child(cell, 'shd')?.attrs.fill) }; if (child(t, 'tblCellMar')) def.table.cellMargins = Object.fromEntries(child(t, 'tblCellMar')!.children.map(c => [c.name, Number(c.attrs.w ?? 0) / 20])); for (const c of cond) { const fill = color(child(child(c, 'tcPr'), 'shd')?.attrs.fill), r = readRun(child(c, 'rPr')); if (c.attrs.type === 'firstRow') Object.assign(def.table, { headerFill: fill, headerBold: r.bold, headerColor: r.color }); if (c.attrs.type === 'band1Horz') def.table.bandFill = fill; if (c.attrs.type === 'firstCol') def.table.firstColBold = r.bold } }
    const index = sheet.styles.findIndex(x => x.id === id); if (index >= 0) sheet.styles[index] = def; else sheet.styles.push(def)
  }
  return sheet
}



