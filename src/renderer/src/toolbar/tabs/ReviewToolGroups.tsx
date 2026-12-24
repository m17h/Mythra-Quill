/** Review tab groups for Claude, the Accessibility Checker and Compare. */
import type { JSX } from 'react'
import { Accessibility, FileDiff, Sparkles, SpellCheck2, TextQuote } from 'lucide-react'
import { ClaudeLogo } from '@renderer/claude/ClaudeLogo'
import { claudeItems } from '@renderer/claude/quick/actions'
import type { MenuItem } from '@renderer/state/ui'
import { AdaptiveGroup as RGroup } from '../AdaptiveRibbon'
import { RButton, RDropdown, RSplit, RStack } from '../controls'

const compareItems = (): MenuItem[] => [{ label: 'Compare…', command: 'review.compare' }, { label: 'Combine…', command: 'review.combine' }]
export function ClaudeWritingGroup(): JSX.Element {
  return <RGroup label="Claude" icon={ClaudeLogo} priority={-1} compact>
    <RSplit icon={ClaudeLogo} label="Write with Claude" command="claude.write" large items={claudeItems} />
    <RStack>
      <RButton icon={Sparkles} label="Improve" command="claude.improve" showLabel />
      <RButton icon={SpellCheck2} label="Fix Mistakes" command="claude.proofread" showLabel />
      <RButton icon={TextQuote} label="Summarize" command="claude.summarise" showLabel />
    </RStack>
  </RGroup>
}
export function AccessibilityGroup(): JSX.Element {
  return <RGroup label="Accessibility" icon={Accessibility} priority={-1} compact><RButton icon={Accessibility} label="Check Accessibility" command="review.accessibility" large /></RGroup>
}
export function CompareGroup(): JSX.Element {
  return <RGroup label="Compare" icon={FileDiff} priority={-1} compact><RDropdown icon={FileDiff} label="Compare" large items={compareItems} title="Compare or combine two documents" /></RGroup>
}
