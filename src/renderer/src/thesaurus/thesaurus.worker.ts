/// <reference lib="webworker" />
import { Thesaurus } from './lookup'
const scope = self as unknown as DedicatedWorkerGlobalScope
let data: Promise<Thesaurus>
scope.onmessage = async (e: MessageEvent<{ bytes: ArrayBuffer } | { id: number; word: string }>) => {
  const m = e.data
  if ('bytes' in m) { data = new Response(new Blob([m.bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text().then(t => new Thesaurus(t)); return }
  try { scope.postMessage({ id: m.id, entry: (await data).lookup(m.word) }) } catch (error) { scope.postMessage({ id: m.id, error: error instanceof Error ? error.message : String(error) }) }
}
