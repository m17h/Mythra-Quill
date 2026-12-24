/** Insert > Forms: fillable content controls. */
import type { JSX } from 'react'
import { CalendarDays, CopyCheck, Eraser, ListChecks, Settings2, SquareCheck, TextCursorInput, TextSelect } from 'lucide-react'
import { RButton, RDropdown, RStack } from '../controls'
import { AdaptiveGroup as RGroup } from '../AdaptiveRibbon'
import { isEnabled } from '@renderer/commands/registry'

export function FormsGroup(): JSX.Element {
  return <RGroup label="Forms" icon={ListChecks} compact>
    <RDropdown icon={TextCursorInput} label="Text Control" large enabled={() => isEnabled('forms.insert', 'text')} items={() => [{ label: 'Text', command: 'forms.insert', arg: 'text' }, { label: 'Multi-Line Text', command: 'forms.insert', arg: 'multiline' }]} />
    <RButton icon={SquareCheck} label="Check Box" command="forms.insert" arg="checkbox" large />
    <RStack>
      <RButton icon={ListChecks} label="Drop-Down List" command="forms.insert" arg="dropdown" showLabel />
      <RButton icon={TextSelect} label="Combo Box" command="forms.insert" arg="combo" showLabel />
      <RButton icon={CalendarDays} label="Date Picker" command="forms.insert" arg="date" showLabel />
    </RStack>
    <RStack>
      <RButton icon={Settings2} label="Properties" command="forms.properties" showLabel />
      <RButton icon={Eraser} label="Clear Form" command="forms.reset" showLabel title="Clear all form fields" />
      <RButton icon={CopyCheck} label="Restrict Editing" command="review.restrictEditing" showLabel title="Protect the form so people can only fill it in" />
    </RStack>
  </RGroup>
}
