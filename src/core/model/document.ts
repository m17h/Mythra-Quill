import type { Node as PMNode } from 'prosemirror-model'
import { schema, type BlockJSON, type CommentDef, type DocMetadata, type DocSettings, type SectionAttrs } from './schema'
import { defaultStyleSheet, type StyleSheet } from './styles'
import { defaultNumbering, type NumberingDef } from './numbering'
import { controlText } from './controls'

let counter = 0
/** Short unique id ('p-lq3k2a-1f'); `prefix` names the kind (p = paragraph, t = table, s = section, c = comment, ...). */
export function newId(prefix = 'id'): string {
  counter = (counter + 1) % 1679616
  return `${prefix}-${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36).padStart(2, '0')}${counter.toString(36)}`
}

export interface DocAttrs {
  styles: StyleSheet
  numbering: NumberingDef[]
  comments: CommentDef[]
  settings: DocSettings
  metadata: DocMetadata
}

export function defaultSettings(): DocSettings { return { trackChanges: false, defaultTabStop: 36, evenAndOddHeaders: false, language: 'en-US' } }
export function defaultMetadata(now = new Date().toISOString()): DocMetadata {
  return { title: '', subject: '', author: '', keywords: '', description: '', created: now, modified: now, lastModifiedBy: '', revision: 1 }
}
export function defaultDocAttrs(): DocAttrs {
  return { styles: defaultStyleSheet(), numbering: defaultNumbering(), comments: [], settings: defaultSettings(), metadata: defaultMetadata() }
}
export function defaultSectionAttrs(): SectionAttrs {
  return {
    id: newId('s'), pageWidth: 612, pageHeight: 792, orientation: 'portrait',
    margins: { top: 72, right: 72, bottom: 72, left: 72, header: 36, footer: 36, gutter: 0 },
    columns: { count: 1, space: 36, separator: false }, breakType: 'nextPage', titlePage: false,
    headers: {}, footers: {}, pageNumberStart: null, pageNumberFormat: 'decimal', vAlign: 'top', lineNumbers: null, pageBorders: null
  }
}

/** A fresh blank document: one Letter section with one empty Normal paragraph. */
export function createDocument(blocks?: PMNode[], attrs: Partial<DocAttrs> = {}): PMNode {
  const content = blocks?.length ? blocks : [schema.nodes.paragraph.create({ id: newId('p') })]
  return schema.nodes.doc.create({ ...defaultDocAttrs(), ...attrs }, [schema.nodes.section.create(defaultSectionAttrs(), content)])
}

/** Create a document from plain text: one paragraph per line. */
export function documentFromText(text: string): PMNode {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  return createDocument(lines.map(line => schema.nodes.paragraph.create({ id: newId('p') }, textWithTabs(line))))
}
/** Inline content for a line of plain text, converting \t to tab nodes. */
export function textWithTabs(line: string): PMNode[] {
  const out: PMNode[] = []
  line.split('\t').forEach((part, i) => { if (i) out.push(schema.nodes.tab.create()); if (part) out.push(schema.text(part)) })
  return out
}

/** Doc attrs with defaults filled in (imported/legacy docs may lack some). */
export function docAttrs(doc: PMNode): DocAttrs {
  const a = doc.attrs as Partial<DocAttrs>
  return { styles: a.styles ?? defaultStyleSheet(), numbering: a.numbering ?? defaultNumbering(), comments: a.comments ?? [], settings: { ...defaultSettings(), ...a.settings }, metadata: { ...defaultMetadata(), ...a.metadata } }
}

/** Parse ProseMirror JSON produced by `doc.toJSON()`; validates against the schema. */
export function documentFromJSON(json: unknown): PMNode {
  const doc = schema.nodeFromJSON(json as Record<string, unknown>)
  doc.check()
  return doc
}

/** Build block nodes from header/footer/footnote JSON. Invalid JSON yields one empty paragraph. */
export function blocksFromJSON(blocks: BlockJSON[] | undefined): PMNode[] {
  try { const nodes = (blocks ?? []).map(b => schema.nodeFromJSON(b)); return nodes.length ? nodes : [schema.nodes.paragraph.create()] } catch { return [schema.nodes.paragraph.create()] }
}

/** Plain text of a node with paragraphs separated by \n and tabs as \t. */
export function plainText(node: PMNode): string {
  const parts: string[] = []
  node.descendants(n => {
    if (n.type.name === 'paragraph') { parts.push(paragraphText(n)); return false }
    return true
  })
  return parts.join('\n')
}
export function paragraphText(p: PMNode): string {
  let s = ''
  p.forEach(child => {
    if (child.isText) { if (!child.marks.some(m => m.type.name === 'deletion')) s += child.text }
    else if (child.type.name === 'tab') s += '\t'
    else if (child.type.name === 'hard_break') s += '\n'
    else if (child.type.name === 'field') s += child.attrs.result ?? ''
    else if (child.type.name === 'content_control' && !child.marks.some(m => m.type.name === 'deletion')) s += controlText(child.attrs)
  })
  return s
}

export interface DocStats { words: number; characters: number; charactersNoSpaces: number; paragraphs: number; lines?: number }
export function documentStats(node: PMNode): DocStats {
  let words = 0, characters = 0, noSpaces = 0, paragraphs = 0
  node.descendants(n => {
    if (n.type.name !== 'paragraph') return true
    const text = paragraphText(n)
    if (text.trim()) paragraphs++
    words += (text.match(/[^\s—–]+/g) ?? []).length
    characters += text.length
    noSpaces += text.replace(/\s/g, '').length
    return false
  })
  return { words, characters, charactersNoSpaces: noSpaces, paragraphs }
}

export interface OutlineEntry { pos: number; level: number; text: string; id: string | null; styleId: string }
/** Headings (paragraphs with an outline level 0-8, from direct attr or style) in order. */
export function documentOutline(doc: PMNode): OutlineEntry[] {
  const { styles } = docAttrs(doc)
  const levelOf = new Map<string, number | undefined>()
  const styleLevel = (id: string): number | undefined => {
    if (!levelOf.has(id)) {
      let level: number | undefined
      const seen = new Set<string>()
      for (let s = styles.styles.find(x => x.id === id); s && !seen.has(s.id); s = styles.styles.find(x => x.id === s!.basedOn)) { seen.add(s.id); if (s.para?.outlineLevel !== undefined) { level = s.para.outlineLevel; break } }
      levelOf.set(id, level)
    }
    return levelOf.get(id)
  }
  const out: OutlineEntry[] = []
  doc.descendants((n, pos) => {
    if (n.type.name === 'table') return false
    if (n.type.name !== 'paragraph') return true
    const level = (n.attrs.outlineLevel as number | null) ?? styleLevel(n.attrs.styleId)
    if (level !== undefined && level >= 0 && level <= 8) out.push({ pos, level: level + 1, text: paragraphText(n).trim(), id: n.attrs.id, styleId: n.attrs.styleId })
    return false
  })
  return out
}

/** Positions of every section node with its attrs. */
export function sections(doc: PMNode): { pos: number; node: PMNode; attrs: SectionAttrs }[] {
  const out: { pos: number; node: PMNode; attrs: SectionAttrs }[] = []
  doc.forEach((node, offset) => { if (node.type.name === 'section') out.push({ pos: offset, node, attrs: node.attrs as SectionAttrs }) })
  return out
}

/** Find a block (paragraph/table/toc) by its `id` attr. */
export function findBlockById(doc: PMNode, id: string): { node: PMNode; pos: number } | null {
  let found: { node: PMNode; pos: number } | null = null
  doc.descendants((node, pos) => {
    if (found) return false
    if (node.attrs.id === id && node.type.name !== 'section') { found = { node, pos }; return false }
    return !node.isInline
  })
  return found
}
