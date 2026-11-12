// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest'
import { openMenuAt, useUi } from './ui'

afterEach(() => useUi.getState().set({ menu: null, popup: null }))

it('clicking the button that opened a menu closes it instead of reopening it', () => {
  const button = document.createElement('button'), other = document.createElement('button')
  openMenuAt(button, [{ label: 'One' }])
  expect(useUi.getState().menu?.opener).toBe(button)
  openMenuAt(button, [{ label: 'One' }])
  expect(useUi.getState().menu).toBeNull()
  openMenuAt(button, [{ label: 'One' }]); openMenuAt(other, [{ label: 'Two' }])
  expect(useUi.getState().menu?.opener).toBe(other)
})
