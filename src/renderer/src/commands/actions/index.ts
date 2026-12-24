/** Registers every UI command once (ribbon, menus, keyboard and native menu share them). */
import { register, run } from '../registry'
import { editingCommands } from './editing'
import { formattingCommands } from './formatting'
import { insertingCommands } from './inserting'
import { layoutCommands } from './layout'
import { referenceCommands } from './references'
import { reviewCommands } from './review'
import { viewCommands } from './view'
import { tableCommands } from './tables'
import { writingCommands } from './writing'
import { mailingsCommands } from './mailings'
import { protectCommands } from './protect'
import { activeRestriction } from '@core/protection'
import { docState } from '../focus'
import { visualCommands, withShapeText } from './visual'
import { wordCommands } from './word'
import { viewModeCommands } from './views'
import { reviewToolCommands } from './reviewTools'
import { quickCommands } from '@renderer/claude/quick/actions'

/** Document-level ids under otherwise text-level prefixes (always act on the main document). */
const DOCUMENT_LEVEL = new Set(['format.columns', 'format.styles', 'format.newStyle', 'format.modifyStyle', 'format.deleteStyle', 'format.updateStyleFromSelection', 'format.showMarks', 'edit.find', 'edit.advancedFind', 'edit.replace', 'edit.goTo'])
const TEXT_INSERTS = new Set(['insert.symbol', 'insert.field', 'insert.dateTime', 'insert.pageNumber', 'insert.image', 'insert.link', 'insert.removeLink', 'insert.openLink', 'insert.shape', 'insert.textBox', 'insert.equation', 'insert.lineBreak', 'insert.horizontalRule', 'insert.table', 'insert.dropCap', 'insert.icons', 'insert.diagram', 'insert.wordArt', 'insert.chart'])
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
  const defs = withShapeText([...editingCommands(), ...formattingCommands(), ...insertingCommands(), ...layoutCommands(), ...reviewCommands(), ...viewCommands(), ...tableCommands(), ...writingCommands(), ...mailingsCommands(), ...protectCommands(), ...visualCommands(), ...wordCommands(), ...viewModeCommands(), ...referenceCommands(),
    ...quickCommands(), ...reviewToolCommands()])
  // Restrict Editing > Tracked changes: tracking stays on and changes are not resolved.
  for (const d of defs) if (/^review\.(trackChanges|accept|reject)/.test(d.id)) { const enabled = d.enabled; d.enabled = arg => activeRestriction(docState()) !== 'trackedChanges' && (enabled?.(arg) ?? true) }
  for (const d of defs) d.scope ??= scopeOf(d.id)
  register(defs)
  // Double-clicking a chart, diagram or icon opens the dialog it was made with.
  if (typeof document !== 'undefined') document.addEventListener('quill-edit-source', () => { run('picture.editSource') })
}
