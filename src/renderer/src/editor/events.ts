/** Tiny event bus between node views, the paginator and React components (DOM-free). */
type Fn = () => void
const relayoutListeners = new Set<Fn>()
const layoutListeners = new Set<Fn>()

/** Ask the paginator to re-measure soon (images loaded, fonts loaded, node view resized ...). */
export function requestRelayout(): void { for (const f of relayoutListeners) f() }
export function onRelayoutRequest(f: Fn): () => void { relayoutListeners.add(f); return () => relayoutListeners.delete(f) }

/** Fired after a new pagination plan was applied (rulers, overlays re-position). */
export function emitLayout(): void { for (const f of layoutListeners) f() }
export function onLayout(f: Fn): () => void { layoutListeners.add(f); return () => layoutListeners.delete(f) }
