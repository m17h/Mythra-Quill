/** Registers every UI command once (ribbon, menus, keyboard and native menu share them). */
import { register } from '../registry'
import { editingCommands } from './editing'
import { formattingCommands } from './formatting'
import { insertingCommands } from './inserting'
import { layoutCommands } from './layout'
import { reviewCommands } from './review'
import { viewCommands } from './view'
import { tableCommands } from './tables'
import { reviewToolCommands } from './reviewTools'
import { quickCommands } from '@renderer/claude/quick/actions'

/** Document-level ids under otherwise text-level prefixes (always act on the main document). */
const DOCUMENT_LEVEL = new Set(['format.columns', 'format.styles', 'format.newStyle', 'format.modifyStyle', 'format.deleteStyle', 'format.updateStyleFromSelection', 'format.showMarks', 'edit.find', 'edit.advancedFind', 'edit.replace', 'edit.goTo'])
const TEXT_INSERTS = new Set(['insert.symbol', 'insert.field', 'insert.dateTime', 'insert.pageNumber', 'insert.image', 'insert.link', 'insert.removeLink', 'insert.openLink', 'insert.shape', 'insert.textBox', 'insert.equation', 'insert.lineBreak', 'insert.horizontalRule', 'insert.table', 'insert.dropCap'])
/** Scope used for routing: text-level commands follow the active nested editor. */
export function scopeOf(id: string): 'text' | 'document' {
  if (DOCUMENT_LEVEL.has(id)) return 'document'
  if (/^(format|table|picture|edit)./.test(id) || TEXT_INSERTS.has(id)) return 'text'
  return 'document'
}

let registered = false
export function registerAllCommands(): void {
  if (registered) return
  registered = true
  const defs = [...editingCommands(), ...formattingCommands(), ...insertingCommands(), ...layoutCommands(), ...reviewCommands(), ...viewCommands(), ...tableCommands(),
    ...quickCommands(), ...reviewToolCommands()]
  for (const d of defs) d.scope ??= scopeOf(d.id)
  register(defs)
}
