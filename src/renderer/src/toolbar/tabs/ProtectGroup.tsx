/** Review > Protect. */
import type { JSX } from 'react'
import { BadgeCheck, FileLock2, ShieldCheck } from 'lucide-react'
import { RButton, RDropdown } from '../controls'
import { AdaptiveGroup as RGroup } from '../AdaptiveRibbon'
import { isChecked, isEnabled } from '@renderer/commands/registry'

export function ProtectGroup(): JSX.Element {
  return <RGroup label="Protect" icon={ShieldCheck} priority={-1} compact>
    <RDropdown icon={BadgeCheck} label="Protect Document" large items={() => [['review.markFinal', 'Mark as Final'], ['review.readOnlyRecommended', 'Always Open Read-Only']].map(([command, label]) => ({ label, command, checked: isChecked(command), disabled: !isEnabled(command) }))} />
    <RButton icon={FileLock2} label="Restrict Editing" command="review.restrictEditing" large />
  </RGroup>
}
