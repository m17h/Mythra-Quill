/**
 * Lines of a generated list (table of contents, figures, index, bibliography) for the paginator. A list is one
 * document node, so a line in it has no position of its own: line i of n gets a fraction between the node's
 * position and the next one. That keeps every "is this before that page break" comparison right; whatever
 * needs a real document position uses Math.floor.
 */
import type { Node as PMNode } from 'prosemirror-model'
import type { PlanLine } from './plan'

/** A page or column break between two lines of a list, drawn by the list's own node view. */
export interface ListBreak { line: number; key: string; build: () => HTMLElement }
/** Lines from..to (exclusive) moved to another column. */
export interface ListShift { from: number; to: number; style: string }
export interface ListLayout { breaks: ListBreak[]; shifts: ListShift[]; key: string }

export const isListPos = (pos: number): boolean => !Number.isInteger(pos)
/** Lines a list draws: its title, then its entries (or the one-line message of an empty list). */
export const listLineCount = (node: PMNode): number => (node.attrs.title ? 1 : 0) + Math.max(1, (node.attrs.entries as unknown[] | null)?.length ?? 0)
const lineAt = (pos: number, count: number) => Math.round((pos - Math.floor(pos)) * (count + 1)) - 1
export const listLine = (node: PMNode, pos: number): number => lineAt(pos, listLineCount(node))

/** The lines of a rendered list. Titles and index letters stay with the line after them. */
export function measureListLines(dom: HTMLElement, node: PMNode, pos: number, scale: number, blockTop: number, blockBottom: number): PlanLine[] {
  const count = listLineCount(node), top0 = dom.getBoundingClientRect().top
  const lines: PlanLine[] = []
  let index = 0, breaks = 0, joined = false
  for (const child of Array.from(dom.children) as HTMLElement[]) {
    if (child.classList.contains('q-pbw')) { breaks += Number(child.dataset.h) || 0; continue }
    const r = child.getBoundingClientRect()
    const top = blockTop + (r.top - top0) / scale - breaks, bottom = blockTop + (r.bottom - top0) / scale - breaks
    if (joined && lines.length) lines[lines.length - 1].bottom = bottom
    else lines.push({ top, bottom, pos: pos + (index + 1) / (count + 1) })
    joined = child.dataset.keep === '1'
    index++
  }
  if (lines.length) { lines[0].top = blockTop; lines[lines.length - 1].bottom = blockBottom }
  return lines
}

/** Collects what the paginator wants drawn inside lists, one layout per list node. */
export class ListLayouts {
  private map = new Map<number, ListLayout>()
  private at(pos: number): ListLayout { let l = this.map.get(pos); if (!l) this.map.set(pos, (l = { breaks: [], shifts: [], key: '' })); return l }
  addBreak(node: PMNode, pos: number, key: string, build: () => HTMLElement): void {
    const l = this.at(Math.floor(pos)); l.breaks.push({ line: listLine(node, pos), key, build }); l.key += `|b${pos}:${key}`
  }
  addShift(node: PMNode, from: number, to: number, style: string): void {
    const l = this.at(Math.floor(from)), end = isListPos(to) ? listLine(node, to) : Infinity
    l.shifts.push({ from: listLine(node, from), to: end, style }); l.key += `|s${from}-${to}:${style}`
  }
  get(pos: number): ListLayout | undefined { return this.map.get(pos) }
}
