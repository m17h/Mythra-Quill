// @vitest-environment jsdom
/** File › Options › Reduce animations: persisted, mirrored onto <html data-reduce-motion> at startup and on change. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadSettings } from './settings'

const storage = (v: unknown): Pick<Storage, 'getItem'> => ({ getItem: () => (v === undefined ? null : JSON.stringify(v)) })

afterEach(() => {
  localStorage.clear()
  document.documentElement.removeAttribute('data-reduce-motion')
  vi.resetModules()
})

describe('reduceMotion setting', () => {
  it('defaults to off and only accepts booleans', () => {
    expect(loadSettings(storage(undefined)).reduceMotion).toBe(false)
    expect(loadSettings(storage({ reduceMotion: true })).reduceMotion).toBe(true)
    expect(loadSettings(storage({ reduceMotion: 'yes' })).reduceMotion).toBe(false)
  })

  it('persists and toggles the data-reduce-motion attribute when changed', async () => {
    const { useSettings } = await import('./settings')
    expect(document.documentElement.hasAttribute('data-reduce-motion')).toBe(false)
    useSettings.getState().update({ reduceMotion: true })
    expect(document.documentElement.hasAttribute('data-reduce-motion')).toBe(true)
    expect(JSON.parse(localStorage.getItem('quill.settings')!).reduceMotion).toBe(true)
    useSettings.getState().update({ userName: 'Someone' })
    expect(document.documentElement.hasAttribute('data-reduce-motion')).toBe(true)
    useSettings.getState().update({ reduceMotion: false })
    expect(document.documentElement.hasAttribute('data-reduce-motion')).toBe(false)
  })

  it('applies the saved preference at startup', async () => {
    localStorage.setItem('quill.settings', JSON.stringify({ reduceMotion: true }))
    await import('./settings')
    expect(document.documentElement.hasAttribute('data-reduce-motion')).toBe(true)
  })
})
