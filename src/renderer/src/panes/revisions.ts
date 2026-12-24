/**
 * Word-style descriptions for tracked revisions in the Revisions pane ("Formatted: Font: Bold",
 * "Formatted: Indent: Left 0.5\"", "Inserted paragraph", "Deleted row"). Pure; no DOM.
 */
import type { Node as PMNode } from 'prosemirror-model'
import type { Change } from '@core/commands'
import { docAttrs } from '@core/model/document'
import { formatLength, type Unit } from '@renderer/util/units'

export type ChangeGroup = 'insertion' | 'deletion' | 'format' | 'structure'
export function changeGroup(kind: Change['kind']): ChangeGroup {
  if (kind === 'insertion' || kind === 'paragraph_insert' || kind === 'row_insert') return kind === 'insertion' ? 'insertion' : 'structure'
  if (kind === 'deletion' || kind === 'paragraph_delete' || kind === 'row_delete') return kind === 'deletion' ? 'deletion' : 'structure'
  return 'format'
}
/** CSS class used for the left colour bar (insertions green, deletions red, formatting blue). */
export function changeClass(kind: Change['kind']): string {
  if (kind === 'insertion' || kind === 'paragraph_insert' || kind === 'row_insert') return 'insertion'
  if (kind === 'deletion' || kind === 'paragraph_delete' || kind === 'row_delete') return 'deletion'
  return 'format'
}

const ALIGN: Record<string, string> = { left: 'Left', center: 'Centered', right: 'Right', justify: 'Justified' }

/** Run-formatting description (refines the core's "Formatted: Bold, Size: 14" into Word wording). */
export function wordRunDescription(description: string): string {
  const body = description.replace(/^Formatted:\s*/, '')
  if (!body) return 'Formatted'
  const parts = body.split(/,\s*(?=[A-Z]|Removed)/).map(p => p.trim()).filter(Boolean).map(p => {
    const removed = /^Removed\s+/.test(p)
    const q = p.replace(/^Removed\s+/, '')
    const map = (x: string): string => {
      if (/^(Bold|Italic)$/.test(x)) return `Font: ${x}`
      if (/^Size:\s*/.test(x)) return `Font: ${x.replace(/^Size:\s*/, '')} pt`
      if (/^Font:\s*/.test(x)) return x
      if (/^Colou?r:\s*/i.test(x)) return `Font color: ${x.replace(/^Colou?r:\s*/i, '')}`
      if (/^Highlight:/i.test(x)) return x
      if (/^Underline$/i.test(x)) return 'Underline'
      if (/^strike$/i.test(x)) return 'Strikethrough'
      if (/^vert align$/i.test(x)) return 'Superscript/Subscript'
      if (/^caps$/i.test(x)) return 'All caps'
      if (/^small caps$/i.test(x)) return 'Small caps'
      if (/^Off:\s*/.test(x)) return `Not ${x.replace(/^Off:\s*/, '')}`
      return x.charAt(0).toUpperCase() + x.slice(1)
    }
    return removed ? `Not ${map(q).replace(/^Font:\s*/, '')}` : map(q)
  })
  return `Formatted: ${parts.join(', ')}`
}

function lineSpacingLabel(attrs: Record<string, unknown>, unit: Unit): string {
  const v = Number(attrs.lineSpacing), rule = attrs.lineRule
  if (!Number.isFinite(v) || attrs.lineSpacing == null) return 'Line spacing: inherited'
  if (rule === 'exact') return `Line spacing: Exactly ${formatLength(v, 'pt')}`
  if (rule === 'atLeast') return `Line spacing: At least ${formatLength(v, 'pt')}`
  if (Math.abs(v - 1) < 0.01) return 'Line spacing: single'
  if (Math.abs(v - 1.5) < 0.01) return 'Line spacing: 1.5 lines'
  if (Math.abs(v - 2) < 0.01) return 'Line spacing: double'
  void unit
  return `Line spacing: Multiple ${Math.round(v * 100) / 100} li`
}

/** Describe the paragraph-property differences between `before` and `after` (Word's balloon wording). */
export function paragraphFormatDescription(before: Record<string, unknown>, after: Record<string, unknown>, unit: Unit, styleName: (id: string) => string = id => id): string {
  // `before` is the full paragraph-property snapshot taken when the change was recorded.
  const keys = Object.keys(before).filter(k => !['id', 'markRevision', 'propRevision'].includes(k) && JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null))
  const len = (v: unknown) => formatLength(Number(v) || 0, unit)
  const parts: string[] = []
  const indent: string[] = []
  for (const k of keys) {
    const v = after[k]
    switch (k) {
      case 'styleId': parts.unshift(`Style: ${styleName(String(v ?? 'Normal'))}`); break
      case 'align': parts.push(v ? ALIGN[String(v)] ?? String(v) : 'Alignment: inherited'); break
      case 'indentLeft': indent.push(`Left ${len(v)}`); break
      case 'indentRight': indent.push(`Right ${len(v)}`); break
      case 'indentFirstLine': { const n = Number(v) || 0; indent.push(n < 0 ? `Hanging ${len(-n)}` : n > 0 ? `First line ${len(n)}` : 'First line 0'); break }
      case 'spaceBefore': parts.push(`Space Before: ${formatLength(Number(v) || 0, 'pt')}`); break
      case 'spaceAfter': parts.push(`Space After: ${formatLength(Number(v) || 0, 'pt')}`); break
      case 'lineSpacing': case 'lineRule': if (!parts.some(p => p.startsWith('Line spacing'))) parts.push(lineSpacingLabel(after, unit)); break
      case 'numId': parts.push(v ? 'Numbered' : 'No bullets or numbering'); break
      case 'numLevel': parts.push(`List level: ${(Number(v) || 0) + 1}`); break
      case 'keepNext': parts.push(v ? 'Keep with next' : "Don't keep with next"); break
      case 'keepLines': parts.push(v ? 'Keep lines together' : "Don't keep lines together"); break
      case 'pageBreakBefore': parts.push(v ? 'Page break before' : 'No page break before'); break
      case 'widowControl': parts.push(v === false ? "Don't use widow/orphan control" : 'Widow/orphan control'); break
      case 'borders': parts.push(v ? 'Border' : 'No border'); break
      case 'shading': parts.push(v ? `Pattern: Clear (${String(v)})` : 'No shading'); break
      case 'tabs': parts.push('Tab stops'); break
      case 'outlineLevel': parts.push(v == null ? 'Outline level: Body Text' : `Outline level: Level ${Number(v) + 1}`); break
      case 'suppressLineNumbers': parts.push(v ? 'Suppress line numbers' : 'Line numbers'); break
      case 'dropCap': parts.push(v ? 'Drop cap' : 'No drop cap'); break
      default: parts.push(k.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, c => c.toUpperCase()))
    }
  }
  if (indent.length) parts.splice(parts[0]?.startsWith('Style:') ? 1 : 0, 0, `Indent: ${indent.join(', ')}`)
  return parts.length ? `Formatted: ${parts.join(', ')}` : 'Formatted'
}

/** One line for a revision as Word shows it in the Revisions pane. */
const OBJECTS: Record<string, string> = { image: 'picture', shape: 'shape', chart: 'chart', equation: 'equation', footnote: 'footnote', field: 'field', bookmark: 'bookmark', content_control: 'form field', tab: 'tab', line_break: 'line break' }
/** What a change without text of its own is about: "picture", "footnote", "2 shapes". */
function objectsIn(doc: PMNode, c: Change): string {
  if (c.text.trim()) return ''
  const names = new Map<string, number>()
  doc.nodesBetween(c.from, Math.min(c.to, doc.content.size), n => {
    if (!n.isInline || n.isText) return !n.isInline
    const source = (n.attrs.source as { kind?: string } | null)?.kind
    const name = n.type.name === 'footnote' ? String(n.attrs.kind ?? 'footnote') : n.type.name === 'shape' && n.attrs.kind === 'textBox' ? 'text box' : source === 'diagram' || source === 'icon' ? source : OBJECTS[n.type.name] ?? 'object'
    names.set(name, (names.get(name) ?? 0) + 1)
    return false
  })
  return [...names].map(([k, n]) => n > 1 ? `${n} ${k}${/[sx]$/.test(k) ? 'es' : 's'}` : k).join(', ')
}

export function describeChange(doc: PMNode, c: Change, unit: Unit): string {
  if (c.story) return `${c.kind === 'insertion' ? 'Inserted' : c.kind === 'deletion' ? 'Deleted' : c.description} (${c.story})`
  switch (c.kind) {
    case 'insertion': return `Inserted ${objectsIn(doc, c)}`.trim()
    case 'deletion': return `Deleted ${objectsIn(doc, c)}`.trim()
    case 'paragraph_insert': return c.description || 'Inserted paragraph'
    case 'paragraph_delete': return c.description || 'Deleted paragraph'
    case 'row_insert': return 'Inserted row'
    case 'row_delete': return 'Deleted row'
    case 'format': return wordRunDescription(c.description ?? '')
    case 'paragraph_format': {
      const node = doc.nodeAt(c.from)
      const rev = node?.attrs.propRevision as { before?: Record<string, unknown> } | null | undefined
      if (!node || !rev?.before) return c.description || 'Formatted'
      const sheet = docAttrs(doc).styles
      return paragraphFormatDescription(rev.before, node.attrs as Record<string, unknown>, unit, id => sheet.styles.find(s => s.id === id)?.name ?? id)
    }
    default: return c.description || 'Changed'
  }
}

export function summarize(changes: Change[]): { insertions: number; deletions: number; formatting: number; other: number } {
  let insertions = 0, deletions = 0, formatting = 0, other = 0
  for (const c of changes) {
    if (c.kind === 'insertion') insertions++
    else if (c.kind === 'deletion') deletions++
    else if (c.kind === 'format' || c.kind === 'paragraph_format') formatting++
    else other++
  }
  return { insertions, deletions, formatting, other }
}
