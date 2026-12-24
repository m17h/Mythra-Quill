/** Checks accessibility in idle time, a moment after typing stops. Paragraph and table results are cached in core. */
import { create } from 'zustand'
import type { Node as PMNode } from 'prosemirror-model'
import { checkAccessibility, type AccessibilityIssue } from '@core/accessibility'
import { useDoc } from '@renderer/state/doc'

export const useAccessibility = create<{ issues: AccessibilityIssue[]; doc: PMNode | null }>(() => ({ issues: [], doc: null }))
const DELAY = 1200
type Idle = { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }

export function checkNow(): AccessibilityIssue[] {
  const { doc } = useDoc.getState().state, now = useAccessibility.getState()
  if (now.doc === doc) return now.issues
  const issues = checkAccessibility(doc)
  // The same list keeps its identity, so typing re-renders neither the pane nor the status bar.
  const same = issues.length === now.issues.length && issues.every((x, i) => { const y = now.issues[i]; return x.id === y.id && x.from === y.from && x.to === y.to && x.detail === y.detail && x.fix === y.fix })
  useAccessibility.setState({ issues: same ? now.issues : issues, doc })
  return issues
}
export function installAccessibilityChecker(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  const later = (): void => { if (timer) clearTimeout(timer); timer = setTimeout(() => { timer = undefined; const idle = (window as Idle).requestIdleCallback; if (idle) idle(checkNow, { timeout: 4000 }); else checkNow() }, DELAY) }
  later()
  const off = useDoc.subscribe((s, prev) => { if (s.state.doc !== prev.state.doc) later() })
  return () => { off(); if (timer) clearTimeout(timer) }
}
