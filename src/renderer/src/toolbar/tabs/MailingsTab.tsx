/** Mailings tab: from the recipient list to the finished letters, in Word's order. */
import { useEffect, useState, type JSX } from 'react'
import {
  Mail, Tags, Files, Users, UserRoundPen, Highlighter, MapPinHouse, Hand, TextCursorInput, Split, Link2, RefreshCw, ScanEye,
  ChevronFirst, ChevronLast, ChevronLeft, ChevronRight, MailCheck
} from 'lucide-react'
import { useMailings } from '@renderer/mailings/store'
import { run } from '@renderer/commands/registry'
import type { MenuItem } from '@renderer/state/ui'
import { focusEditor } from '@renderer/commands/focus'
import { RButton, RDropdown, RSplit, RStack } from '../controls'
import { AdaptiveGroup as RGroup } from '../AdaptiveRibbon'

const sep: MenuItem = { separator: true }
const startMenu = (): MenuItem[] => {
  const kind = useMailings.getState().kind
  const item = (label: string, arg: string): MenuItem => ({ label, command: 'mailings.start', arg, checked: kind === arg })
  return [item('Letters', 'letters'), item('Envelopes…', 'envelopes'), item('Labels…', 'labels'), item('Directory', 'directory'), sep, { label: 'Normal Word Document', command: 'mailings.start', arg: 'normal', checked: kind === null }]
}
const recipientsMenu = (): MenuItem[] => {
  const { remembered, list } = useMailings.getState()
  return [
    ...(remembered && !list ? [{ label: remembered.missing ? `${remembered.name} (not found)` : `Use “${remembered.name}” Again`, command: 'mailings.reconnect', disabled: remembered.missing }, sep] : []),
    { label: 'Type a New List…', command: 'mailings.newList' }, { label: 'Use an Existing List…', command: 'mailings.useList' }
  ]
}
const fieldMenu = (): MenuItem[] => {
  const list = useMailings.getState().list
  if (!list) return [{ label: 'Choose a recipient list first', disabled: true }, sep, ...recipientsMenu()]
  return [...list.fields.map(f => ({ label: f, command: 'mailings.insertField', arg: f })), sep, { label: 'More Options…', command: 'mailings.insertField' }]
}
const rulesMenu = (): MenuItem[] => [
  { label: 'If…Then…Else…', command: 'mailings.rule', arg: 'if' }, { label: 'Skip Record If…', command: 'mailings.rule', arg: 'skip' }, { label: 'Next Record', command: 'mailings.rule', arg: 'next' }, sep,
  { label: 'Merge Record #', command: 'mailings.rule', arg: 'record' }, { label: 'Merge Sequence #', command: 'mailings.rule', arg: 'sequence' }
]
const finishMenu = (): MenuItem[] => [
  { label: 'Edit Individual Documents…', command: 'mailings.finish', arg: 'document' }, { label: 'Print Documents…', command: 'mailings.finish', arg: 'printer' }, { label: 'Save as Separate Files…', command: 'mailings.finish', arg: 'files' }
]

function RecordNavigator(): JSX.Element {
  const index = useMailings(s => s.index), count = useMailings(s => s.count)
  const [text, setText] = useState<string | null>(null)
  useEffect(() => setText(null), [index])
  const go = () => { const n = Number(text); if (text !== null && Number.isInteger(n) && n > 0) run('mailings.goTo', n - 1); setText(null) }
  return <RStack>
    <div className="rb-row merge-nav" role="group" aria-label="Preview record">
      <RButton icon={ChevronFirst} label="First Record" command="mailings.goTo" arg="first" />
      <RButton icon={ChevronLeft} label="Previous Record" command="mailings.goTo" arg="previous" />
      <input aria-label={`Record number, of ${count}`} title="Go to record" inputMode="numeric" disabled={!count} value={text ?? (count ? String(index + 1) : '')} onFocus={e => e.currentTarget.select()} onChange={e => setText(e.target.value)} onBlur={go}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); go(); focusEditor() } else if (e.key === 'Escape') { e.preventDefault(); setText(null); focusEditor() } }} />
      <RButton icon={ChevronRight} label="Next Record" command="mailings.goTo" arg="next" />
      <RButton icon={ChevronLast} label="Last Record" command="mailings.goTo" arg="last" />
    </div>
    <span className="merge-count muted small" role="status">{count ? `${count.toLocaleString()} recipient${count === 1 ? '' : 's'}` : 'No recipients'}</span>
  </RStack>
}

export function MailingsTab(): JSX.Element {
  return <>
    <RGroup label="Create" icon={Mail} compact>
      <RButton icon={Mail} label="Envelopes" command="mailings.envelopes" large />
      <RButton icon={Tags} label="Labels" command="mailings.labels" large />
    </RGroup>
    <RGroup label="Start Mail Merge" icon={Files} priority={-1} compact>
      <RDropdown icon={Files} label="Start Mail Merge" large items={startMenu} />
      <RDropdown icon={Users} label="Select Recipients" large items={recipientsMenu} />
      <RButton icon={UserRoundPen} label="Edit Recipient List" command="mailings.editList" large />
    </RGroup>
    <RGroup label="Write & Insert Fields" icon={TextCursorInput} priority={-1} compact>
      <RButton icon={MapPinHouse} label="Address Block" command="mailings.addressBlock" large />
      <RButton icon={Hand} label="Greeting Line" command="mailings.greetingLine" large />
      <RSplit icon={TextCursorInput} label="Insert Merge Field" command="mailings.insertField" large items={fieldMenu} />
      <RStack>
        <RDropdown icon={Split} label="Rules" showLabel items={rulesMenu} />
        <RButton icon={Link2} label="Match Fields" command="mailings.matchFields" showLabel />
        <RButton icon={RefreshCw} label="Update Labels" command="mailings.updateLabels" showLabel />
      </RStack>
      <RButton icon={Highlighter} label="Highlight Merge Fields" command="mailings.highlight" large />
    </RGroup>
    <RGroup label="Preview Results" icon={ScanEye} priority={-1}>
      <RButton icon={ScanEye} label="Preview Results" command="mailings.preview" large />
      <RecordNavigator />
    </RGroup>
    <RGroup label="Finish" icon={MailCheck} priority={-1}>
      <RDropdown icon={MailCheck} label="Finish & Merge" large items={finishMenu} />
    </RGroup>
  </>
}
