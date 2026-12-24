/** Names, menus and commands of the quick actions (selection toolbar, right-click menu, ribbon, card). */
import { TONES, TRANSLATE_TO } from '@core/quick'
import { useUi, type MenuItem } from '@renderer/state/ui'
import type { CommandDef } from '@renderer/commands/registry'
import { canWrite, openQuick, quickAction, WRITE_SHORTCUT, type QuickAsk } from './session'

export function askLabel(ask: QuickAsk): string {
  switch (ask.action) {
    case 'improve': return 'Improve writing'
    case 'proofread': return 'Fix spelling and grammar'
    case 'shorten': return 'Make shorter'
    case 'lengthen': return 'Make longer'
    case 'tone': return `${TONES.find(t => t.id === ask.tone)?.label ?? 'New'} tone`
    case 'translate': return `Translate to ${ask.language ?? 'English'}`
    case 'summarise': return 'Summarize'
    case 'explain': return 'Explain'
    case 'list': return 'Turn into a list'
    case 'table': return 'Turn into a table'
    case 'draft': return 'Draft'
    default: return ask.instruction ?? 'Ask Claude'
  }
}
const recentLanguage = (): string | null => { try { return localStorage.getItem('quill.translateTo') } catch { return null } }
export function translate(language: string): void {
  const l = language.trim().slice(0, 60); if (!l) return
  try { localStorage.setItem('quill.translateTo', l) } catch { /* only a convenience */ }
  quickAction({ action: 'translate', language: l })
}
const act = (ask: QuickAsk): MenuItem => ({ label: askLabel(ask), action: () => { quickAction(ask) } })
export const toneItems = (): MenuItem[] => TONES.map(t => ({ label: t.label, action: () => { quickAction({ action: 'tone', tone: t.id }) } }))
export function languageItems(): MenuItem[] {
  const recent = recentLanguage(), own = recent && !(TRANSLATE_TO as readonly string[]).includes(recent) ? [recent] : []
  return [...own, ...TRANSLATE_TO].map((l): MenuItem => ({ label: l, action: () => translate(l) })).concat({ separator: true }, { label: 'Other Language…', action: () => useUi.getState().openDialog({ type: 'prompt', title: 'Translate', label: 'Translate to', value: recent ?? '', onOk: translate }) })
}
/** "Claude" submenu for the selection or the paragraph at the cursor. */
export function claudeItems(): MenuItem[] {
  const sep: MenuItem = { separator: true }
  return [{ label: 'Ask Claude to…', command: 'claude.write' }, sep,
    act({ action: 'improve' }), act({ action: 'proofread' }), act({ action: 'shorten' }), act({ action: 'lengthen' }),
    { label: 'Change Tone', submenu: toneItems() }, { label: 'Translate to', submenu: languageItems() }, sep,
    act({ action: 'summarise' }), act({ action: 'explain' }), act({ action: 'list' }), act({ action: 'table' })]
}
export function quickCommands(): CommandDef[] {
  const enabled = canWrite
  return [
    { id: 'claude.write', label: 'Write with Claude…', shortcut: WRITE_SHORTCUT, enabled, run: () => { openQuick() } },
    { id: 'claude.improve', label: 'Improve Writing', enabled, run: () => { quickAction({ action: 'improve' }) } },
    { id: 'claude.proofread', label: 'Fix Spelling and Grammar', enabled, run: () => { quickAction({ action: 'proofread' }) } },
    { id: 'claude.shorten', label: 'Make Shorter', enabled, run: () => { quickAction({ action: 'shorten' }) } },
    { id: 'claude.lengthen', label: 'Make Longer', enabled, run: () => { quickAction({ action: 'lengthen' }) } },
    { id: 'claude.summarise', label: 'Summarize Selection', enabled, run: () => { quickAction({ action: 'summarise' }) } }
  ]
}
