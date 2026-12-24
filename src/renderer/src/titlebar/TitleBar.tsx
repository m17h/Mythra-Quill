/** Title bar: Quick Access Toolbar (customizable), document title, Claude toggle. */
import { useRef, type ComponentType, type JSX } from 'react'
import { ChevronDown, FilePlus, FolderOpen, Printer, Redo2, Save, Search, SpellCheck2, Undo2, Table, Eye } from 'lucide-react'
import { ClaudeLogo } from '@renderer/claude/ClaudeLogo'
import { documentTitle, useDoc } from '@renderer/state/doc'
import { isMac, openMenuAt, shortcutLabel, useUi, type MenuItem } from '@renderer/state/ui'
import { DEFAULT_QAT, useSettings } from '@renderer/state/settings'
import { getCommand, run } from '@renderer/commands/registry'
import { focusEditor } from '@renderer/commands/focus'
import { fileCommand } from '@renderer/util/native'
import { tip } from '@renderer/toolbar/controls'
import { useCommandEnabled } from '@renderer/toolbar/commandState'
import { AutoSaveSwitch } from './AutoSaveSwitch'
import { commandTitle, plainLabel } from '@renderer/commands/commandInfo'
import { commandIcon } from '@renderer/commands/icons'
import { parseBinding } from '@renderer/commands/shortcuts'
import { SearchButton } from './SearchButton'

type Icon = ComponentType<{ size?: number; strokeWidth?: number }>
/** Commands available in the Quick Access Toolbar. file.* ids go to the IO handler. */
export const QAT_ITEMS: Record<string, { label: string; icon: Icon; shortcut?: string }> = {
  'file.new': { label: 'New', icon: FilePlus, shortcut: 'Mod+N' },
  'file.open': { label: 'Open', icon: FolderOpen, shortcut: 'Mod+O' },
  'file.save': { label: 'Save', icon: Save, shortcut: 'Mod+S' },
  'file.print': { label: 'Print', icon: Printer, shortcut: 'Mod+P' },
  'edit.undo': { label: 'Undo', icon: Undo2, shortcut: 'Mod+Z' },
  'edit.redo': { label: 'Redo', icon: Redo2, shortcut: 'Mod+Y' },
  'review.spelling': { label: 'Spelling & Grammar', icon: SpellCheck2 },
  'edit.find': { label: 'Find', icon: Search },
  'insert.table': { label: 'Insert Table', icon: Table },
  'view.readMode': { label: 'Read Mode', icon: Eye }
}

export function runQat(id: string): void {
  if (id.startsWith('file.')) fileCommand(id)
  else { const { command, arg } = parseBinding(id); run(command, arg); if (!useUi.getState().dialog) focusEditor() }
}

function customizeMenu(): MenuItem[] {
  const qat = useSettings.getState().qat
  const toggle = (id: string) => useSettings.getState().update({ qat: qat.includes(id) ? qat.filter(x => x !== id) : [...qat, id] })
  return [{ label: 'Customize Quick Access Toolbar', heading: true }, ...Object.entries(QAT_ITEMS).map(([id, it]) => ({ label: it.label, checked: qat.includes(id), action: () => toggle(id) })),
    { separator: true }, { label: 'More Commands…', command: 'app.customizeToolbar' }, { label: 'Reset to Default', action: () => useSettings.getState().update({ qat: DEFAULT_QAT }) },
    { label: useUi.getState().ribbonCollapsed ? 'Show the Ribbon' : 'Collapse the Ribbon', command: 'view.toggleRibbon' }]
}

/** One Quick Access Toolbar button; subscribes to its command's availability only. */
function QatButton({ id }: { id: string }): JSX.Element {
  const { command, arg } = parseBinding(id)
  const it = QAT_ITEMS[id] ?? { label: plainLabel(commandTitle(command)), icon: commandIcon(command) }
  const enabled = useCommandEnabled(command.startsWith('file.') ? undefined : command, arg)
  const label = id === 'edit.undo' ? (enabled ? 'Undo' : "Can't Undo") : id === 'edit.redo' ? (enabled ? 'Redo' : "Can't Redo") : it.label
  return <button type="button" className="icon-btn" aria-label={label} data-command={command} data-arg={arg === undefined ? undefined : JSON.stringify(arg)} title={getCommand(command) ? tip(label, command) : it.shortcut ? `${label} (${shortcutLabel(it.shortcut)})` : label} disabled={!enabled}
    onMouseDown={e => e.preventDefault()} onClick={() => runQat(id)}><it.icon size={15} strokeWidth={1.75} /></button>
}

export function TitleBar(): JSX.Element {
  const title = useDoc(s => documentTitle(s))
  const dirty = useDoc(s => s.dirty)
  const qat = useSettings(s => s.qat)
  const showClaude = useUi(s => s.showClaude)
  const more = useRef<HTMLButtonElement>(null)
  return <header className={`titlebar ${isMac() ? 'mac' : ''}`}>
    <div className="qat" role="toolbar" aria-label="Quick Access Toolbar">
      {qat.filter(id => QAT_ITEMS[id] || getCommand(parseBinding(id).command)).map(id => <QatButton key={id} id={id} />)}
      <button ref={more} type="button" className="icon-btn qat-more" aria-label="Customize Quick Access Toolbar" title="Customize Quick Access Toolbar" onMouseDown={e => e.preventDefault()} onClick={() => openMenuAt(more.current!, customizeMenu())}><ChevronDown size={12} /></button>
      <AutoSaveSwitch />
    </div>
    <div className="titlebar-name" title={title}>{title}{dirty ? ' •' : ''}<span className="titlebar-app"> — Mythra Quill</span></div>
    <SearchButton />
    <button type="button" className={`ribbon-claude-btn ${showClaude ? 'active' : ''}`} aria-pressed={showClaude} title={showClaude ? 'Hide Claude (your chat stays open)' : 'Ask Claude'} onClick={() => run('view.toggleClaude')}><ClaudeLogo size={15} /><span>Claude</span></button>
  </header>
}
