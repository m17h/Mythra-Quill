// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { assignKeys, conflictOf, currentShortcuts, defaultKeys, fromAccelerator, keysFor, keysFromEvent, keysOf, keysProblem, loadOverrides, parseKeys, resetAllKeys, resetKeys, shortcutFor, useShortcuts } from './shortcuts'
import { findShortcut, SHORTCUTS, type KeyLike } from './keyboard'

const key = (k: Partial<KeyLike>): KeyLike => ({ key: '', code: '', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...k })
beforeEach(() => { localStorage.clear(); useShortcuts.setState({ overrides: {}, menu: { 'format.bold': 'Mod+B', 'file.save': 'Mod+S', 'app.search': 'Alt+Q' } }) })

describe('key notation', () => {
  it('goes back and forth for every built-in shortcut', () => {
    for (const s of SHORTCUTS) expect(keysOf(parseKeys(keysOf(s))), keysOf(s)).toBe(keysOf(s))
  })
  it('reads presses by position for digits and letters', () => {
    expect(keysFromEvent(key({ key: 'k', code: 'KeyK', ctrlKey: true, shiftKey: true }), false)).toBe('Mod+Shift+K')
    expect(keysFromEvent(key({ key: '!', code: 'Digit1', ctrlKey: true, shiftKey: true }), false)).toBe('Mod+Shift+1')
    expect(keysFromEvent(key({ key: 'k', code: 'KeyK', ctrlKey: true, metaKey: true }), true)).toBe('Mod+Ctrl+K')
    expect(keysFromEvent(key({ key: 'Control', code: 'ControlLeft', ctrlKey: true }), false)).toBeNull()
  })
  it('understands the menu accelerators of both systems', () => {
    expect(fromAccelerator('CmdOrCtrl+Shift+E', false)).toBe('Mod+Shift+E')
    expect(fromAccelerator('Ctrl+Cmd+F', true)).toBe('Mod+Ctrl+F')
    expect(fromAccelerator('CmdOrCtrl+Return', true)).toBe('Mod+Enter')
  })
  it('refuses keys that type or that editing needs', () => {
    expect(keysProblem('K')).toBeTruthy()
    expect(keysProblem('Shift+K')).toBeTruthy()
    expect(keysProblem('Mod+C')).toContain('basic editing')
    expect(keysProblem('Alt+F4')).toContain('Windows')
    expect(keysProblem('Mod+Shift+K')).toBeNull()
    expect(keysProblem('F7')).toBeNull()
  })
})

describe('own shortcuts', () => {
  it('assigning takes the keys away from the command that had them, and reset gives them back', () => {
    expect(conflictOf('Mod+B', 'x.y')).toBe('format.bold')
    assignKeys('review.wordCount', ['Mod+B'])
    expect(keysFor('review.wordCount')).toEqual(['Mod+B'])
    expect(keysFor('format.bold')).not.toContain('Mod+B')
    expect(findShortcut(key({ key: 'b', code: 'KeyB', ctrlKey: true }), false)?.command).toBe('review.wordCount')
    resetKeys('format.bold')
    expect(keysFor('format.bold')).toContain('Mod+B')
    expect(keysFor('review.wordCount')).not.toContain('Mod+B')
    resetAllKeys()
    expect(useShortcuts.getState().overrides).toEqual({})
  })
  it('is saved on this computer and survives broken storage', () => {
    assignKeys('review.wordCount', ['Mod+Alt+Shift+W'])
    expect(loadOverrides()['review.wordCount']).toEqual(['Mod+Alt+Shift+W'])
    expect(loadOverrides({ getItem: () => '{oops' })).toEqual({})
    expect(loadOverrides({ getItem: () => '{"a":"b","c":[1]}' })).toEqual({})
  })
  it('works for a command with a value, such as a style', () => {
    assignKeys('format.style#"Title"', ['Mod+Alt+Shift+T'])
    expect(findShortcut(key({ key: 'T', code: 'KeyT', ctrlKey: true, altKey: true, shiftKey: true }), false)).toMatchObject({ command: 'format.style', arg: 'Title' })
    expect(shortcutFor('format.style', 'Title')).toBe('Mod+Alt+Shift+T')
  })
  it('a removed shortcut no longer fires', () => {
    const [id, keys] = [...defaultKeys(false)].find(([i]) => SHORTCUTS.some(s => s.command === i && !s.platform))!
    assignKeys(id, [])
    expect(currentShortcuts(false).some(s => s.command === id && s.arg === undefined)).toBe(false)
    expect(keys.length).toBeGreaterThan(0)
  })
})
