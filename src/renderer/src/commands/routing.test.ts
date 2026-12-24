// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { getCommand, isChecked, isEnabled, register, run, setErrorReporter, unregisterAll } from './registry'
import { routeCommand, type RouteEnv } from './router'
import { findShortcut, matches, SHORTCUTS, type KeyLike } from './keyboard'

afterEach(() => unregisterAll())

const key = (k: Partial<KeyLike>): KeyLike => ({ key: '', code: '', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...k })

describe('command registry', () => {
  it('runs enabled commands and refuses disabled ones', () => {
    const fn = vi.fn()
    let enabled = true
    register([{ id: 'x.a', label: 'A', run: fn, enabled: () => enabled }])
    expect(run('x.a', 5)).toBe(true)
    expect(fn).toHaveBeenCalledWith(5)
    enabled = false
    expect(isEnabled('x.a')).toBe(false)
    expect(run('x.a')).toBe(false)
    expect(fn).toHaveBeenCalledTimes(1)
    expect(run('x.missing')).toBe(false)
  })
  it('reports thrown errors and checked state', () => {
    const report = vi.fn()
    setErrorReporter(report)
    register([{ id: 'x.boom', label: 'Boom', run: () => { throw new Error('nope') }, checked: () => true }])
    run('x.boom')
    expect(report).toHaveBeenCalledWith('x.boom', 'nope')
    expect(isChecked('x.boom')).toBe(true)
    expect(isEnabled('x.nothing')).toBe(false)
  })
})

describe('app command routing (ARCHITECTURE keyboard routing)', () => {
  const env = (active: Element | null, modalOpen = false): RouteEnv & { native: string[] } => {
    const native: string[] = []
    return { active, modalOpen, native, execNative: op => native.push(op) }
  }
  const setup = () => {
    const undo = vi.fn(), bold = vi.fn(), zoom = vi.fn()
    register([
      { id: 'edit.undo', label: 'Undo', doc: true, run: undo },
      { id: 'format.bold', label: 'Bold', doc: true, run: bold },
      { id: 'view.zoomIn', label: 'Zoom', run: zoom },
      { id: 'file.pageSetup', label: 'Page Setup', run: zoom }
    ])
    return { undo, bold, zoom }
  }
  it('sends edit commands to a focused text field natively, never to the document', () => {
    const { undo } = setup()
    const input = document.createElement('input'); document.body.append(input)
    const e = env(input)
    expect(routeCommand('edit.undo', e)).toBe('native')
    expect(e.native).toEqual(['undo'])
    expect(undo).not.toHaveBeenCalled()
  })
  it('sends edit commands to the document when the editor (or nothing) has focus', () => {
    const { undo } = setup()
    const pm = document.createElement('div'); pm.className = 'ProseMirror'; pm.contentEditable = 'true'
    const inner = document.createElement('p'); pm.append(inner); document.body.append(pm)
    const e = env(inner)
    expect(routeCommand('edit.undo', e)).toBe('command')
    expect(undo).toHaveBeenCalledTimes(1)
    expect(e.native).toEqual([])
    expect(routeCommand('edit.undo', env(document.body))).toBe('command')
  })
  it('does not apply formatting while typing in a dialog / Claude composer', () => {
    const { bold, zoom } = setup()
    const ta = document.createElement('textarea'); document.body.append(ta)
    expect(routeCommand('format.bold', env(ta))).toBe('ignored')
    expect(routeCommand('format.bold', env(document.body, true))).toBe('ignored')
    expect(bold).not.toHaveBeenCalled()
    expect(routeCommand('view.zoomIn', env(ta))).toBe('command')
    expect(zoom).toHaveBeenCalled()
  })
  it('leaves file.* to the IO handler except chrome-owned dialogs', () => {
    const { zoom } = setup()
    expect(routeCommand('file.save', env(null))).toBe('ignored')
    expect(routeCommand('file.pageSetup', env(null))).toBe('command')
    expect(zoom).toHaveBeenCalledTimes(1)
    expect(routeCommand('nope.nothing', env(null))).toBe('unknown')
  })
})

describe('keyboard shortcuts (Mod = Cmd on macOS, Ctrl elsewhere)', () => {
  it('maps Ctrl+Alt+1 on Windows and Cmd+Alt+1 on macOS to Heading 1', () => {
    expect(findShortcut(key({ key: '1', code: 'Digit1', ctrlKey: true, altKey: true }), false)?.command).toBe('format.heading1')
    expect(findShortcut(key({ key: '¡', code: 'Digit1', metaKey: true, altKey: true }), true)?.command).toBe('format.heading1')
    expect(findShortcut(key({ key: '1', code: 'Digit1', ctrlKey: true, altKey: true }), true)).toBeUndefined()
    expect(findShortcut(key({ key: '1', code: 'Digit1', metaKey: true, altKey: true }), false)).toBeUndefined()
  })
  it('distinguishes line spacing, Normal style and hanging indent', () => {
    expect(findShortcut(key({ key: '2', code: 'Digit2', ctrlKey: true }), false)).toMatchObject({ command: 'format.lineSpacing', arg: 2 })
    expect(findShortcut(key({ key: '5', code: 'Digit5', ctrlKey: true }), false)).toMatchObject({ command: 'format.lineSpacing', arg: 1.5 })
    expect(findShortcut(key({ key: 'N', code: 'KeyN', ctrlKey: true, shiftKey: true }), false)?.command).toBe('format.normal')
    expect(findShortcut(key({ key: 't', code: 'KeyT', ctrlKey: true }), false)?.command).toBe('format.hangingIndent')
    expect(findShortcut(key({ key: 'T', code: 'KeyT', ctrlKey: true, shiftKey: true }), false)?.command).toBe('format.removeHangingIndent')
  })
  it('respects platform-only shortcuts', () => {
    const pasteFmtMac = key({ key: 'v', code: 'KeyV', metaKey: true, shiftKey: true })
    expect(findShortcut(pasteFmtMac, true)?.command).toBe('edit.pasteFormat')
    expect(findShortcut(key({ key: 'v', code: 'KeyV', ctrlKey: true, shiftKey: true }), false)?.command).toBe('edit.pasteFormat')
    expect(findShortcut(key({ key: 'c', code: 'KeyC', ctrlKey: true, shiftKey: true }), false)?.command).toBe('edit.copyFormat')
    expect(findShortcut(key({ key: 'F1', code: 'F1', ctrlKey: true }), false)?.command).toBe('view.toggleRibbon')
    expect(findShortcut(key({ key: 'r', code: 'KeyR', metaKey: true, altKey: true }), true)?.command).toBe('view.toggleRibbon')
  })
  it('matches letters by code when Alt changes the produced character', () => {
    expect(matches({ key: 'c', mod: true, alt: true, command: 'x' }, key({ key: '©', code: 'KeyC', ctrlKey: true, altKey: true }), false)).toBe(true)
  })
  it('never requires the other platform modifier', () => {
    expect(findShortcut(key({ key: '1', code: 'Digit1', ctrlKey: true, metaKey: true, altKey: true }), false)).toBeUndefined()
  })
  it('has no duplicate bindings per platform', () => {
    const seen = new Set<string>()
    for (const s of SHORTCUTS) {
      for (const plat of s.platform ? [s.platform] : ['mac', 'win']) {
        const id = `${plat}:${s.key}:${Boolean(s.mod)}:${Boolean(s.shift)}:${Boolean(s.alt)}:${Boolean(s.ctrl)}`
        expect(seen.has(id), id).toBe(false)
        seen.add(id)
      }
    }
  })
  it('only references registered command ids', async () => {
    const { registerAllCommands } = await import('./actions')
    registerAllCommands()
    for (const s of SHORTCUTS) expect(getCommand(s.command), s.command).toBeDefined()
  })
})
