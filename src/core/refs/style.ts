/** What a citation style provides to the engine. */
import type { BibSource } from '../model/schema'
import type { CitationItem } from './citation'
import { Line, type Run } from './text'

export interface Cited {
  item: CitationItem
  source: BibSource
  /** Position in the reference list order of first citation (numbered styles), 1-based. */
  number: number
  /** 'a', 'b' … when several works share author and year. */
  suffix: string
  /** How many surnames to show before "et al." (0 = the style's default). */
  showNames: number
  /** The first author shares a surname with someone else in the list. */
  sameSurname: boolean
  /** Another source has the same authors (MLA adds a short title). */
  sharesAuthor: boolean
  /** Key identifying the author part, to group works by one author. */
  authorKey: string
  /** First mention in the document (notes style). */
  first: boolean
}
export interface ListInfo { number: number; suffix: string; /** The previous entry has the same author. */ sameAuthor: boolean }
export interface CitationStyle {
  cite(items: Cited[]): Run[]
  entry(source: BibSource, info: ListInfo): Run[]
  compare?: 'year' | 'title' | 'number'
  undatedFirst?: boolean
}
/** Prefix + body + suffix with the spacing people expect ("see " / ", emphasis added"). */
export function decorate(line: Line, item: CitationItem, body: Run[]): void {
  if (item.prefix) line.t(/\s$/.test(item.prefix) ? item.prefix : `${item.prefix} `)
  line.add(body)
  if (item.suffix) line.t(/^[\s,.;:)]/.test(item.suffix) ? item.suffix : `, ${item.suffix}`)
}
export const hasExtras = (i: CitationItem): boolean => !!(i.prefix || i.suffix || i.pages || i.volume)
