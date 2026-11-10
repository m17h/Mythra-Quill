/**
 * UI command registry. The keyboard, ribbon, context menus, backstage and the native app menu all
 * dispatch through `run(id, arg)` so behaviour is identical everywhere (same pattern as Cellar).
 */
export interface CommandDef {
  id: string
  label: string
  run: (arg?: unknown) => void | boolean | Promise<void>
  /** Return false to disable (greyed in menus / ribbon). */
  enabled?: (arg?: unknown) => boolean
  /** Return true when the command's toggle state is on (ribbon pressed state, menu check). */
  checked?: () => boolean
  /** Display shortcut, e.g. "Mod+B" (rendered via shortcutLabel). */
  shortcut?: string
  /**
   * Document formatting/editing commands must not act on the document while focus is in a text field
   * outside the editor (dialog input, Claude composer). Keyboard routing checks this flag.
   */
  doc?: boolean
  /** 'text' commands act on the active header/footer/footnote editor when one is open. */
  scope?: 'text' | 'document'
}

const registry = new Map<string, CommandDef>()
const listeners = new Set<(id: string) => void>()

export function register(defs: CommandDef[]): void {
  for (const d of defs) registry.set(d.id, d)
}
export function unregisterAll(): void { registry.clear() }

export function getCommand(id: string): CommandDef | undefined { return registry.get(id) }
export function allCommands(): CommandDef[] { return [...registry.values()] }

export function isEnabled(id: string, arg?: unknown): boolean {
  const c = registry.get(id)
  if (!c) return false
  try { return c.enabled ? c.enabled(arg) : true } catch { return false }
}
export function isChecked(id: string): boolean {
  const c = registry.get(id)
  try { return Boolean(c?.checked?.()) } catch { return false }
}

/** Run a command. Returns false when unknown or disabled. */
export function run(id: string, arg?: unknown): boolean {
  const c = registry.get(id)
  if (!c) { console.warn(`Unknown command: ${id}`); return false }
  if (c.enabled && !isEnabled(id, arg)) return false
  try {
    const r = c.run(arg)
    if (r && typeof (r as Promise<void>).catch === 'function') (r as Promise<void>).catch(err => reportError(id, err))
  } catch (err) { reportError(id, err) }
  for (const l of listeners) l(id)
  return true
}

/** Observe executed commands. */
export function onCommand(l: (id: string) => void): () => void {
  listeners.add(l)
  return () => { listeners.delete(l) }
}

let errorReporter: (id: string, message: string) => void = (id, m) => console.error(id, m)
export function setErrorReporter(fn: (id: string, message: string) => void): void { errorReporter = fn }
function reportError(id: string, err: unknown): void {
  const message = err instanceof Error ? err.message : String(err)
  console.error(`Command ${id} failed`, err)
  errorReporter(id, message)
}
