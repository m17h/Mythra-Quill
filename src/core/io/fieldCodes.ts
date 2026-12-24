/** Word field codes, shared by the DOCX, RTF and ODF importers. */
import type { Mark, Node as PMNode } from 'prosemirror-model'
import { schema } from '../model/schema'

export interface Hyperlink { href: string; title: string | null }
/** HYPERLINK "url" \l "anchor" \o "tip". A url with an anchor keeps both. */
export function parseHyperlink(code: string): Hyperlink {
  const rest = code.trim().replace(/^HYPERLINK\b\s*/i, '')
  const anchor = /\\l\s+(?:"([^"]*)"|(\S+))/i.exec(rest), title = /\\o\s+"([^"]*)"/i.exec(rest)?.[1] ?? null
  const url = /^"([^"]*)"/.exec(rest)?.[1] ?? /^([^\s\\"]\S*)/.exec(rest)?.[1] ?? ''
  const fragment = anchor ? anchor[1] ?? anchor[2] ?? '' : ''
  return { href: url + (fragment ? '#' + fragment : ''), title }
}
export const fieldTypeOf = (code: string): string => /^\s*=/.test(code) ? 'FORMULA' : code.trim().split(/[\s\\]/)[0]?.toUpperCase() || 'OTHER'
/** Can `nodes` be stored as the cached text of an atomic field without losing anything? */
export const plainResult = (nodes: readonly PMNode[]): boolean => nodes.every(n => n.isText || ['tab', 'hard_break', 'bookmark', 'field'].includes(n.type.name))
export const resultText = (nodes: readonly PMNode[]): string => nodes.map(n => n.type.name === 'tab' ? '\t' : n.type.name === 'hard_break' ? '\n' : n.text ?? n.attrs.result ?? '').join('')
export function fieldNode(code: string, result: string, marks: readonly Mark[] = []): PMNode {
  const instruction = code.trim()
  return schema.nodes.field.create({ fieldType: fieldTypeOf(instruction), instruction, result, format: /\\[@#]\s+"([^"]+)"/.exec(instruction)?.[1] ?? null }, null, marks as Mark[])
}
