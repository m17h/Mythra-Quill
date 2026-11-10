import type { Node as PMNode, DOMOutputSpec } from 'prosemirror-model'
import { docAttrs } from '../model/document'
import { resolveParagraphStyle, resolveCharacterStyle, resolveTableStyle, styleChain, type RunProps, type ParaProps, type Borders } from '../model/styles'
import { blocksFromJSON } from '../model/document'
import { esc } from './docx/xml'
const safeUrl = (s: string) => /^\s*(javascript|vbscript|file):/i.test(s) || /^\s*data:/i.test(s) && !/^data:image\//i.test(s) ? '' : s
function specHtml(spec: DOMOutputSpec, content = ''): string {
  if (typeof spec === 'string') return esc(spec)
  if (!Array.isArray(spec)) return ''
  const [name, ...rest] = spec
  let attrs: Record<string, unknown> = {}; if (rest[0] && typeof rest[0] === 'object' && !Array.isArray(rest[0])) attrs = rest.shift() as Record<string, unknown>
  const attr = Object.entries(attrs).filter(([, v]) => v != null).map(([k, v]) => ` ${k}="${esc(k === 'href' || k === 'src' ? safeUrl(String(v)) : v)}"`).join('')
  const inner = rest.map(s => s === 0 ? content : specHtml(s as DOMOutputSpec, content)).join('')
  return `<${name}${attr}>` + (/^(br|hr|img|input|meta|link)$/.test(name) ? '' : inner + `</${name}>`)
}
export function exportHtml(doc: PMNode): string {
  const { styles, metadata } = docAttrs(doc)
  const cssRun = (p: RunProps) => [p.fontFamily ? `font-family:'${p.fontFamily.replace(/[';<>]/g, '')}'` : '', p.fontSize ? `font-size:${p.fontSize}pt` : '', p.bold != null ? `font-weight:${p.bold ? 'bold' : 'normal'}` : '', p.italic != null ? `font-style:${p.italic ? 'italic' : 'normal'}` : '', p.color ? `color:${p.color}` : '', p.highlight ? `background-color:${p.highlight}` : '', p.underline && p.underline !== 'none' ? 'text-decoration:underline' : p.strike || p.doubleStrike ? 'text-decoration:line-through' : '', p.caps != null ? 'text-transform:' + (p.caps ? 'uppercase' : 'none') : '', p.smallCaps != null ? 'font-variant:' + (p.smallCaps ? 'small-caps' : 'normal') : '', p.charSpacing != null ? `letter-spacing:${p.charSpacing}pt` : '', p.hidden ? 'display:none' : '', p.vertAlign ? `vertical-align:${p.vertAlign === 'superscript' ? 'super' : p.vertAlign === 'subscript' ? 'sub' : 'baseline'}` : ''].filter(Boolean).join(';')
  const cssBorders = (b: Borders | null | undefined) => ['top', 'right', 'bottom', 'left'].map(side => { const edge = b?.[side as keyof Borders]; return edge ? `border-${side}:${edge.width}pt ${edge.style === 'single' || edge.style === 'thick' ? 'solid' : edge.style} ${edge.color}` : '' }).filter(Boolean).join(';')
  const notes: PMNode[] = []
  const render = (n: PMNode, inheritedRun: RunProps = {}, inheritedPara: ParaProps = {}): string => {
    let out = ''
    if (n.isText) out = esc(n.text)
    else if (n.type.name === 'table') {
      const resolved = resolveTableStyle(styles, n.attrs.styleId), t = resolved.table, look = n.attrs.look ?? {}, rows: string[] = []
      n.forEach((row, _offset, rowIndex) => {
        const cells: string[] = []
        row.forEach((cell, _cellOffset, colIndex) => {
          const header = look.firstRow && rowIndex === 0, band = look.bandedRows && rowIndex % 2 === 1, fill = cell.attrs.background ?? (header ? t.headerFill : band ? t.bandFill : undefined) ?? t.fill
          const run = { ...resolved.run, ...(header ? { bold: t.headerBold, color: t.headerColor } : {}), ...(colIndex === 0 && look.firstCol && t.firstColBold ? { bold: true } : {}) }
          const padding = cell.attrs.padding ?? n.attrs.cellMargins ?? t.cellMargins
          const style = [fill ? `background-color:${fill}` : '', cell.attrs.vAlign ? `vertical-align:${cell.attrs.vAlign === 'center' ? 'middle' : cell.attrs.vAlign}` : '', cssBorders(cell.attrs.borders ?? n.attrs.borders ?? t.borders), ...(padding ? Object.entries(padding).map(([k, v]) => `padding-${k}:${v}pt`) : [])].filter(Boolean).join(';')
          let content = ''; cell.forEach(c => { content += render(c, run, resolved.para) })
          cells.push(`<${header ? 'th' : 'td'} colspan="${cell.attrs.colspan}" rowspan="${cell.attrs.rowspan}"${cell.attrs.colwidth ? ` data-colwidth="${esc(cell.attrs.colwidth.join(','))}"` : ''} style="${esc(style)}">${content}</${header ? 'th' : 'td'}>`)
        })
        rows.push(`<tr${row.attrs.height ? ` style="height:${row.attrs.height}pt"` : ''}>${cells.join('')}</tr>`)
      })
      const style = [cssBorders(n.attrs.borders ?? t.borders), n.attrs.width ? `width:${n.attrs.width}${n.attrs.widthType === 'pct' ? '%' : 'pt'}` : '', n.attrs.layout === 'fixed' ? 'table-layout:fixed' : ''].filter(Boolean).join(';')
      out = `<table data-style="${esc(n.attrs.styleId)}" style="${esc(style)}"><tbody>${rows.join('')}</tbody></table>`
    } else if (n.type.name === 'paragraph') {
      const resolved = resolveParagraphStyle(styles, n.attrs.styleId), run = { ...resolved.run, ...inheritedRun }, para = { ...resolved.para, ...inheritedPara }
      for (const s of styleChain(styles, n.attrs.styleId)) { Object.assign(run, s.run); Object.assign(para, s.para) }
      const a = { ...para, ...Object.fromEntries(Object.entries(n.attrs).filter(([, v]) => v != null)) }
      let content = ''; n.forEach(c => { content += render(c, run, para) })
      const spec = n.type.spec.toDOM!(n.type.create(a, n.content)) as readonly any[], attrs = { ...(spec[1] ?? {}) }
      // Run styling belongs on leaves: inherited hidden/underline cannot be undone by a descendant CSS span.
      attrs.style = [attrs.style ?? '', cssBorders(a.borders)].filter(Boolean).join(';')
      out = specHtml([spec[0], attrs, ...spec.slice(2)] as DOMOutputSpec, content)
    } else {
      let content = ''; n.forEach(c => { content += render(c, inheritedRun, inheritedPara) }); const fn = n.type.spec.toDOM; if (!fn) return content
      if (n.type.name === 'footnote') { notes.push(n); out = '<sup class="q-note" data-note="' + esc(JSON.stringify(n.attrs)) + '"><a href="#note-' + notes.length + '">' + notes.length + '</a></sup>' }
      else out = specHtml(fn(n), content)
    }
    if (n.isInline) {
      const run: Record<string, any> = { ...inheritedRun }
      for (const m of n.marks) if (m.type.name === 'char_style') Object.assign(run, resolveCharacterStyle(styles, m.attrs.styleId))
      for (const m of n.marks) if (m.type.name === 'run_off') for (const prop of m.attrs.props as string[]) {
        const key = ({ bold: 'bold', italic: 'italic', underline: 'underline', strike: 'strike', caps: 'caps', small_caps: 'smallCaps', hidden: 'hidden', vert_align: 'vertAlign' } as Record<string, string>)[prop]
        if (key) run[key] = prop === 'underline' ? 'none' : prop === 'vert_align' ? 'baseline' : false
        if (prop === 'strike') run.doubleStrike = false
      }
      for (const m of n.marks) {
        const key = ({ bold: 'bold', italic: 'italic', caps: 'caps', small_caps: 'smallCaps', hidden: 'hidden' } as Record<string, string>)[m.type.name]
        if (key) run[key] = true
        if (m.type.name === 'underline') run.underline = m.attrs.style
        if (m.type.name === 'strike') run[m.attrs.double ? 'doubleStrike' : 'strike'] = true
        if (m.type.name === 'vert_align') run.vertAlign = m.attrs.value
      }
      const css = cssRun(run); if (css) out = '<span style="' + esc(css) + '">' + out + '</span>'
    }
    for (const m of [...n.marks].reverse()) if (m.type.spec.toDOM) out = specHtml(m.type.spec.toDOM(m, true), out)
    return out
  }
  let body = ''; doc.forEach(s => { body += render(s) })
  if (notes.length) body += `<aside class="q-footnotes"><ol>${notes.map((n, i) => `<li id="note-${i + 1}">${blocksFromJSON(n.attrs.content).map(b => render(b)).join('')}</li>`).join('')}</ol></aside>`
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(metadata.title || 'Document')}</title><style>body{margin:2em}table{border-collapse:collapse}td{padding:4pt;border:1px solid #888}.q-page-break{break-after:page}.q-hidden{display:none}.q-tab{white-space:pre}</style></head><body>${body}</body></html>`
}

