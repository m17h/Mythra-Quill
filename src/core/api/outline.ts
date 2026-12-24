/** Claude's outline_section tool: a heading together with everything under it. */
import type { Node as PMNode } from 'prosemirror-model'
import type { Command } from 'prosemirror-state'
import { deleteOutlineSection, headingPos, moveOutlineSection, moveOutlineSectionBy, outlineSection, setOutlineLevel, shiftOutlineLevel } from '../commands/outline'
import { findBlockById } from '../model/document'
import type { TextAnchor } from './schemas'

interface Op { readonly doc: PMNode; run(command: Command): void; select(target?: TextAnchor): void }
export interface OutlineArgs { action: 'move' | 'move_up' | 'move_down' | 'promote' | 'demote' | 'set_level' | 'delete'; heading: string; before?: string | null; level?: number; withSubheadings: boolean }

export function runOutlineSection(op: Op, a: OutlineArgs): Record<string, unknown> {
  const attempt = (command: Command, why: string): void => { try { op.run(command) } catch { throw new Error(why) } }
  if (a.action === 'set_level') {
    if (a.level === undefined) throw new Error('set_level needs level: 1-9, or 0 for body text.')
    if (!findBlockById(op.doc, a.heading)) throw new Error(`Block not found: ${a.heading}`)
    op.select({ block: a.heading })
    attempt(setOutlineLevel(a.level), 'Only a paragraph can have an outline level.')
    return { heading: a.heading, level: a.level }
  }
  const pos = headingPos(op.doc, a.heading)
  switch (a.action) {
    case 'move': {
      if (a.before === undefined) throw new Error('move needs before: the id of the heading to move in front of, or null for the end of the document.')
      const before = a.before === null ? null : headingPos(op.doc, a.before)
      attempt(moveOutlineSection(pos, before), 'This section cannot move there: it is already there, the target is inside it, or it runs across a section break or sits in a table.')
      break
    }
    case 'move_up': case 'move_down': attempt(moveOutlineSectionBy(pos, a.action === 'move_up' ? -1 : 1), 'This section cannot move further that way, or it runs across a section break.'); break
    case 'promote': case 'demote': attempt(shiftOutlineLevel(pos, a.action === 'promote' ? -1 : 1, a.withSubheadings), 'Heading levels go from 1 to 9.'); break
    case 'delete': attempt(deleteOutlineSection(pos), 'This heading cannot be deleted with its content because it is inside a table.'); return { deleted: a.heading }
  }
  const at = findBlockById(op.doc, a.heading)
  return { heading: a.heading, level: at ? outlineSection(op.doc, at.pos)?.entry.level ?? null : null }
}
