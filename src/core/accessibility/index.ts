/**
 * Accessibility Checker (Word: Review > Check Accessibility). Pure: `checkAccessibility` reads a document and
 * `applyAccessibilityFix` edits a transaction. Results are cached per paragraph and table, so re-checking after
 * an edit only looks at what changed.
 */
import { EditorState, type Transaction } from 'prosemirror-state'
import { CellSelection, splitCell } from 'prosemirror-tables'
import type { Mark, Node as PMNode } from 'prosemirror-model'
import { schema } from '../model/schema'
import { docAttrs, documentOutline, paragraphText } from '../model/document'
import { TRACK_SKIP_STEPS } from '../commands/trackChanges'
import { resolveCharacterStyle, resolveParagraphStyle, resolveTableStyle, type RunProps, type StyleSheet } from '../model/styles'

export type AccessibilityRule = 'altText' | 'chartTitle' | 'tableHeader' | 'mergedCells' | 'contrast' | 'headingOrder' | 'emptyHeading' | 'noHeadings' | 'documentTitle' | 'documentLanguage' | 'blankParagraphs' | 'linkText' | 'floatingObject'
export type Severity = 'error' | 'warning' | 'tip'
export interface AccessibilityIssue {
  /** Stable while the content is unchanged; used as a list key and to re-find an issue after an edit. */
  id: string
  rule: AccessibilityRule
  /** What was found, e.g. the words with low contrast. */
  detail: string
  from: number
  to: number
  /** Label of the automatic fix, when there is one. */
  fix?: string
}
export const ACCESSIBILITY_RULES: Record<AccessibilityRule, { severity: Severity; title: string; why: string }> = {
  altText: { severity: 'error', title: 'Missing alt text', why: 'Screen readers read alt text aloud. Without it, people who can’t see the picture don’t know what it shows.' },
  tableHeader: { severity: 'error', title: 'No header row', why: 'A header row lets screen readers say which column a cell belongs to, and repeats the headings on each page.' },
  chartTitle: { severity: 'error', title: 'Chart without a title', why: 'The title is what a screen reader says for a chart.' },
  contrast: { severity: 'warning', title: 'Hard-to-read text contrast', why: 'Text that is close in color to its background is hard to read for many people, on screens and in print.' },
  mergedCells: { severity: 'warning', title: 'Merged or split cells', why: 'Merged cells break the simple row and column order that screen readers follow.' },
  floatingObject: { severity: 'warning', title: 'Object not in line with text', why: 'Screen readers can skip floating objects or read them in the wrong place.' },
  headingOrder: { severity: 'warning', title: 'Skipped heading level', why: 'Many people move through a document by its headings. A missing level suggests a missing section.' },
  emptyHeading: { severity: 'warning', title: 'Empty heading', why: 'An empty heading still appears in the navigation list, with nothing to read.' },
  linkText: { severity: 'tip', title: 'Unclear link text', why: 'Links are often read out of context, so the text should say where the link goes.' },
  blankParagraphs: { severity: 'tip', title: 'Blank lines used for spacing', why: 'Screen readers announce each blank line, which can sound like the end of the document. Paragraph spacing isn’t announced.' },
  noHeadings: { severity: 'tip', title: 'No headings', why: 'Headings let people find their way around a longer document.' },
  documentTitle: { severity: 'tip', title: 'No document title', why: 'The title is read out when the document opens, and shown instead of the file name in a PDF.' },
  documentLanguage: { severity: 'tip', title: 'No document language', why: 'Screen readers need the language to pronounce words correctly.' }
}
const ORDER: Record<Severity, number> = { error: 0, warning: 1, tip: 2 }

const VAGUE = new Set(['here', 'click here', 'click', 'link', 'this link', 'this', 'more', 'read more', 'learn more', 'see more', 'more info', 'details', 'go', 'page', 'website'])
const isDeleted = (n: PMNode): boolean => n.marks.some(m => m.type.name === 'deletion')
const clip = (s: string, n = 60): string => { const t = s.trim().replace(/\s+/g, ' '); return t.length > n ? t.slice(0, n - 1) + '…' : t }

// ----- colour -----
function rgb(color: string | null | undefined): [number, number, number] | null {
  if (!color) return null
  let m = /^#([0-9a-f]{3})$/i.exec(color); if (m) return [...m[1]].map(c => parseInt(c + c, 16)) as [number, number, number]
  m = /^#([0-9a-f]{6})/i.exec(color); if (m) return [0, 2, 4].map(i => parseInt(m![1].slice(i, i + 2), 16)) as [number, number, number]
  m = /^rgba?\((\d+)[ ,]+(\d+)[ ,]+(\d+)/i.exec(color); return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null
}
const luminance = (c: [number, number, number]): number => { const [r, g, b] = c.map(v => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
/** WCAG contrast ratio, 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const x = rgb(a), y = rgb(b); if (!x || !y) return 21
  const [hi, lo] = [luminance(x), luminance(y)].sort((p, q) => q - p); return (hi + 0.05) / (lo + 0.05)
}

// ----- per-node checks -----
interface Local { rule: AccessibilityRule; detail: string; from: number; to: number; fix?: string }
/** What a paragraph inherits from the table and page around it. */
interface Surroundings { background: string; run: RunProps; /** On top of a shape or picture, such as a cover page: the color behind the text isn't known. */ over?: boolean }
const paragraphs = new WeakMap<PMNode, { key: string; sheet: StyleSheet; found: Local[] }>()

function runOf(sheet: StyleSheet, base: RunProps, marks: readonly Mark[]): RunProps {
  const style = marks.find(m => m.type.name === 'char_style'), link = marks.some(m => m.type.name === 'link')
  const run = { ...base, ...(link ? resolveCharacterStyle(sheet, 'Hyperlink') : {}), ...(style ? resolveCharacterStyle(sheet, style.attrs.styleId) : {}) }
  for (const m of marks) if (m.type.name === 'text_color') run.color = m.attrs.color; else if (m.type.name === 'highlight') run.highlight = m.attrs.color; else if (m.type.name === 'font_size') run.fontSize = m.attrs.size; else if (m.type.name === 'bold') run.bold = true; else if (m.type.name === 'hidden') run.hidden = true
  return run
}
/** Decoration behind the text, such as the shapes of a cover page. Moving it into the text would ruin the page. */
const isBackdrop = (n: PMNode): boolean => (n.type.name === 'shape' || n.type.name === 'image') && n.attrs.wrap === 'behind' && !String(n.attrs.text ?? '').trim()
function hasBackdrop(p: PMNode): boolean { let found = false; p.forEach(n => { found ||= isBackdrop(n) }); return found }
function checkParagraph(p: PMNode, around: Surroundings, sheet: StyleSheet): Local[] {
  const key = JSON.stringify(around), known = paragraphs.get(p)
  if (known && known.key === key && known.sheet === sheet) return known.found
  const found: Local[] = [], style = resolveParagraphStyle(sheet, p.attrs.styleId), base = { ...style.run, ...around.run }
  const background = p.attrs.shading ?? style.para.shading ?? around.background
  let link: { href: string; text: string; from: number; to: number } | null = null
  const endLink = () => {
    if (link && link.text.trim()) {
      const text = link.text.trim().toLowerCase().replace(/[.:!…»>→]+$/, '').trim()
      if (VAGUE.has(text) || /^(https?:\/\/|www\.)\S{25,}$/i.test(text)) found.push({ rule: 'linkText', detail: clip(link.text), from: link.from, to: link.to })
    }
    link = null
  }
  p.forEach((n, offset) => {
    if (isDeleted(n)) return
    const from = offset + 1, to = from + n.nodeSize, href = n.marks.find(m => m.type.name === 'link')?.attrs.href as string | undefined
    if (link && link.href !== href) endLink()
    if (href) link = link ? { ...link, text: link.text + (n.text ?? ''), to } : { href, text: n.text ?? '\ufffc', from, to }
    if (n.isText) {
      if (!n.text!.trim()) return
      const run = runOf(sheet, base, n.marks)
      if (run.hidden) return
      const large = (run.fontSize ?? 12) >= 18 || run.bold && (run.fontSize ?? 12) >= 14, ratio = contrastRatio(run.color ?? '#000000', run.highlight ?? background)
      if (ratio >= (large ? 3 : 4.5) || around.over && !run.highlight && !(p.attrs.shading ?? style.para.shading)) return
      const last = found.at(-1)
      if (last?.rule === 'contrast' && last.to === from) { last.to = to; last.detail = clip(last.detail + n.text) } else found.push({ rule: 'contrast', detail: clip(n.text!), from, to, fix: 'Use a readable color' })
      return
    }
    if (n.type.name === 'image' && !String(n.attrs.alt ?? '').trim()) found.push({ rule: 'altText', detail: 'Picture', from, to })
    if (n.type.name === 'shape' && 'alt' in n.attrs && !String(n.attrs.alt ?? '').trim() && !String(n.attrs.text ?? '').trim() && !['line', 'arrow'].includes(n.attrs.kind)) found.push({ rule: 'altText', detail: 'Shape', from, to })
    if (n.type.name === 'chart' && !String(n.attrs.title ?? '').trim()) found.push({ rule: 'chartTitle', detail: 'Chart', from, to })
    if ((n.type.name === 'image' || n.type.name === 'shape') && (n.attrs.wrap ?? 'inline') !== 'inline' && !isBackdrop(n)) found.push({ rule: 'floatingObject', detail: n.attrs.alt ? clip(n.attrs.alt) : n.type.name === 'image' ? 'Picture' : clip(n.attrs.text || 'Shape'), from, to, fix: 'Place in line with text' })
  })
  endLink()
  paragraphs.set(p, { key, sheet, found }); return found
}

const isBlank = (n: PMNode | null | undefined): boolean => n?.type.name === 'paragraph' && !n.attrs.numId && !n.attrs.borders && !n.attrs.pageBreakBefore && (n.childCount === 0 || !paragraphText(n).trim() && Array.from({ length: n.childCount }, (_, i) => n.child(i)).every(c => c.isText))
const perDoc = new WeakMap<PMNode, AccessibilityIssue[]>()

export function checkAccessibility(doc: PMNode): AccessibilityIssue[] {
  const done = perDoc.get(doc); if (done) return done
  const { styles, settings, metadata } = docAttrs(doc), out: AccessibilityIssue[] = [], ids = new Map<string, number>()
  const add = (rule: AccessibilityRule, detail: string, from: number, to: number, fix?: string, block: string | null = null) => {
    const base = `${rule}:${block ?? ''}:${detail}`, n = ids.get(base) ?? 0; ids.set(base, n + 1)
    out.push({ id: `${base}:${n}`, rule, detail, from, to, ...(fix ? { fix } : {}) })
  }
  let words = 0
  const table = (node: PMNode, pos: number, outer: Surroundings): void => {
    const style = resolveTableStyle(styles, node.attrs.styleId), look = node.attrs.look ?? {}, label = clip(node.textBetween(0, node.content.size, ' ')) || 'Empty table'
    let merged = false, cells = 0, band = 0
    node.forEach((row, rowOffset, r) => {
      if (row.attrs.revision?.type === 'delete') return
      const header = Boolean(look.firstRow && r === 0), fill = header && style.table.headerFill || (look.bandedRows && !header && band++ % 2 === 0 ? style.table.bandFill : undefined) || style.table.fill
      row.forEach((cell, cellOffset) => {
        cells++
        if (cell.attrs.colspan > 1 || cell.attrs.rowspan > 1) merged = true
        const around: Surroundings = { background: cell.attrs.background ?? fill ?? outer.background, run: { ...style.run, ...(header && style.table.headerColor ? { color: style.table.headerColor } : {}), ...(header && style.table.headerBold ? { bold: true } : {}) } }
        blocks(cell, pos + rowOffset + cellOffset + 3, around)
      })
    })
    if (cells > 1 && node.childCount > 1 && !node.child(0).attrs.header) add('tableHeader', label, pos, pos + node.nodeSize, 'Use first row as header', node.attrs.id)
    if (merged) add('mergedCells', label, pos, pos + node.nodeSize, 'Split cells', node.attrs.id)
  }
  const blocks = (parent: PMNode, start: number, around: Surroundings): void => {
    let pos = start, over = false
    for (let i = 0; i < parent.childCount; i++) {
      const node = parent.child(i)
      if (node.type.name === 'page_break' || node.attrs.pageBreakBefore) over = false
      else if (node.type.name === 'paragraph' && hasBackdrop(node)) over = true
      if (node.type.name === 'table') table(node, pos, around)
      else if (node.type.name === 'paragraph') {
        if (isBlank(node) && isBlank(parent.maybeChild(i + 1)) && !isBlank(parent.maybeChild(i - 1))) {
          let end = pos, k = i
          for (; isBlank(parent.maybeChild(k)); k++) end += parent.child(k).nodeSize
          if (i > 0 || k < parent.childCount) add('blankParagraphs', `${k - i} blank lines`, pos, end, k - i >= 8 ? 'Replace with a page break' : 'Replace with spacing', node.attrs.id)
        }
        for (const f of checkParagraph(node, over ? { ...around, over } : around, styles)) add(f.rule, f.detail, pos + f.from, pos + f.to, f.fix, node.attrs.id)
        words += node.content.size / 6
      }
      pos += node.nodeSize
    }
  }
  const page: Surroundings = { background: settings.pageColor ?? '#ffffff', run: {} }
  doc.forEach((section, pos) => blocks(section, pos + 1, page))

  let previous = 0
  const outline = documentOutline(doc)
  for (const h of outline) {
    const node = doc.nodeAt(h.pos)!
    if (node.attrs.markRevision?.type === 'delete') continue
    if (!h.text) { if (node.childCount === 0) add('emptyHeading', `Heading ${h.level}`, h.pos, h.pos + node.nodeSize, 'Change to body text', h.id); continue }
    if (previous && h.level > previous + 1) { add('headingOrder', `Heading ${h.level} after Heading ${previous}: ${clip(h.text)}`, h.pos + 1, h.pos + node.nodeSize - 1, `Change to Heading ${previous + 1}`, h.id); previous++ } else previous = h.level
  }
  if (!outline.length && words > 800) add('noHeadings', 'Use heading styles for section titles', 2, 2)
  if (!metadata.title.trim()) { const title = suggestedTitle(doc); add('documentTitle', title ? `Suggested: ${title}` : 'Set it in File > Info', 2, 2, title ? 'Use suggested title' : undefined) }
  if (!settings.language) add('documentLanguage', 'Set to English (United States)', 2, 2, 'Set language')
  const rank = (i: AccessibilityIssue) => ORDER[ACCESSIBILITY_RULES[i.rule].severity], rules = Object.keys(ACCESSIBILITY_RULES)
  out.sort((a, b) => rank(a) - rank(b) || rules.indexOf(a.rule) - rules.indexOf(b.rule) || a.from - b.from)
  perDoc.set(doc, out); return out
}
/** Title paragraph, first heading, or a short first line. */
export function suggestedTitle(doc: PMNode): string {
  let title = '', first = ''
  doc.descendants(n => { if (title) return false; if (n.type.name !== 'paragraph') return true; const text = paragraphText(n).trim().replace(/^\[.*\]$/, ''); if (text && n.attrs.styleId === 'Title') title = text; if (text && !first) first = text; return false })
  const text = title || documentOutline(doc).find(h => h.text)?.text || (first.length <= 80 ? first : '')
  return text.replace(/\s+/g, ' ').slice(0, 120)
}

// ----- fixes -----
/** Apply one automatic fix. Returns false when the issue no longer applies at that place. */
export function applyAccessibilityFix(tr: Transaction, issue: AccessibilityIssue): boolean {
  if (!issue.fix) return false
  const doc = tr.doc, node = issue.from < doc.content.size ? doc.nodeAt(issue.from) : null
  switch (issue.rule) {
    case 'documentTitle': tr.setDocAttribute('metadata', { ...docAttrs(doc).metadata, title: suggestedTitle(doc) }); return true
    case 'documentLanguage': tr.setDocAttribute('settings', { ...docAttrs(doc).settings, language: 'en-US' }); return true
    case 'tableHeader': if (node?.type.name !== 'table') return false; tr.setNodeAttribute(issue.from + 1, 'header', true); return true
    case 'mergedCells': return node?.type.name === 'table' && splitMerged(tr, issue.from)
    case 'floatingObject': if (!node || !('wrap' in node.attrs)) return false; tr.setNodeMarkup(issue.from, undefined, { ...node.attrs, wrap: 'inline', position: null, align: null }, node.marks); return true
    case 'emptyHeading': if (node?.type.name !== 'paragraph') return false; tr.setNodeMarkup(issue.from, undefined, { ...node.attrs, styleId: 'Normal', outlineLevel: null }); return true
    case 'headingOrder': {
      const pos = issue.from - 1, heading = doc.nodeAt(pos), level = /Heading (\d)$/.exec(issue.fix)?.[1]
      if (heading?.type.name !== 'paragraph' || !level) return false
      tr.setNodeMarkup(pos, undefined, { ...heading.attrs, styleId: `Heading${level}`, outlineLevel: null }); return true
    }
    case 'contrast': {
      const $pos = doc.resolve(issue.from); let background = docAttrs(doc).settings.pageColor ?? '#ffffff'
      const sheet = docAttrs(doc).styles
      for (let d = 1; d <= $pos.depth; d++) {
        const n = $pos.node(d)
        if (n.type.name === 'table') { const s = resolveTableStyle(sheet, n.attrs.styleId).table, row = $pos.index(d), header = n.attrs.look?.firstRow && row === 0; background = (header ? s.headerFill : n.attrs.look?.bandedRows && (row - (n.attrs.look?.firstRow ? 1 : 0)) % 2 === 0 ? s.bandFill : undefined) ?? s.fill ?? background }
        if (n.type.name === 'table_cell' && n.attrs.background) background = n.attrs.background
        if (n.type.name === 'paragraph') background = n.attrs.shading ?? resolveParagraphStyle(sheet, n.attrs.styleId).para.shading ?? background
      }
      const pieces: { from: number; to: number; background: string }[] = []
      doc.nodesBetween(issue.from, issue.to, (n, pos) => { if (n.isText) pieces.push({ from: Math.max(pos, issue.from), to: Math.min(pos + n.nodeSize, issue.to), background: n.marks.find(m => m.type.name === 'highlight')?.attrs.color ?? background }) })
      for (const p of pieces) tr.addMark(p.from, p.to, schema.marks.text_color.create({ color: contrastRatio('#000000', p.background) >= contrastRatio('#ffffff', p.background) ? '#000000' : '#ffffff' }))
      return pieces.length > 0
    }
    case 'blankParagraphs': {
      const next = doc.resolve(issue.to).nodeAfter, before = doc.resolve(issue.from).nodeBefore, lines = Math.round((issue.to - issue.from) / 2), space = Math.min(72, lines * 14)
      if (!isBlank(node)) return false
      if (next?.type.name === 'paragraph') tr.setNodeMarkup(issue.to, undefined, { ...next.attrs, ...(lines >= 8 ? { pageBreakBefore: true } : { spaceBefore: Math.max(next.attrs.spaceBefore ?? 0, space) }) })
      else if (before?.type.name === 'paragraph') tr.setNodeAttribute(issue.from - before.nodeSize, 'spaceAfter', Math.max(before.attrs.spaceAfter ?? 0, space))
      // Word needs a paragraph between and after tables.
      const keep = next?.type.name === 'paragraph' || before?.type.name === 'paragraph' && next ? 0 : node!.nodeSize
      tr.delete(issue.from + keep, issue.to); return true
    }
    default: return false
  }
}
/** Apply every automatic fix of one rule (or all rules) in one transaction; returns how many were made. */
export function applyAccessibilityFixes(tr: Transaction, issues: AccessibilityIssue[]): number {
  // From the end backwards, so edits never move an issue that is still to be fixed.
  return [...issues].sort((a, b) => b.from - a.from).reduce((n, i) => n + (applyAccessibilityFix(tr, i) ? 1 : 0), 0)
}
function splitMerged(tr: Transaction, pos: number): boolean {
  let done = false
  for (let guard = 0; guard < 2000; guard++) {
    const table = tr.doc.nodeAt(pos); let at = -1
    table?.descendants((n, offset) => { if (at < 0 && n.type.name === 'table_cell' && (n.attrs.colspan > 1 || n.attrs.rowspan > 1)) at = pos + 1 + offset; return n.type.name === 'table_row' })
    if (at < 0) break
    let state = EditorState.create({ doc: tr.doc }); state = state.apply(state.tr.setSelection(CellSelection.create(state.doc, at)))
    if (!splitCell(state, next => { const first = tr.steps.length; for (const step of next.steps) tr.step(step); tr.setMeta(TRACK_SKIP_STEPS, [...(tr.getMeta(TRACK_SKIP_STEPS) as number[] | undefined ?? []), ...next.steps.map((_, i) => first + i)]) })) break
    done = true
  }
  return done
}
