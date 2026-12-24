/** Right-click on a ribbon or title bar control: add it to the Quick Access Toolbar, change its shortcut. */
import { DEFAULT_QAT, useSettings } from '@renderer/state/settings'
import { useUi, type MenuItem } from '@renderer/state/ui'
import { run } from '@renderer/commands/registry'
import { bindingId } from '@renderer/commands/shortcuts'
import { commandTitle, plainLabel } from '@renderer/commands/commandInfo'

export const inQat = (id: string): boolean => useSettings.getState().qat.includes(id)
export function setQat(qat: string[]): void { useSettings.getState().update({ qat }) }
export function toggleQat(id: string): void {
  const { qat } = useSettings.getState()
  setQat(qat.includes(id) ? qat.filter(x => x !== id) : [...qat, id])
}
export const resetQat = (): void => setQat(DEFAULT_QAT)

/** Toolbar id of a control (`data-command`, with its argument), or null for controls that open a menu only. */
export function controlId(el: Element | null): string | null {
  const host = el?.closest<HTMLElement>('[data-command]')
  if (!host) return null
  const { command, arg } = host.dataset
  return command ? bindingId(command, arg === undefined ? undefined : JSON.parse(arg) as unknown) : null
}

export function installRibbonMenu(): () => void {
  const onMenu = (e: MouseEvent): void => {
    const t = e.target as Element | null
    if (!t?.closest?.('.ribbon, .titlebar, .rb-group-popup') || t.closest('input:not([type="checkbox"]), [contenteditable]')) return
    e.preventDefault()
    const id = controlId(t), collapsed = useUi.getState().ribbonCollapsed
    const items: MenuItem[] = [
      ...(id ? [{ label: plainLabel(commandTitle(id.split('#')[0])), heading: true }] : []),
      { label: id && inQat(id) ? 'Remove from Quick Access Toolbar' : 'Add to Quick Access Toolbar', disabled: !id, action: () => { if (id) toggleQat(id) } },
      { label: 'Customize Quick Access Toolbar…', command: 'app.customizeToolbar' },
      { separator: true },
      { label: id ? 'Change Keyboard Shortcut…' : 'Customize Keyboard Shortcuts…', action: () => { if (id) useUi.getState().openDialog({ type: 'customize', tab: 'keyboard', command: id }); else run('app.customizeKeyboard') } },
      { separator: true },
      { label: collapsed ? 'Show the Ribbon' : 'Collapse the Ribbon', command: 'view.toggleRibbon' }
    ]
    useUi.getState().set({ menu: { x: e.clientX, y: e.clientY, items } })
  }
  document.addEventListener('contextmenu', onMenu)
  return () => document.removeEventListener('contextmenu', onMenu)
}
