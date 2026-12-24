import MarkdownIt from 'markdown-it'
type Token = ReturnType<typeof md.parse>[number]
import type { Node as PMNode, Mark } from 'prosemirror-model'
import { schema } from '../model/schema'
import { createDocument, textWithTabs } from '../model/document'
import { withBlockIds } from '../model/state'
import { resultToRuns } from '../refs/engine'
import { listToMarkdown, runsToMarkdown } from './listText'
import { defaultNumbering, orderedLevels, bulletLevels, type NumberingDef } from '../model/numbering'
const node = (type: string, attrs = {}, children: PMNode[] = []) => schema.nodes[type].create(attrs, children)
const md = new MarkdownIt({ html: false, linkify: false, breaks: false })
function inline(tokens: Token[]): PMNode[] {
  const out: PMNode[] = []; let marks: Mark[] = []
  const map: Record<string, string> = { strong: 'bold', em: 'italic', s: 'strike', link: 'link' }
  for (const t of tokens) {
    if (t.type.endsWith('_open')) { const type = map[t.type.slice(0, -5)]; if (type) marks = [...marks, schema.marks[type].create(type === 'link' ? { href: t.attrGet('href'), title: t.attrGet('title') } : {})] }
    else if (t.type.endsWith('_close')) { const type = map[t.type.slice(0, -6)]; marks = marks.filter(m => m.type.name !== type) }
    else if (t.type === 'text' && t.content) out.push(...textWithTabs(t.content).map(n => n.mark(marks)))
    else if (t.type === 'code_inline') out.push(schema.text(t.content || ' ', [...marks, schema.marks.font_family.create({ name: 'Consolas' })]))
    else if (t.type === 'hardbreak') out.push(node('hard_break').mark(marks))
    else if (t.type === 'softbreak') out.push(schema.text(' ', marks))
    else if (t.type === 'image') out.push(node('image', { src: t.attrGet('src') ?? '', title: t.attrGet('title') ?? '', alt: t.content }).mark(marks))
  }
  return out
}
export function importMarkdown(text: string): PMNode {
  const tokens = md.parse(text.replace(/^\uFEFF/, ''), {}), blocks: PMNode[] = [], numbering = defaultNumbering(), lists: { id: string; level: number }[] = []; let quote = 0, style = 'Normal', table: PMNode[][] | null = null, row: PMNode[] | null = null, cell: PMNode[] | null = null, header = false
  const add = (n: PMNode) => { if (cell) cell.push(n); else blocks.push(n) }
  let listId = 0
  for (const t of tokens) {
    if (t.type === 'blockquote_open') quote++
    else if (t.type === 'blockquote_close') quote--
    else if (t.type === 'ordered_list_open' || t.type === 'bullet_list_open') {
      const ordered = t.type === 'ordered_list_open', id = 'md-list-' + ++listId, levels = ordered ? orderedLevels() : bulletLevels(), start = Number(t.attrGet('start') ?? 1)
      levels[lists.length].start = start
      const def: NumberingDef = { id, kind: ordered ? 'ordered' : 'bullet', levels }; numbering.push(def); lists.push({ id, level: lists.length })
    } else if (t.type === 'ordered_list_close' || t.type === 'bullet_list_close') lists.pop()
    else if (t.type === 'heading_open') style = 'Heading' + t.tag.slice(1)
    else if (t.type === 'heading_close' || t.type === 'paragraph_close') style = 'Normal'
    else if (t.type === 'inline') { const list = lists.at(-1); add(node('paragraph', { styleId: style !== 'Normal' ? style : quote ? 'Quote' : list ? 'ListParagraph' : 'Normal', numId: list?.id ?? null, numLevel: list?.level ?? 0 }, inline(t.children ?? []))) }
    else if (t.type === 'fence' || t.type === 'code_block') { for (const line of t.content.replace(/\n$/, '').split('\n')) add(node('paragraph', { styleId: 'NoSpacing' }, textWithTabs(line).map(n => n.mark([schema.marks.font_family.create({ name: 'Consolas' })])))) }
    else if (t.type === 'hr') add(node('horizontal_rule'))
    else if (t.type === 'table_open') table = []
    else if (t.type === 'thead_open') header = true
    else if (t.type === 'thead_close') header = false
    else if (t.type === 'tr_open') row = []
    else if (t.type === 'th_open' || t.type === 'td_open') cell = []
    else if (t.type === 'th_close' || t.type === 'td_close') { row?.push(node('table_cell', {}, cell?.length ? cell : [node('paragraph')])); cell = null }
    else if (t.type === 'tr_close') { if (row) table?.push([node('table_row', { header }, row)]); row = null }
    else if (t.type === 'table_close') { add(node('table', {}, table?.flat() ?? [])); table = null }
  }
  return withBlockIds(createDocument(blocks, { numbering }))
}
const escapeMd = (s: string): string => s.replace(/([\\`*_[\]<>|])/g, '\\$1')
function inlineMarkdown(n: PMNode): string {
  let out = ''
  n.forEach(c => {
    let s = c.isText ? escapeMd(c.text!) : c.type.name === 'tab' ? '\t' : c.type.name === 'hard_break' ? '  \n' : c.type.name === 'image' ? `![${escapeMd(c.attrs.alt)}](<${String(c.attrs.src).replace(/>/g, '%3E')}>)` : c.type.name === 'field' ? runsToMarkdown(resultToRuns(c.attrs.result, c.attrs.format), escapeMd) : c.type.name === 'equation' ? `$${c.attrs.latex}$` : ''
    if (c.marks.some(m => m.type.name === 'deletion')) return
    for (const m of [...c.marks].reverse()) { if (m.type.name === 'bold') s = '**' + s + '**'; else if (m.type.name === 'italic') s = '*' + s + '*'; else if (m.type.name === 'strike') s = '~~' + s + '~~'; else if (m.type.name === 'link') s = `[${s}](<${String(m.attrs.href).replace(/>/g, '%3E')}>)` }
    out += s
  }); return out
}
export function exportMarkdown(doc: PMNode): string {
  const defs = new Map<string, NumberingDef>((doc.attrs.numbering ?? []).map((n: NumberingDef) => [n.id, n])), lines: string[] = [], counters = new Map<string, number>()
  const block = (n: PMNode) => {
    if (n.type.name === 'paragraph') { let prefix = ''; const level = /^Heading([1-9])$/.exec(n.attrs.styleId)?.[1]; if (level) prefix = '#'.repeat(Math.min(6, Number(level))) + ' '; else if (n.attrs.styleId === 'Quote' || n.attrs.styleId === 'IntenseQuote') prefix = '> '
      if (n.attrs.numId) { const def = defs.get(n.attrs.numId), l = def?.levels[n.attrs.numLevel] ?? def?.levels[0], key = n.attrs.numId + ':' + n.attrs.numLevel, value = counters.get(key) ?? l?.start ?? 1; counters.set(key, value + 1); prefix = '    '.repeat(n.attrs.numLevel) + (l?.format === 'bullet' ? '- ' : `${value}. `) }
      if (n.attrs.styleId === 'NoSpacing' && n.firstChild?.marks.some(m => m.type.name === 'font_family' && /consolas|courier|mono/i.test(m.attrs.name))) lines.push('    ' + n.textContent)
      else lines.push(prefix + inlineMarkdown(n), n.attrs.numId ? '' : '\n')
    } else if (n.type.name === 'table') { const rows: string[] = []; n.forEach(r => { const cells: string[] = []; r.forEach(c => { const ps: string[] = []; c.forEach(p => ps.push(inlineMarkdown(p).replace(/\n/g, '<br>'))); cells.push(ps.join('<br>')) }); rows.push('| ' + cells.join(' | ') + ' |'); if (rows.length === 1) rows.push('| ' + cells.map(() => '---').join(' | ') + ' |') }); lines.push(rows.join('\n'), '\n') }
    else if (n.type.name === 'horizontal_rule' || n.type.name === 'page_break') lines.push('---', '\n')
    else if (n.type.name === 'toc') lines.push(listToMarkdown(n, escapeMd), '\n')
    else if (n.type.name === 'section') n.forEach(block)
  }
  doc.forEach(block); return lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n'
}



