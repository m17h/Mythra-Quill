import { describe, expect, it } from 'vitest'
import { panesToClose } from './room'
const all = { showNavigation: true, rightPane: 'comments' as const, showClaude: true, paneWidth: 300, claudeWidth: 380, composingComment: false }
describe('room for the document', () => {
  it('leaves everything open when there is room', () => { expect(panesToClose(all, 1440, 'claude')).toEqual({}) })
  it('closes the others first, never the pane just opened', () => {
    expect(panesToClose(all, 1100, 'claude')).toEqual({ showNavigation: false })
    expect(panesToClose(all, 900, 'claude')).toEqual({ showNavigation: false, rightPane: null })
    expect(panesToClose({ ...all, showNavigation: false }, 900, 'right')).toEqual({ showClaude: false })
  })
  it('keeps the chat and a comment being written when the window gets smaller', () => { expect(panesToClose({ ...all, composingComment: true }, 800, null)).toEqual({ showNavigation: false }) })
})
