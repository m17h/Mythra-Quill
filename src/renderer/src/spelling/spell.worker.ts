/** Spelling Web Worker: loads the Hunspell dictionary off the UI thread and answers check/suggest requests. */
import { createSpellHandler, type SpellRequest } from './engine'

// Typed structurally: the renderer project uses the DOM lib, not the WebWorker lib.
const scope = self as unknown as { postMessage(message: unknown): void; onmessage: ((e: MessageEvent<SpellRequest>) => void) | null }
const handle = createSpellHandler(r => scope.postMessage(r), () => performance.now())
scope.onmessage = e => handle(e.data)
