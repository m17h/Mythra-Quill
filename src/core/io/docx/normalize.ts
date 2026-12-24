/**
 * Rewrites the less common WordprocessingML constructs into the plain ones the importer reads, so their text and
 * pictures survive: localized style ids, moves, rows and cells inside wrappers, old merges, ruby, shape groups,
 * drawing canvases, SmartArt, theme colours in shapes, and bookmarks between paragraphs.
 */
import { all, child, kids, txt, val, type X } from './xml'
import { styleId } from './properties'

type Rels = (part: string) => Map<string, { target: string; external: boolean; type: string }>
const el = (name: string, attrs: Record<string, string> = {}, children: X[] = []): X => ({ name, attrs, children, text: '' })
const str = (text: string): X => ({ name: '#text', attrs: {}, children: [], text })
const WRAPPERS = new Set(['customXml', 'smartTag'])
const FILLS = ['noFill', 'solidFill', 'gradFill', 'pattFill', 'blipFill', 'grpFill']

export function normalizeParts(parts: Map<string, X>, rels: Rels): void {
  localizedStyles(parts)
  listNumbers(parts)
  const scheme = all([...parts].find(([p]) => /theme\/theme[^/]*\.xml$/.test(p))?.[1], 'clrScheme')[0]
  const colors = new Map((scheme?.children ?? []).map(c => [c.name, c.children[0]?.attrs.lastClr ?? c.children[0]?.attrs.val ?? '']))
  for (const [path, tree] of parts) {
    if (!/^word\/(?!theme|charts|embeddings|diagrams|_rels|styles|numbering|settings|fontTable|webSettings)[^/]+\.xml$/.test(path) && !/\/document[^/]*\.xml$/.test(path)) continue
    visit(tree, x => resolveColor(x, colors)); visit(tree, shapeStyle) // a shape reads the colours of its parts
    rewrite(tree, path, parts, rels, colors)
  }
}

/** A German or French Word stores the Normal and Heading styles under translated ids; their names stay English. */
function localizedStyles(parts: Map<string, X>): void {
  const sheet = all([...parts].find(([p]) => /(^|\/)styles\.xml$/.test(p))?.[1], 'styles')[0]
  const renamed = new Map<string, string>(), taken = new Set(kids(sheet, 'style').map(s => styleId(s.attrs.styleId)))
  for (const s of kids(sheet, 'style')) {
    const id = s.attrs.styleId, name = val(s, 'name')
    if (!id || !name || s.attrs.customStyle === '1') continue
    const canonical = styleId(name)
    if (canonical !== name && canonical !== styleId(id) && !taken.has(canonical)) { renamed.set(id, canonical); taken.add(canonical) }
  }
  if (!renamed.size) return
  for (const tree of parts.values()) visit(tree, x => {
    if (['pStyle', 'rStyle', 'tblStyle', 'basedOn', 'next', 'link'].includes(x.name) && renamed.has(x.attrs.val)) x.attrs.val = renamed.get(x.attrs.val)!
    if (x.name === 'style' && renamed.has(x.attrs.styleId)) x.attrs.styleId = renamed.get(x.attrs.styleId)!
  })
}
/**
 * Lists that come from a style (numbered headings, List Bullet) become direct list formatting, which is what the
 * model numbers. A direct numId of 0 still switches the style's list off. Lists that share one definition and
 * restart nothing count on together, so they become one list.
 */
function listNumbers(parts: Map<string, X>): void {
  const root = (file: string, name: string) => all([...parts].find(([p]) => p.endsWith(`/${file}.xml`))?.[1], name)[0]
  const numbering = root('numbering', 'numbering')
  if (!numbering) return
  const abstracts = new Map(kids(numbering, 'abstractNum').map(a => [a.attrs.abstractNumId, a]))
  // A definition may only point at a list style; that style's own list holds the levels.
  const numOf = new Map(kids(numbering, 'num').map(n => [n.attrs.numId, n]))
  const styles = new Map(kids(root('styles', 'styles'), 'style').map(s => [s.attrs.styleId, s]))
  for (const a of abstracts.values()) {
    const link = val(a, 'numStyleLink'); if (!link || kids(a, 'lvl').length) continue
    const target = abstracts.get(val(numOf.get(val(child(child(styles.get(link), 'pPr'), 'numPr'), 'numId') ?? ''), 'abstractNumId') ?? '')
    if (target && target !== a) a.children.push(...kids(target, 'lvl'))
  }
  const shared = new Map<string, string>(), first = new Map<string, string>()
  for (const [id, n] of numOf) { const a = val(n, 'abstractNumId'); if (!a || kids(n, 'lvlOverride').length) continue; if (first.has(a)) shared.set(id, first.get(a)!); else first.set(a, id) }
  for (const tree of parts.values()) if (tree !== numbering) visit(tree, x => { if (x.name === 'numId' && shared.has(x.attrs.val)) x.attrs.val = shared.get(x.attrs.val)! })
  const levelOf = (numId: string, style: string) => kids(abstracts.get(val(numOf.get(numId), 'abstractNumId') ?? ''), 'lvl').find(l => val(l, 'pStyle') === style)?.attrs.ilvl
  const cache = new Map<string, { numId: string; ilvl: string; ind?: X } | null>()
  const fromStyle = (id: string) => {
    if (cache.has(id)) return cache.get(id)!
    let numId: string | undefined, ilvl: string | undefined, ind: X | undefined
    const seen = new Set<string>()
    for (let s = styles.get(id); s && !seen.has(s.attrs.styleId); s = styles.get(val(s, 'basedOn') ?? '')) {
      seen.add(s.attrs.styleId)
      const pPr = child(s, 'pPr'), num = child(pPr, 'numPr')
      ind ??= child(pPr, 'ind'); ilvl ??= val(num, 'ilvl'); numId = val(num, 'numId')
      if (numId) break
    }
    const found = numId && numId !== '0' && numOf.has(numId) ? { numId, ilvl: levelOf(numId, id) ?? ilvl ?? '0', ind } : null
    cache.set(id, found); return found
  }
  const normal = [...styles.values()].find(s => s.attrs.type === 'paragraph' && /^(1|true|on)$/.test(s.attrs.default ?? ''))?.attrs.styleId
  for (const [path, tree] of parts) {
    if (/\/(styles|numbering|settings|theme\d*)\.xml$/.test(path)) continue
    for (const p of all(tree, 'p')) {
      let pPr = child(p, 'pPr'); const direct = child(pPr, 'numPr')
      if (val(direct, 'numId')) continue
      const style = val(pPr, 'pStyle') ?? normal, list = style ? fromStyle(style) : null
      if (!list) continue
      if (!pPr) { pPr = el('pPr'); p.children.unshift(pPr) }
      if (direct) pPr.children.splice(pPr.children.indexOf(direct), 1)
      pPr.children.push(el('numPr', {}, [el('ilvl', { val: val(direct, 'ilvl') ?? list.ilvl }), el('numId', { val: list.numId })]))
      if (list.ind) { const own = child(pPr, 'ind'); if (own) own.attrs = { ...list.ind.attrs, ...own.attrs }; else pPr.children.push(el('ind', { ...list.ind.attrs })) }
    }
  }
}
function visit(x: X, f: (x: X) => void): void { f(x); for (const c of x.children) visit(c, f) }

const SCHEME: Record<string, string> = { tx1: 'dk1', bg1: 'lt1', tx2: 'dk2', bg2: 'lt2' }
function resolveColor(x: X, colors: Map<string, string>): void {
  if (x.name !== 'schemeClr') return
  const base = colors.get(SCHEME[x.attrs.val] ?? x.attrs.val)
  if (!base || !/^[\da-f]{6}$/i.test(base)) return
  let rgb = [0, 2, 4].map(i => parseInt(base.slice(i, i + 2), 16) / 255)
  const pct = (name: string) => { const v = val(x, name); return v === undefined ? undefined : Number(v) / 100000 }
  const shade = pct('shade'), tint = pct('tint'), mod = pct('lumMod'), off = pct('lumOff')
  if (shade !== undefined) rgb = rgb.map(v => v * shade)
  if (tint !== undefined) rgb = rgb.map(v => 1 - (1 - v) * tint)
  if (mod !== undefined || off !== undefined) rgb = luminance(rgb, mod ?? 1, off ?? 0)
  x.name = 'srgbClr'; x.attrs = { val: rgb.map(v => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('') }; x.children = []
}
function luminance([r, g, b]: number[], mod: number, off: number): number[] {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min, s = d ? d / (1 - Math.abs(2 * l - 1)) : 0
  const h = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  const light = Math.min(1, Math.max(0, l * mod + off)), c = (1 - Math.abs(2 * light - 1)) * s, y = c * (1 - Math.abs(h % 2 - 1)), m = light - c / 2
  return ([[c, y, 0], [y, c, 0], [0, c, y], [0, y, c], [y, 0, c], [c, 0, y]][Math.floor(h) % 6]).map(v => v + m)
}
/** Shapes without their own fill or outline take them from the shape style. */
function shapeStyle(x: X): void {
  if (x.name !== 'wsp' && x.name !== 'sp') return
  const pr = child(x, 'spPr'), style = child(x, 'style'); if (!pr) return
  const from = (ref: string) => { const r = child(style, ref), color = r && r.attrs.idx !== '0' ? all(r, 'srgbClr')[0] : undefined; return color ? el('solidFill', {}, [el('srgbClr', { val: color.attrs.val })]) : el('noFill') }
  const own = pr.children.find(c => FILLS.includes(c.name))
  if (!own) pr.children.push(from('fillRef'))
  else if (own.name === 'gradFill' || own.name === 'pattFill') { const color = all(own, 'srgbClr')[0]; if (color) pr.children[pr.children.indexOf(own)] = el('solidFill', {}, [el('srgbClr', { val: color.attrs.val })]) }
  let line = child(pr, 'ln'); if (!line) { line = el('ln'); pr.children.push(line) }
  if (!line.children.some(c => FILLS.includes(c.name))) line.children.push(from('lnRef'))
}

function rewrite(x: X, part: string, parts: Map<string, X>, rels: Rels, colors: Map<string, string>): void {
  const out: X[] = []
  const add = (c: X): void => {
    if (WRAPPERS.has(c.name)) { for (const k of c.children) if (k.name !== c.name + 'Pr') add(k); return }
    if ((x.name === 'tbl' || x.name === 'tr') && ['sdt', 'ins', 'del', 'moveFrom', 'moveTo'].includes(c.name)) { for (const k of (child(c, 'sdtContent') ?? c).children) add(k); return }
    // Section breaks inside a content control would be lost with it.
    if (x.name === 'body' && c.name === 'sdt' && all(c, 'sectPr').length) { for (const k of child(c, 'sdtContent')?.children ?? []) add(k); return }
    if (c.name === 'AlternateContent' && ['body', 'tc', 'hdr', 'ftr', 'sdtContent', 'txbxContent'].includes(x.name)) { for (const k of (child(c, 'Choice') ?? child(c, 'Fallback'))?.children ?? []) add(k); return }
    if (c.name === 'moveFrom') c.name = 'del'; else if (c.name === 'moveTo') c.name = 'ins'
    if (c.name === 'ptab') { out.push(el('tab')); return }
    if (c.name === 'pgNum') { out.push(el('fldSimple', { instr: 'PAGE' })); return }
    if (c.name === 'ruby') { // base text, then its reading in brackets
      const reading = txt(child(c, 'rt')).trim()
      out.push(...child(c, 'rubyBase')?.children ?? []); if (reading) out.push(el('t', {}, [str(`（${reading}）`)])); return
    }
    if (c.name === 'drawing') { out.push(...drawings(c, part, parts, rels, colors)); return }
    if (c.name === 'pict' && all(c, 'group').length && !all(c, 'textpath').length) { out.push(...vmlGroup(c)); return }
    out.push(c)
  }
  for (const c of x.children) add(c)
  x.children = out
  if (x.name === 'tr') cells(x)
  if (['body', 'tc', 'hdr', 'ftr', 'footnote', 'endnote', 'sdtContent'].includes(x.name) && x.children.some(c => c.name === 'p' || c.name === 'tbl')) looseMarkers(x)
  for (const c of x.children) rewrite(c, part, parts, rels, colors)
  if (x.name === 'tbl' && !kids(child(x, 'tblGrid'), 'gridCol').some(g => Number(g.attrs.w))) grid(x)
}
/** Word 97 style horizontal merges, and rows that start or end inside the grid. */
function cells(tr: X): void {
  const pr = child(tr, 'trPr'), out: X[] = []
  const props = (tc: X) => { let p = child(tc, 'tcPr'); if (!p) { p = el('tcPr'); tc.children.unshift(p) } return p }
  const span = (tc: X, n: number) => { const p = props(tc); p.children = [...p.children.filter(c => c.name !== 'gridSpan'), el('gridSpan', { val: String(n) })] }
  const spanOf = (tc: X) => Math.max(1, Number(val(child(tc, 'tcPr'), 'gridSpan') ?? 1))
  const filler = (n: number) => { const tc = el('tc', {}, [el('tcPr', {}, [el('tcBorders', {}, ['top', 'left', 'bottom', 'right'].map(s => el(s, { val: 'nil' })))]), el('p')]); span(tc, n); return tc }
  for (const c of tr.children) {
    const merge = c.name === 'tc' ? child(child(c, 'tcPr'), 'hMerge') : undefined, previous = out.findLast(o => o.name === 'tc')
    if (merge && merge.attrs.val !== 'restart' && previous) { span(previous, spanOf(previous) + spanOf(c)); if (txt(c).trim() || all(c, 'drawing').length) previous.children.push(...c.children.filter(k => k.name !== 'tcPr')) } else out.push(c)
  }
  const before = Number(val(pr, 'gridBefore') ?? 0), after = Number(val(pr, 'gridAfter') ?? 0)
  if (before) out.splice(out.findIndex(c => c.name === 'tc'), 0, filler(before))
  if (after) out.push(filler(after))
  tr.children = out
}
function grid(tbl: X): void {
  const widths = kids(tbl, 'tr').map(tr => kids(tr, 'tc').flatMap(tc => { const pr = child(tc, 'tcPr'), n = Math.max(1, Number(val(pr, 'gridSpan') ?? 1)), w = child(pr, 'tcW'); return Array.from({ length: n }, () => w?.attrs.type === 'dxa' ? Number(w.attrs.w) / n : 0) }))
  const best = widths.sort((a, b) => b.length - a.length || b.filter(Boolean).length - a.filter(Boolean).length)[0]
  if (!best?.length || !best.every(Boolean)) return
  tbl.children = tbl.children.filter(c => c.name !== 'tblGrid')
  const at = tbl.children.findIndex(c => c.name === 'tr'); tbl.children.splice(at, 0, el('tblGrid', {}, best.map(w => el('gridCol', { w: String(w) }))))
}
/** Bookmark and comment ends that sit between paragraphs move into the nearest paragraph. */
function looseMarkers(x: X): void {
  const MARKERS = ['bookmarkStart', 'bookmarkEnd', 'commentRangeStart', 'commentRangeEnd'], pending: X[] = [], out: X[] = []
  const firstP = (c: X): X | undefined => c.name === 'p' ? c : ['tbl', 'tr', 'tc', 'sdt', 'sdtContent'].includes(c.name) ? c.children.map(firstP).find(Boolean) : undefined
  for (const c of x.children) {
    if (MARKERS.includes(c.name)) { const last = out.at(-1); if (c.name.endsWith('End') && last?.name === 'p') last.children.push(c); else pending.push(c); continue }
    const p = pending.length ? firstP(c) : undefined
    if (p) { p.children.splice(p.children[0]?.name === 'pPr' ? 1 : 0, 0, ...pending); pending.length = 0 }
    out.push(c)
  }
  if (pending.length) out.findLast(c => c.name === 'p')?.children.push(...pending)
  x.children = out
}

interface Box { x: number; y: number; w: number; h: number }
const boxOf = (pr: X | undefined): Box => { const f = child(pr, 'xfrm'), off = child(f, 'off')?.attrs, ext = child(f, 'ext')?.attrs; return { x: Number(off?.x ?? 0), y: Number(off?.y ?? 0), w: Number(ext?.cx ?? 0), h: Number(ext?.cy ?? 0) } }
/** A group, canvas or SmartArt graphic becomes one drawing per picture or shape, in the same places. */
function drawings(d: X, part: string, parts: Map<string, X>, rels: Rels, colors: Map<string, string>): X[] {
  const container = child(d, 'anchor') ?? child(d, 'inline'), data = all(d, 'graphicData')[0], extent = child(container, 'extent')
  if (!container || !data) return [d]
  const size = { w: Number(extent?.attrs.cx ?? 0), h: Number(extent?.attrs.cy ?? 0) }, leaves: { leaf: X; box: Box }[] = []
  const collect = (group: X, map: (b: Box) => Box) => {
    for (const c of group.children) {
      if (c.name === 'wgp' || c.name === 'grpSp') {
        const f = child(child(c, 'grpSpPr'), 'xfrm'), outer = boxOf(child(c, 'grpSpPr')), co = child(f, 'chOff')?.attrs, ce = child(f, 'chExt')?.attrs
        const sx = outer.w && Number(ce?.cx) ? outer.w / Number(ce!.cx) : 1, sy = outer.h && Number(ce?.cy) ? outer.h / Number(ce!.cy) : 1
        collect(c, b => map({ x: outer.x + (b.x - Number(co?.x ?? 0)) * sx, y: outer.y + (b.y - Number(co?.y ?? 0)) * sy, w: b.w * sx, h: b.h * sy }))
      } else if (c.name === 'wsp' || c.name === 'sp' || c.name === 'pic') leaves.push({ leaf: c.name === 'sp' ? { ...c, name: 'wsp' } : c, box: map(boxOf(child(c, 'spPr'))) })
    }
  }
  const group = child(data, 'wgp'), canvas = child(data, 'wpc'), art = child(data, 'relIds')
  if (group) {
    // The group's own position is the anchor's, so start its contents at 0,0.
    const f = child(child(group, 'grpSpPr'), 'xfrm'), outer = boxOf(child(group, 'grpSpPr')), co = child(f, 'chOff')?.attrs, ce = child(f, 'chExt')?.attrs
    const sx = Number(ce?.cx) ? (outer.w || size.w) / Number(ce!.cx) : 1, sy = Number(ce?.cy) ? (outer.h || size.h) / Number(ce!.cy) : 1
    collect(group, b => ({ x: (b.x - Number(co?.x ?? 0)) * sx, y: (b.y - Number(co?.y ?? 0)) * sy, w: b.w * sx, h: b.h * sy }))
  } else if (canvas) collect(canvas, b => b)
  else if (art) {
    const links = rels(part), model = parts.get(links.get(art.attrs.dm)?.target ?? ''), id = all(model, 'dataModelExt')[0]?.attrs.relId, tree = parts.get(links.get(id ?? '')?.target ?? '')
    if (tree) { visit(tree, x => resolveColor(x, colors)); visit(tree, shapeStyle); for (const spTree of all(tree, 'spTree')) collect(spTree, b => b) }
    if (!leaves.some(l => txt(l.leaf).trim())) {
      const lines = all(model, 'pt').map(p => txt(child(p, 't')).trim()).filter(Boolean)
      leaves.length = 0
      if (lines.length) leaves.push({ leaf: el('wsp', {}, [el('cNvSpPr', { txBox: '1' }), el('spPr', {}, [el('noFill')]), el('txbx', {}, lines.map(l => el('p', {}, [el('t', {}, [str(l)])])))]), box: { x: 0, y: 0, ...size } })
    }
  } else return [d]
  if (!leaves.length) return [d]
  const anchored = container.name === 'anchor', text = 5943600
  const start = (axis: 'H' | 'V') => { const p = child(container, 'position' + axis), align = txt(child(p, 'align')).trim(), free = axis === 'H' ? text - size.w : 0; return { relative: p?.attrs.relativeFrom ?? (axis === 'H' ? 'column' : 'paragraph'), offset: align ? (align === 'center' ? free / 2 : align === 'right' ? free : 0) : Number(txt(child(p, 'posOffset'))) || 0 } }
  const h = start('H'), v = start('V'), wraps = container.children.some(c => /^wrap(Square|Tight|Through|TopAndBottom)$/.test(c.name))
  const graphic = (leaf: X) => el('graphic', {}, [el('graphicData', {}, [leaf])]), out: X[] = []
  // An empty frame keeps the room the group takes in the text.
  if (!anchored || wraps) out.push(el('drawing', {}, [{ ...container, children: [...container.children.filter(c => c.name !== 'graphic'), graphic(el('wsp', {}, [el('spPr', {}, [el('prstGeom', { prst: 'rect' }), el('noFill'), el('ln', {}, [el('noFill')])])]))] }]))
  const at = (axis: string, relative: string, offset: number) => el('position' + axis, { relativeFrom: relative }, [el('posOffset', {}, [str(String(Math.round(offset)))])])
  for (const { leaf, box } of leaves) out.push(el('drawing', {}, [el('anchor', { behindDoc: container.attrs.behindDoc ?? '0' }, [at('H', h.relative, h.offset + box.x), at('V', v.relative, v.offset + box.y), el('extent', { cx: String(Math.max(12700, Math.round(box.w))), cy: String(Math.max(12700, Math.round(box.h))) }), el('wrapNone'), child(container, 'docPr') ?? el('docPr'), graphic(leaf)])]))
  return out
}
/** Groups drawn by Word 2007 and older: every shape on its own, in line, at its size. */
function vmlGroup(pict: X): X[] {
  const out: X[] = [], number = (style: string, key: string) => Number(new RegExp(`(?:^|;)\\s*${key}:([-\\d.]+)`).exec(style)?.[1] ?? 0)
  const walk = (g: X, sx: number, sy: number) => {
    for (const c of g.children) {
      const style = c.attrs.style ?? '', w = number(style, 'width') * sx, h = number(style, 'height') * sy
      if (c.name === 'group') { const [cx, cy] = (c.attrs.coordsize ?? '1000,1000').split(',').map(Number); walk(c, w / (cx || 1000), h / (cy || 1000)) }
      else if (['shape', 'rect', 'roundrect', 'oval', 'line'].includes(c.name)) out.push(el('pict', {}, [{ ...c, attrs: { ...c.attrs, style: `width:${Math.round(Math.abs(w) * 100) / 100}pt;height:${Math.round(Math.abs(h) * 100) / 100}pt` } }]))
    }
  }
  walk(pict, 1, 1)
  return out.length ? out : [pict]
}
