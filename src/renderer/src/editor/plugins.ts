/**
 * View-layer plugins added to every EditorState (see state/doc.ts newEditorState).
 * OWNED BY: editor agent. Must stay importable without a DOM at module load (tests create states).
 * Must not import the doc store (doc.ts imports this module).
 */
import type { Plugin } from 'prosemirror-state'
import { dropCursor } from 'prosemirror-dropcursor'
import { gapCursor } from 'prosemirror-gapcursor'
import { columnResizing, tableEditing } from 'prosemirror-tables'
import { QuillTableView } from './tableView'
import { editingKeymaps } from './keymap'
import { autoCorrectPlugin } from './autocorrect'
import { viewOptionsPlugin } from './options'
import { formattingPlugin } from './formatting'
import { paginationPlugin } from './pagination'
import { searchPlugin } from './search'
import { proofingPlugin } from './proofing'
import { interactionPlugin } from './interaction'
import { pasteRtfPlugin } from './pasteRtf'
import { protectionViewPlugin } from './protectionView'
import { mergePreviewPlugin } from '@renderer/mailings/previewPlugin'
import { objectKeysPlugin } from './nodeviews/objects'
import { objectGroupPlugin } from './arrange'
import { editLocationsPlugin } from './editLocations'
import { findRangePlugin } from './findRange'
import { outlineViewPlugin } from './outlineView'
import { claudeTargetPlugin } from './claudeTarget'

export function editorPlugins(): Plugin[] {
  return [
    viewOptionsPlugin(),
    protectionViewPlugin(),
    interactionPlugin(),
    autoCorrectPlugin(),
    pasteRtfPlugin(),
    objectKeysPlugin(),
    objectGroupPlugin(),
    ...editingKeymaps(),
    columnResizing({ cellMinWidth: 24, lastColumnResizable: true, View: QuillTableView }),
    tableEditing(),
    dropCursor({ color: '#185abd', width: 2 }),
    gapCursor(),
    formattingPlugin(),
    searchPlugin(),
    proofingPlugin(),
    mergePreviewPlugin(),
    editLocationsPlugin(),
    outlineViewPlugin(), findRangePlugin(),
    claudeTargetPlugin(),
    paginationPlugin()
  ]
}
