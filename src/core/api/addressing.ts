import type { Node as PMNode } from 'prosemirror-model'
import { findBlockById } from '../model/document'
import { findAll } from '../commands/find'
import { assertObjectAttrs } from '../commands/objects'
import { drawSource } from '../model/generated'
import type { TextAnchor } from './schemas'

export interface ResolvedAnchor { from: number; to: number; block: string }
/** Offsets are UTF-16 paragraph-content offsets; inline atoms occupy one offset. Never global positions. */
export function resolveAnchor(doc: PMNode, anchor: TextAnchor): ResolvedAnchor {
  const found = findBlockById(doc, anchor.block)
  if (!found) throw new Error(`Block not found: ${anchor.block}. Read current block ids before retrying.`)
  if (found.node.type.name !== 'paragraph') throw new Error(`Text anchors require a paragraph id, not ${found.node.type.name}. Read table cell paragraph ids first.`)
  if (anchor.find !== undefined) {
    if (anchor.start !== undefined || anchor.end !== undefined || anchor.endBlock !== undefined) throw new Error('Anchor must use find or offsets, not both.')
    const matches = findAll(doc, anchor.find, { caseSensitive: true }).filter(m => m.from > found.pos && m.to <= found.pos + found.node.nodeSize - 1)
    if (!matches.length) throw new Error(`Exact text not found in block ${anchor.block}.`)
    if (matches.length > 1 && anchor.occurrence === undefined) throw new Error(`Ambiguous anchor: ${matches.length} occurrences. Specify occurrence (1-based).`)
    const match = matches[(anchor.occurrence ?? 1) - 1]
    if (!match) throw new Error(`Occurrence ${anchor.occurrence} does not exist (${matches.length} matches).`)
    return { ...match, block: anchor.block }
  }
  if (anchor.occurrence !== undefined) throw new Error('occurrence requires find.')
  const last = anchor.endBlock ? findBlockById(doc, anchor.endBlock) : found
  if (!last || last.node.type.name !== 'paragraph') throw new Error('endBlock must identify a paragraph.')
  const start = anchor.start ?? 0, end = anchor.end ?? (anchor.endBlock || anchor.start === undefined ? last.node.content.size : start)
  if (start > found.node.content.size || end > last.node.content.size || last.pos + end < found.pos + start) throw new Error(`Anchor offsets outside block, or end precedes start (start length ${found.node.content.size}, end length ${last.node.content.size}).`)
  // Avoid splitting a surrogate pair; UTF-16 offsets are stable but must identify full characters.
  for (const [node, offset] of [[found.node, start], [last.node, end]] as const) {
    const before = node.textBetween(Math.max(0, offset - 1), offset, '', '\ufffc')
    const after = node.textBetween(offset, Math.min(node.content.size, offset + 1), '', '\ufffc')
    if (/[\uD800-\uDBFF]/.test(before) && /[\uDC00-\uDFFF]/.test(after)) throw new Error('Anchor offset splits a Unicode character.')
  }
  return { from: found.pos + 1 + start, to: last.pos + 1 + end, block: anchor.block }
}

export const safeHref = (href: unknown): boolean => typeof href === 'string' && /^(https?:|mailto:|tel:|#)/i.test(href) && !/[\u0000-\u001f]/.test(href)
export const safeImage = (src: unknown): boolean => typeof src === 'string' && /^data:image\/(png|jpe?g|gif|webp|bmp);base64,[a-zA-Z0-9+/=\r\n]+$/i.test(src) && src.length <= 20000000
/** Inputs containing schema JSON still pass through schema checking and safe resource validation. */
export function validateNode(node: PMNode): PMNode {
  node.check()
  const visit = (n: PMNode) => {
    assertObjectAttrs(n)
    for (const m of n.marks) if (m.type.name === 'link' && !safeHref(m.attrs.href)) throw new Error('Links must use http(s), mailto, tel or #bookmark.')
    if (n.type.name === 'image' && !safeImage(n.attrs.src) && !(n.attrs.source && n.attrs.src === drawSource(n.attrs.source))) throw new Error('Images must be embedded raster data URLs; remote URLs and SVG are not accepted by Claude tools.')
  }
  visit(node); node.descendants(n => { visit(n) })
  return node
}

export { boundedResult } from './output'

