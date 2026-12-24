/** Mailings tab: recipients, merge fields, preview, finishing, envelopes and labels. */
import type { CommandDef } from '../registry'
import { can, docState, exec } from '../focus'
import { readOnly, uiCmd } from './common'
import { insertMergeField } from '@core/api/forms'
import { mergeFieldCode } from '@core/mailmerge/fields'
import { hasMergeFields, type MergeKind } from '@core/mailmerge/merge'
import { updateLabels } from '@core/mailmerge/stationery'
import { toast, useUi, type DialogState } from '@renderer/state/ui'
import { useMailings } from '@renderer/mailings/store'

const actions = () => import('@renderer/mailings/actions')
const open = (d: DialogState) => useUi.getState().openDialog(d)
const list = () => useMailings.getState().list
const canInsert = () => !readOnly() && can(insertMergeField('NEXT'), 'text')
/** A command that needs a list first says so instead of being greyed out without a reason. */
const needList = (run: () => void | Promise<void>) => () => {
  if (list()) return run()
  open({ type: 'message', title: 'Mail Merge', message: 'Choose who gets this document first. You can type a new list or use an existing file (.csv, .xlsx or .json).', buttons: ['Use an Existing List', 'Type a New List', 'Cancel'], onResult: b => { if (b === 'Use an Existing List') void actions().then(a => a.chooseList()).catch(e => toast(e instanceof Error ? e.message : String(e), 7000)); else if (b === 'Type a New List') setTimeout(() => open({ type: 'recipients', mode: 'new' }), 0) } })
}
const insert = (code: string) => { exec(insertMergeField(code), true, 'text') }
const field = (id: string, label: string, run: (arg?: unknown) => void): CommandDef => ({ id, label, doc: true, scope: 'text', run, enabled: canInsert })

export function mailingsCommands(): CommandDef[] {
  return [
    { id: 'mailings.start', label: 'Start Mail Merge', run: arg => {
      if (arg === 'envelopes' || arg === 'labels') open({ type: arg, merge: true })
      else return actions().then(a => a.setKind(arg === 'normal' ? null : (arg as MergeKind | undefined) ?? 'letters'))
    }, enabled: arg => arg === 'normal' || !readOnly() },
    uiCmd('mailings.newList', 'Type a New List…', () => open({ type: 'recipients', mode: 'new' })),
    { id: 'mailings.useList', label: 'Use an Existing List…', run: () => actions().then(a => a.chooseList()) },
    { id: 'mailings.reconnect', label: 'Use the Last List Again', run: () => actions().then(a => a.reconnect()), enabled: () => Boolean(useMailings.getState().remembered) && !list() },
    uiCmd('mailings.editList', 'Edit Recipient List…', () => open({ type: 'recipients', mode: 'edit' }), { enabled: () => Boolean(list()) }),
    uiCmd('mailings.highlight', 'Highlight Merge Fields', () => useMailings.setState(s => ({ highlight: !s.highlight })), { checked: () => useMailings.getState().highlight }),
    field('mailings.addressBlock', 'Address Block…', () => open({ type: 'addressBlock' })),
    field('mailings.greetingLine', 'Greeting Line…', () => open({ type: 'greetingLine' })),
    field('mailings.insertField', 'Insert Merge Field', arg => { if (typeof arg === 'string') insert(mergeFieldCode(arg)); else void needList(() => open({ type: 'mergeField' }))() }),
    field('mailings.rule', 'Rules', arg => { if (arg === 'next') insert('NEXT'); else if (arg === 'record') insert('MERGEREC'); else if (arg === 'sequence') insert('MERGESEQ'); else void needList(() => open({ type: 'mergeRule', rule: arg === 'skip' ? 'skip' : 'if' }))() }),
    uiCmd('mailings.matchFields', 'Match Fields…', () => open({ type: 'matchFields' }), { enabled: () => Boolean(list()) }),
    { id: 'mailings.updateLabels', label: 'Update Labels', doc: true, run: () => { exec(updateLabels) }, enabled: () => !readOnly() && useMailings.getState().kind === 'labels' && can(updateLabels) },
    { id: 'mailings.preview', label: 'Preview Results', run: needList(() => actions().then(a => a.setPreview(!useMailings.getState().preview))), checked: () => useMailings.getState().preview },
    { id: 'mailings.goTo', label: 'Go to Record', run: arg => actions().then(a => {
      const { index, count } = useMailings.getState()
      a.goToRecord(arg === 'first' ? 0 : arg === 'last' ? count - 1 : arg === 'next' ? index + 1 : arg === 'previous' ? index - 1 : Number(arg))
    }), enabled: arg => { const { index, count } = useMailings.getState(); return count > 0 && (arg === 'first' || arg === 'previous' ? index > 0 : arg === 'last' || arg === 'next' ? index < count - 1 : true) } },
    { id: 'mailings.finish', label: 'Finish & Merge', run: arg => needList(() => {
      if (!hasMergeFields(docState().doc)) { toast('The document has no merge fields yet. Add them with Insert Merge Field, Address Block or Greeting Line.', 6000); return }
      if (!useMailings.getState().count) { toast('No recipients are included. Check Edit Recipient List.', 6000); return }
      open({ type: 'mergeFinish', to: arg === 'files' || arg === 'printer' ? arg : 'document' })
    })() },
    uiCmd('mailings.envelopes', 'Envelopes…', () => open({ type: 'envelopes' })),
    uiCmd('mailings.labels', 'Labels…', () => open({ type: 'labels' }))
  ]
}
