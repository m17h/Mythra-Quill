import type { JSX } from 'react'
import { Accessibility } from 'lucide-react'
import { ACCESSIBILITY_RULES } from '@core/accessibility'
import { run } from '@renderer/commands/registry'
import { useAccessibility } from './checker'

/** Status bar: "Accessibility: Good to go", or that there is something to look at. Tips alone don't raise it. */
export function AccessibilityStatus(): JSX.Element {
  const count = useAccessibility(s => s.issues.filter(i => ACCESSIBILITY_RULES[i.rule].severity !== 'tip').length)
  const text = count ? 'Accessibility: Investigate' : 'Accessibility: Good to go'
  return <button type="button" className="sb-item sb-a11y" title={count ? `${count} accessibility ${count === 1 ? 'problem' : 'problems'}. Click to see ${count === 1 ? 'it' : 'them'}` : 'No accessibility problems found. Click to open the checker'} onClick={() => run('review.accessibility')}><Accessibility size={13} /> <span>{text}</span></button>
}
