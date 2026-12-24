/** Insert > Forms (content controls) and Review > Protect (Restrict Editing, Mark as Final, Always Open Read-Only). */
import { NodeSelection } from 'prosemirror-state'
import type { CommandDef } from '../registry'
import { can, docState, editingState, exec } from '../focus'
import { docCmd, readOnly, uiCmd } from './common'
import { togglePane } from './formatting'
import { CONTROL_TYPES, type ControlAttrs, type ControlType } from '@core/model/controls'
import { docAttrs } from '@core/model/document'
import { insertContentControl, listControls, removeContentControl, resetControls } from '@core/commands/contentControls'
import { activeRestriction, editAnyway, setMarkedFinal, setReadOnlyRecommended } from '@core/protection'
import { toast, useUi } from '@renderer/state/ui'
import { useEditorView } from '@renderer/editor/viewState'

/** The control that is selected or being filled in. */
export function selectedControl(): { pos: number; attrs: ControlAttrs } | null {
  const s = editingState().selection
  return s instanceof NodeSelection && s.node.type.name === 'content_control' ? { pos: s.from, attrs: s.node.attrs as ControlAttrs } : null
}
const settings = () => docAttrs(docState().doc).settings
const restricted = (): boolean => activeRestriction(docState()) !== null
const typeOf = (arg: unknown): ControlType => CONTROL_TYPES.includes(arg as ControlType) ? arg as ControlType : 'text'

export function protectCommands(): CommandDef[] {
  return [
    docCmd('forms.insert', 'Insert Content Control', arg => insertContentControl(typeOf(arg === 'multiline' ? 'text' : arg), arg === 'multiline' ? { multiLine: true } : {}), { scope: 'text', choices: () => [['text', 'Text'], ['multiline', 'Multi-Line Text'], ['checkbox', 'Check Box'], ['dropdown', 'Drop-Down List'], ['combo', 'Combo Box'], ['date', 'Date Picker']].map(([arg, label]) => ({ label, arg, keywords: 'form field' })), run: arg => {
      const type = typeOf(arg === 'multiline' ? 'text' : arg)
      if (!exec(insertContentControl(type, arg === 'multiline' ? { multiLine: true } : {}), true, 'text')) return
      // A list is of no use without its items.
      if ((type === 'dropdown' || type === 'combo') && editingState() === docState()) { const pos = docState().selection.from - 1; if (docState().doc.nodeAt(pos)?.type.name === 'content_control') useUi.getState().openDialog({ type: 'controlProperties', pos }) }
    } }),
    { id: 'forms.properties', label: 'Properties…', doc: true, scope: 'document', run: () => { const c = selectedControl(); if (c) useUi.getState().openDialog({ type: 'controlProperties', pos: c.pos }) }, enabled: () => !readOnly() && editingState() === docState() && selectedControl() !== null },
    { id: 'forms.remove', label: 'Remove Content Control', doc: true, scope: 'text', run: () => { const c = selectedControl(); if (c) exec(removeContentControl(c.pos), true, 'text') }, enabled: () => { const c = selectedControl(); return !readOnly() && c !== null && !c.attrs.locked } },
    docCmd('forms.reset', 'Clear All Form Fields', () => resetControls, { enabled: () => useEditorView.getState().mode !== 'read' && (activeRestriction(docState()) ?? 'forms') === 'forms' && can(resetControls) }),
    uiCmd('review.restrictEditing', 'Restrict Editing', () => togglePane('restrict'), { checked: () => useUi.getState().rightPane === 'restrict' }),
    uiCmd('review.markFinal', 'Mark as Final', () => {
      const on = !settings().markedFinal
      exec(setMarkedFinal(on), false)
      toast(on ? 'This document is marked as final. Save it to keep the mark.' : 'This document is no longer marked as final.', 5000)
    }, { checked: () => Boolean(settings().markedFinal), enabled: () => !settings().protection }),
    uiCmd('review.readOnlyRecommended', 'Always Open Read-Only', () => {
      const on = !settings().readOnlyRecommended
      exec(setReadOnlyRecommended(on), false)
      toast(on ? 'Readers will be asked to open this document as read-only. Save it to keep this.' : 'This document opens for editing again.', 5000)
    }, { checked: () => Boolean(settings().readOnlyRecommended), enabled: () => !settings().protection }),
    uiCmd('review.editAnyway', 'Edit Anyway', () => { exec(editAnyway) }, { enabled: () => restricted() && can(editAnyway) })
  ]
}
