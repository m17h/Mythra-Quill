/** Word's reference features: b:Sources, citations, bibliographies, TOC / INDEX / BIBLIOGRAPHY field results. */
import type { Node as PMNode } from 'prosemirror-model'
import type { BibSource } from '../../model/schema'
import { isForeignStyle, normalizeSource, parsePeople, PERSON_FIELDS, sourceType, formatPeople, type SourceAuthor } from '../../refs/sources'
import { resultToRuns, runsToResult } from '../../refs/engine'
import { lineStyleId } from '../../refs/listStyles'
import type { ListEntry } from '../../refs/indexEntries'
import type { ListKind } from '../../refs/listCodes'
import type { Run } from '../../refs/text'
import { all, child, esc, kids, tag, txt, w, xml, type X } from './xml'

export const BIB_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/bibliography'
/** Quill style -> the XSL Word formats with. Word refreshes the text with its own edition of the style. */
const WORD_STYLES: Record<string, [xsl: string, name: string, version: string]> = {
  apa: ['\\APASixthEditionOfficeOnline.xsl', 'APA', '6'], mla: ['\\MLASeventhEditionOfficeOnline.xsl', 'MLA', '7'], chicago: ['\\CHICAGO.XSL', 'Chicago', '16'],
  'chicago-notes': ['\\CHICAGO.XSL', 'Chicago Notes', '17'], ieee: ['\\IEEE2006OfficeOnline.xsl', 'IEEE', '2006'], harvard: ['\\HarvardAnglia2008OfficeOnline.xsl', 'Harvard - Anglia', '2008']
}
const b = (name: string, body: string) => body ? tag(`b:${name}`, {}, body) : ''
const personXml = (p: SourceAuthor) => b('Person', b('Last', esc(p.last)) + b('First', esc(p.first ?? '')) + b('Middle', esc(p.middle ?? '')))
export function sourcesXml(bibliography: { style: string; sources: BibSource[] }): string {
  const [xsl, name, version] = isForeignStyle(bibliography.style) ? bibliography.style.slice(5).split('|') : WORD_STYLES[bibliography.style] ?? WORD_STYLES.apa
  const source = (s: BibSource, i: number) => {
    const role = sourceType(s.type).role, list = (p: SourceAuthor[]) => b('NameList', p.map(personXml).join('')), roles: Record<string, string> = {}
    if (s.corporateAuthor) roles[role] = b('Corporate', esc(s.corporateAuthor)); else if (s.authors.length) roles[role] = list(s.authors)
    for (const [k, v] of Object.entries(s.fields)) if (PERSON_FIELDS.has(k) && v && !roles[k]) roles[k] = list(parsePeople(v))
    const rest = Object.entries(s.fields).filter(([k, v]) => v && !PERSON_FIELDS.has(k)).map(([k, v]) => b(k, esc(v))).join('')
    return b('Source', b('Tag', esc(s.tag)) + b('SourceType', esc(s.type)) + b('Author', Object.entries(roles).map(([k, v]) => b(k, v)).join('')) + b('Title', esc(s.title)) + b('Year', esc(s.year ?? '')) + rest + b('RefOrder', String(i + 1)))
  }
  return xml(tag('b:Sources', { SelectedStyle: xsl, StyleName: name, Version: version, 'xmlns:b': BIB_NS, xmlns: BIB_NS }, bibliography.sources.map(source).join('')))
}
export const sourcesPropsXml = (): string => xml(tag('ds:datastoreItem', { 'ds:itemID': '{6D1F3A52-7C0E-4B8A-9E55-2B7A90C4D101}', 'xmlns:ds': 'http://schemas.openxmlformats.org/officeDocument/2006/customXml' }, tag('ds:schemaRefs', {}, tag('ds:schemaRef', { 'ds:uri': BIB_NS }))))

export function readSources(tree: X | undefined): { style: string; sources: BibSource[] } | null {
  const root = tree && (tree.name === 'Sources' ? tree : kids(tree, 'Sources')[0])
  if (!root) return null
  const xsl = root.attrs.SelectedStyle ?? '', name = root.attrs.StyleName ?? '', known = Object.entries(WORD_STYLES).find(([, d]) => d[1].toLowerCase() === name.toLowerCase())?.[0]
  const file = xsl.split(/[\\/]/).pop()!.toLowerCase()
  const style = known ?? (/^apa/.test(file) ? 'apa' : /^mla/.test(file) ? 'mla' : /^chicago/.test(file) ? 'chicago' : /^ieee/.test(file) ? 'ieee' : /^harvard/.test(file) ? 'harvard' : xsl || name ? `word:${xsl}|${name}|${root.attrs.Version ?? ''}` : 'apa')
  const sources: BibSource[] = []
  for (const s of kids(root, 'Source')) {
    const fields: Record<string, string> = {}, type = txt(child(s, 'SourceType')).trim() || 'Misc', role = sourceType(type).role
    let authors: SourceAuthor[] = [], corporateAuthor: string | undefined
    const roles = child(s, 'Author'), names = (x: X) => all(x, 'Person').map(p => ({ last: txt(child(p, 'Last')).trim(), first: txt(child(p, 'First')).trim() || undefined, middle: txt(child(p, 'Middle')).trim() || undefined })).map(p => p.last ? p : { last: p.first ?? '' }).filter(p => p.last) as SourceAuthor[]
    for (const r of roles?.children.filter(c => c.name !== '#text') ?? []) {
      const corporate = txt(child(r, 'Corporate')).trim(), list = names(r), primary = r.name === role || r.name === 'Author' && !child(roles, role)
      if (primary) { authors = list; corporateAuthor = corporate || undefined } else if (corporate || list.length) fields[r.name] = corporate || formatPeople(list)
    }
    for (const c of s.children) if (!['#text', 'Tag', 'SourceType', 'Author', 'Title', 'Year', 'RefOrder'].includes(c.name) && !c.children.some(x => x.name !== '#text')) { const v = txt(c).trim(); if (v) fields[c.name] = v }
    const tagText = txt(child(s, 'Tag')).trim()
    if (!tagText || sources.some(x => x.tag.toLowerCase() === tagText.toLowerCase())) continue
    try { sources.push(normalizeSource({ tag: tagText, type, authors, corporateAuthor, title: txt(child(s, 'Title')), year: txt(child(s, 'Year')), fields }, sources.map(x => x.tag))) } catch { /* one odd source must not lose the rest */ }
  }
  return sources.length || known ? { style, sources } : null
}

// ---------- export ----------
interface Writer {
  run(body: string, props?: string): string
  textRun(text: string, props?: string): string
  anchorName(id: string): string
  hyperlink(url: string, body: string): string
  sdtId(): number
}
const fld = (r: Writer, type: string, attrs: Record<string, unknown> = {}) => r.run(tag('w:fldChar', { 'w:fldCharType': type, ...attrs }))
export const fieldBegin = (r: Writer, instruction: string, lock = false): string => fld(r, 'begin', lock ? { 'w:fldLock': 1 } : {}) + r.run(tag('w:instrText', { 'xml:space': 'preserve' }, esc(` ${instruction} `))) + fld(r, 'separate')
export const fieldEnd = (r: Writer): string => fld(r, 'end')
/** Citation field in the content control Word puts around it. `italicProps` turns run properties italic. */
export function citationXml(r: Writer, attrs: { instruction: string; result: string; format: string | null }, props: string, lock: boolean): string {
  const instruction = /\\l\b/.test(attrs.instruction) ? attrs.instruction : `${attrs.instruction} \\l 1033`
  const text = resultToRuns(attrs.result, attrs.format).map(x => r.textRun(x.text, x.italic ? props + w('i') : props)).join('')
  return tag('w:sdt', {}, tag('w:sdtPr', {}, w('id', r.sdtId()) + tag('w:citation')) + tag('w:sdtContent', {}, fieldBegin(r, instruction, lock) + text + fieldEnd(r)))
}
/** XE fields have no result; Word hides them itself. */
export const markerFieldXml = (r: Writer, instruction: string): string => fld(r, 'begin') + r.run(tag('w:instrText', { 'xml:space': 'preserve' }, esc(` ${instruction} `))) + fld(r, 'end')

/** A generated list as Word writes it. `open`/`close` are false when the field starts and ends in the sections around it. */
export function listXml(r: Writer, n: PMNode, code: string, textWidth: number, part: { open: boolean; close: boolean; lock?: boolean }): string {
  const a = n.attrs, kind = a.kind as ListKind, entries = (a.entries as ListEntry[]).length ? a.entries as ListEntry[] : [{ text: '', level: 1, target: null, page: null }]
  const leader = ({ none: 'none', hyphen: 'hyphen', underscore: 'underscore' } as Record<string, string>)[a.leader] ?? 'dot', right = Math.round(textWidth * 20)
  const runs = (list: Run[]): string => list.map(x => { const body = x.text.split('\t').map((s, i) => (i ? r.run(tag('w:tab')) : '') + (s ? r.textRun(s, (x.bold ? w('b') : '') + (x.italic ? w('i') : '')) : '')).join(''); return x.link && /^https?:/i.test(x.link) ? r.hyperlink(x.link, body) : body }).join('')
  const paragraphs = entries.map((e, i) => {
    const paged = kind === 'index' ? !!e.pages : kind !== 'bibliography' && a.showPageNumbers, page = kind === 'index' ? e.pages ?? '' : e.page == null ? '' : String(e.page)
    const own = e.runs?.length ? e.runs : [{ text: e.text }], hasPages = own.some(x => x.text === '\t')
    let body = runs(own) + (paged && !hasPages ? r.run(tag('w:tab')) + r.textRun(page) : '')
    if (a.hyperlinks && e.target && (kind === 'toc' || kind === 'figures')) body = tag('w:hyperlink', { 'w:anchor': r.anchorName(e.target), 'w:history': 1 }, body)
    const tabs = (kind === 'toc' && e.text.includes('\t') ? tag('w:tab', { 'w:val': 'left', 'w:pos': 440 * Math.max(1, e.level) }) : '') + (paged ? tag('w:tab', { 'w:val': 'right', 'w:leader': leader, 'w:pos': right }) : '')
    return tag('w:p', {}, tag('w:pPr', {}, w('pStyle', lineStyleId(kind, e)) + (tabs ? tag('w:tabs', {}, tabs) : '')) + (i === 0 && part.open ? fieldBegin(r, code, part.lock) : '') + body + (i === entries.length - 1 && part.close ? fieldEnd(r) : ''))
  }).join('')
  if (kind === 'bibliography') return tag('w:sdt', {}, tag('w:sdtPr', {}, w('id', r.sdtId()) + tag('w:bibliography')) + tag('w:sdtContent', {}, paragraphs))
  if (kind !== 'toc' || !a.title) return paragraphs
  const title = tag('w:p', {}, tag('w:pPr', {}, w('pStyle', 'TOCHeading')) + r.textRun(a.title))
  return tag('w:sdt', {}, tag('w:sdtPr', {}, w('id', r.sdtId()) + tag('w:docPartObj', {}, w('docPartGallery', 'Table of Contents') + w('docPartUnique'))) + tag('w:sdtContent', {}, title + paragraphs))
}

// ---------- import ----------
export const LINE_MARK = '__toc_level_'
/** Marker written before each paragraph of a field result: the level, or "h" for index letter headings. */
export const lineMark = (styleId: string | undefined): string => LINE_MARK + (styleId === 'IndexHeading' ? 'h' : /^(?:TOC|Index)([1-9])$/.exec(styleId ?? '')?.[1] ?? '1')
/** Field result nodes back to list entries. */
export function readListEntries(result: readonly PMNode[], kind: ListKind, showPageNumbers = true): ListEntry[] {
  const lines: { mark: string; nodes: PMNode[] }[] = []
  for (const n of result) { if (n.type.name === 'bookmark' && n.attrs.name.startsWith(LINE_MARK)) lines.push({ mark: n.attrs.name.slice(LINE_MARK.length), nodes: [] }); else (lines[lines.length - 1] ?? (lines.push({ mark: '1', nodes: [] }), lines[0])).nodes.push(n) }
  const out: ListEntry[] = []
  for (const { mark, nodes } of lines) {
    let target: string | null = null; const runs: Run[] = []
    for (const n of nodes) {
      const text = n.type.name === 'tab' ? '\t' : n.type.name === 'hard_break' ? ' ' : n.text ?? n.attrs.result ?? ''
      const href = n.marks.find(m => m.type.name === 'link')?.attrs.href as string | undefined
      if (href?.startsWith('#')) target ??= href.slice(1)
      // Contents without links still say where each page number points.
      if (n.type.name === 'bookmark' && n.attrs.name.startsWith('__toc_ref_')) target ??= n.attrs.name.slice(10)
      if (!text || n.type.name === 'bookmark') continue
      const run: Run = { text, ...(n.marks.some(m => m.type.name === 'italic') ? { italic: true } : {}), ...(n.marks.some(m => m.type.name === 'bold') && kind === 'index' ? { bold: true } : {}), ...(href && !href.startsWith('#') ? { link: href } : {}) }, last = runs[runs.length - 1]
      if (last && last.text !== '\t' && text !== '\t' && !!last.italic === !!run.italic && !!last.bold === !!run.bold && last.link === run.link) last.text += text; else runs.push(run)
    }
    let page: number | string | null = null, pages: string | undefined
    if (kind !== 'bibliography' && showPageNumbers) {
      const at = runs.findLastIndex(r => r.text === '\t')
      if (at >= 0) { const s = runs.slice(at + 1).map(r => r.text).join('').trim(); if (kind === 'index') { pages = s; if (!runs.slice(at).some(r => r.bold || r.italic)) runs.length = at } else if (!s || /^(\d+|[ivxlcdm]+)$/i.test(s) || kind === 'figures') { page = /^\d+$/.test(s) ? Number(s) : s || null; runs.length = at } }
    }
    const text = (pages !== undefined ? runs.slice(0, runs.findLastIndex(r => r.text === '\t') < 0 ? undefined : runs.findLastIndex(r => r.text === '\t')) : runs).map(r => r.text).join('').trim()
    if (!text && page === null) continue
    // Contents keep plain text; styled runs matter in bibliographies and indexes.
    const styled = kind !== 'toc' && kind !== 'figures' && runs.some(r => r.italic || r.bold || r.link)
    out.push({ text, level: Number(mark) || 1, target, page, ...(pages !== undefined ? { pages } : {}), ...(styled ? { runs } : {}), ...(mark === 'h' ? { heading: true } : {}) })
  }
  return out
}
/** Citation result with its italic parts; leading white space Word keeps inside the field is returned separately. */
export function readCitationResult(result: readonly PMNode[]): { lead: string; result: string; format: string | null } {
  const runs: Run[] = result.filter(n => n.isText || n.type.name === 'field').map(n => ({ text: n.text ?? n.attrs.result ?? '', ...(n.marks.some(m => m.type.name === 'italic') ? { italic: true } : {}) }))
  const lead = /^\s+/.exec(runs[0]?.text ?? '')?.[0] ?? ''
  if (lead) runs[0].text = runs[0].text.slice(lead.length)
  return { lead, ...runsToResult(runs.filter(r => r.text)) }
}
