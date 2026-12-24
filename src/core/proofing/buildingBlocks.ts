/**
 * Quick Parts and AutoText: a piece of a document kept with its formatting, plus the styles and list
 * definitions it uses, so it looks the same in a document that lacks them.
 */
import { Fragment, Slice, type Mark, type Node as PMNode } from 'prosemirror-model'
import { TextSelection, type Command, type EditorState, type Transaction } from 'prosemirror-state'
import { closeHistory } from 'prosemirror-history'
import { schema, type BlockJSON } from '../model/schema'
import { docAttrs, newId, plainText } from '../model/document'
import type { NumberingDef } from '../model/numbering'
import { styleChain, type StyleDef } from '../model/styles'
import { insertBlock } from '../commands/insert'
import { paragraphAt } from '../commands/query'

export type BlockGallery = 'quickParts' | 'autoText'
export interface BuildingBlock {
  id: string
  name: string
  category: string
  description: string
  gallery: BlockGallery
  /** 'text' goes into the current paragraph, 'paragraphs' on lines of its own. */
  insertAs: 'text' | 'paragraphs'
  /** Inline nodes ('text') or blocks ('paragraphs') as ProseMirror JSON. */
  content: BlockJSON[]
  styles: StyleDef[]
  numbering: NumberingDef[]
  /** ISO date; '' for a built-in block. */
  modified: string
  builtin?: boolean
}

const DROP_MARKS = ['comment', 'insertion', 'deletion', 'format_change']
const cleanMarks = (marks: readonly Mark[]) => marks.filter(m => !DROP_MARKS.includes(m.type.name))
/** Copy without comments and tracked changes (deleted text is left out, inserted text kept). */
function clean(fragment: Fragment): Fragment {
  const out: PMNode[] = []
  fragment.forEach(node => {
    if (node.marks.some(m => m.type.name === 'deletion')) return
    if (node.type.name === 'section') { clean(node.content).forEach(n => { out.push(n) }); return }
    if (node.isText) { out.push(node.mark(cleanMarks(node.marks))); return }
    const attrs: Record<string, unknown> = { ...node.attrs }
    for (const k of ['markRevision', 'propRevision', 'revision']) if (k in attrs) attrs[k] = null
    if (!node.isInline && 'id' in attrs) attrs.id = null
    out.push(node.type.create(attrs, clean(node.content), cleanMarks(node.marks)))
  })
  return Fragment.from(out)
}

/** The selection as building block content, or null when nothing is selected. */
export function captureSelection(state: EditorState): Pick<BuildingBlock, 'insertAs' | 'content' | 'styles' | 'numbering'> | null {
  const { from, to, empty, $from, $to } = state.selection
  if (empty) return null
  let fragment: Fragment, insertAs: BuildingBlock['insertAs']
  if ($from.sameParent($to) && $from.parent.inlineContent && !($from.parentOffset === 0 && $to.parentOffset === $to.parent.content.size && $from.parent.attrs.styleId !== 'Normal')) {
    fragment = clean($from.parent.slice($from.parentOffset, $to.parentOffset).content); insertAs = 'text'
  } else {
    fragment = clean(state.doc.slice(from, to).content); insertAs = 'paragraphs'
    if ($from.sameParent($to) && $from.parent.type.name === 'paragraph') fragment = clean(Fragment.from($from.parent))
  }
  if (!fragment.size) return null
  if (insertAs === 'paragraphs') {
    // Rows or cells selected on their own cannot stand alone.
    try { schema.nodes.section.create(null, fragment).check() } catch { return null }
  }
  const attrs = docAttrs(state.doc), styleIds = new Set<string>(), numIds = new Set<string>()
  const visit = (node: PMNode): void => {
    for (const key of ['styleId', 'tableStyleId']) if (typeof node.attrs[key] === 'string') styleIds.add(node.attrs[key] as string)
    if (node.attrs.numId) numIds.add(node.attrs.numId as string)
    for (const m of node.marks) if (m.type.name === 'char_style') styleIds.add(m.attrs.styleId as string)
    node.forEach(visit)
  }
  fragment.forEach(visit)
  const styles = new Map<string, StyleDef>()
  for (const id of styleIds) for (const s of styleChain(attrs.styles, id)) if (!s.builtin || s.id !== 'Normal') styles.set(s.id, s)
  return { insertAs, content: (fragment.toJSON() as BlockJSON[] | null) ?? [], styles: [...styles.values()], numbering: attrs.numbering.filter(d => numIds.has(d.id)) }
}

/** Plain text of a block, for lists and previews. */
export function blockText(block: Pick<BuildingBlock, 'content'>): string {
  try {
    const nodes = block.content.map(json => schema.nodeFromJSON(json))
    if (!nodes.length) return ''
    return plainText(nodes[0].isInline ? schema.nodes.paragraph.create(null, nodes) : schema.nodes.section.create(null, nodes)) || (nodes[0].isInline ? plainText(schema.nodes.section.create(null, schema.nodes.paragraph.create(null, nodes))) : '')
  } catch { return '' }
}

/** Validates a stored or imported block; null when it is damaged. */
export function readBuildingBlock(value: unknown): BuildingBlock | null {
  const b = value as Partial<BuildingBlock> | null
  if (!b || typeof b !== 'object' || typeof b.name !== 'string' || !b.name.trim() || !Array.isArray(b.content) || !b.content.length) return null
  const insertAs = b.insertAs === 'text' ? 'text' : 'paragraphs'
  try {
    const nodes = b.content.map(json => schema.nodeFromJSON(json))
    if (insertAs === 'text') schema.nodes.paragraph.create(null, nodes).check()
    else schema.nodes.section.create(null, nodes).check()
  } catch { return null }
  return {
    id: typeof b.id === 'string' && b.id ? b.id : newId('qp'), name: b.name.trim().slice(0, 100), category: typeof b.category === 'string' && b.category.trim() ? b.category.trim().slice(0, 100) : 'General',
    description: typeof b.description === 'string' ? b.description.slice(0, 500) : '', gallery: b.gallery === 'autoText' ? 'autoText' : 'quickParts', insertAs, content: b.content,
    styles: Array.isArray(b.styles) ? b.styles.filter(s => typeof s?.id === 'string' && typeof s?.name === 'string') : [], numbering: Array.isArray(b.numbering) ? b.numbering.filter(d => typeof d?.id === 'string' && Array.isArray(d?.levels)) : [],
    modified: typeof b.modified === 'string' ? b.modified : ''
  }
}

/** Insert a block at the selection: one undo step. Styles the document already has win, as in Word. */
export function insertBuildingBlock(block: Pick<BuildingBlock, 'insertAs' | 'content' | 'styles' | 'numbering'>, replace?: { from: number; to: number }): Command {
  return (state, dispatch) => {
    if (!paragraphAt(state)) return false
    let nodes: PMNode[]
    const renamed = new Map<string, string>()
    const defs = docAttrs(state.doc).numbering, addDefs: NumberingDef[] = []
    for (const d of block.numbering) {
      const own = defs.find(x => x.id === d.id)
      if (own && d.kind === 'bullet' && JSON.stringify(own.levels) === JSON.stringify(d.levels)) continue
      // A numbered list starts at 1 each time it is inserted.
      const id = newId('num'); renamed.set(d.id, id); addDefs.push({ ...d, id })
    }
    const renumber = (json: BlockJSON): BlockJSON => {
      const j = json as { attrs?: Record<string, unknown>; content?: BlockJSON[] }
      const numId = j.attrs?.numId as string | undefined
      return { ...j, ...(numId && renamed.has(numId) ? { attrs: { ...j.attrs, numId: renamed.get(numId) } } : {}), ...(j.content ? { content: j.content.map(renumber) } : {}) } as BlockJSON
    }
    try { nodes = block.content.map(renumber).map(json => schema.nodeFromJSON(json)) } catch { return false }
    if (!nodes.length) return false
    if (!dispatch) return true
    const tr = state.tr
    if (replace) tr.setSelection(TextSelection.create(tr.doc, replace.from, replace.to))
    const sheet = docAttrs(state.doc).styles, missing = block.styles.filter(s => !sheet.styles.some(x => x.id === s.id))
    const attrs = (t: Transaction): void => {
      if (missing.length) t.setDocAttribute('styles', { ...sheet, styles: [...sheet.styles, ...missing] })
      if (addDefs.length) t.setDocAttribute('numbering', [...defs, ...addDefs])
    }
    if (block.insertAs === 'text') {
      tr.replaceSelection(new Slice(Fragment.from(nodes), 0, 0)); attrs(tr)
      dispatch(closeHistory(tr).scrollIntoView())
      return true
    }
    // Paragraph blocks take over the paragraph the name was typed in when nothing else is in it.
    if (replace) tr.deleteSelection()
    const base = state.apply(tr)
    return insertBlock(nodes)(base, t => {
      for (const step of t.steps) tr.step(step)
      tr.setSelection(TextSelection.between(tr.doc.resolve(t.selection.anchor), tr.doc.resolve(t.selection.head)))
      attrs(tr)
      dispatch(closeHistory(tr).scrollIntoView())
    })
  }
}

/** The block whose name ends at the caret (longest match; names may contain spaces). */
export function blockNameAtCaret(state: EditorState, blocks: readonly BuildingBlock[]): { block: BuildingBlock; from: number; to: number } | null {
  const { $from, empty } = state.selection
  if (!empty || !$from.parent.inlineContent) return null
  const before = $from.parent.textBetween(0, $from.parentOffset, undefined, '\ufffc'), lower = before.toLowerCase()
  let hit: BuildingBlock | null = null
  for (const b of blocks) {
    const name = b.name.toLowerCase(), at = before.length - name.length
    if (lower.endsWith(name) && (at === 0 || /[^\p{L}\p{N}]/u.test(before[at - 1])) && name.length > (hit?.name.length ?? 0)) hit = b
  }
  if (hit) return { block: hit, from: $from.pos - hit.name.length, to: $from.pos }
  // As in Word, enough letters to tell one block from the rest will do.
  const word = /[\p{L}\p{N}]{4,}$/u.exec(before)?.[0].toLowerCase()
  const found = word ? blocks.filter(b => b.name.toLowerCase().startsWith(word)) : []
  return found.length === 1 ? { block: found[0], from: $from.pos - word!.length, to: $from.pos } : null
}
