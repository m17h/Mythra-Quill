// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { documentFromText } from '@core/model/document'
import { useDoc } from '@renderer/state/doc'
import { checkNow, installAccessibilityChecker, useAccessibility } from './checker'

afterEach(() => vi.useRealTimers())
describe('background accessibility check', () => {
  it('runs once after typing stops, and keeps the list when nothing changed', () => {
    vi.useFakeTimers(); useDoc.getState().setDocument(documentFromText('One\n\n\n\nTwo'))
    const off = installAccessibilityChecker(), type = () => useDoc.getState().dispatch(useDoc.getState().state.tr.insertText('x', 2))
    type(); vi.advanceTimersByTime(600); type(); expect(useAccessibility.getState().doc).toBeNull()
    vi.advanceTimersByTime(6000); const { issues, doc } = useAccessibility.getState(); expect(doc).toBe(useDoc.getState().state.doc); expect(issues.map(i => i.rule)).toContain('blankParagraphs')
    useDoc.getState().dispatch(useDoc.getState().state.tr.setSelection(useDoc.getState().state.selection)); checkNow(); expect(useAccessibility.getState().issues).toBe(issues)
    off(); type(); vi.advanceTimersByTime(9000); expect(useAccessibility.getState().doc).toBe(doc)
  })
})
