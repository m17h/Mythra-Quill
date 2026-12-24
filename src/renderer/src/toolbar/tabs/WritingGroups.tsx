/** Review: Proofing, Speech and Language groups. Insert: the Quick Parts button. */
import type { JSX } from 'react'
import { BookA, BookText, Calculator, Languages, ListChecks, SpellCheck2, Volume2 } from 'lucide-react'
import { allQuickParts, loadQuickParts } from '@renderer/quickparts/store'
import { isChecked, isEnabled } from '@renderer/commands/registry'
import type { MenuItem } from '@renderer/state/ui'
import { useReadAloud } from '@renderer/readaloud/readAloud'
import { RButton, RDropdown, RStack } from '../controls'
import { AdaptiveGroup as RGroup } from '../AdaptiveRibbon'

const languageMenu = (): MenuItem[] => [
  { label: 'Set Proofing Language…', command: 'review.language' },
  { label: 'Do Not Check Spelling or Grammar', command: 'review.noProofing', checked: isChecked('review.noProofing') },
  { separator: true },
  { label: 'Proofing Options…', command: 'review.autoCorrect', arg: 'proofing' }
]
/** Blocks by category, then the organizer and Save Selection. */
export function quickPartsMenu(): MenuItem[] {
  const blocks = allQuickParts(), categories = [...new Set(blocks.map(b => b.category))]
  const own = blocks.filter(b => !b.builtin).slice(0, 8)
  return [
    ...own.map(b => ({ label: b.name, command: 'insert.quickPart', arg: b.id })),
    ...(own.length ? [{ separator: true }] : []),
    ...categories.map(c => ({ label: c, submenu: blocks.filter(b => b.category === c).map(b => ({ label: b.name, command: 'insert.quickPart', arg: b.id })) })),
    { separator: true },
    { label: 'Building Blocks Organizer…', command: 'insert.quickParts' },
    { label: 'Save Selection to Quick Part Gallery…', command: 'insert.saveQuickPart', disabled: !isEnabled('insert.saveQuickPart') }
  ]
}
export function QuickPartsButton(): JSX.Element {
  void loadQuickParts()
  return <RDropdown icon={BookText} label="Quick Parts" large items={quickPartsMenu} title="Quick Parts and AutoText" />
}
export function WritingGroups(): JSX.Element {
  useReadAloud(s => s.open) // pressed state
  return <>
    <RGroup label="Proofing" icon={SpellCheck2} compact>
      <RButton icon={SpellCheck2} label="Editor" command="review.spelling" large />
      <RStack>
        <RButton icon={BookA} label="Thesaurus" command="review.thesaurus" showLabel />
        <RButton icon={Calculator} label="Word Count" command="review.wordCount" showLabel />
        <RButton icon={ListChecks} label="AutoCorrect" command="review.autoCorrect" showLabel />
      </RStack>
    </RGroup>
    <RGroup label="Speech" icon={Volume2}><RButton icon={Volume2} label="Read Aloud" command="review.readAloud" large /></RGroup>
    <RGroup label="Language" icon={Languages}><RDropdown icon={Languages} label="Language" large items={languageMenu} /></RGroup>
  </>
}
