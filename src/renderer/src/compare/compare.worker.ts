import { compareJob, type CompareJob, type CompareReply } from './run'
const scope = self as unknown as { onmessage: ((e: MessageEvent<CompareJob>) => void) | null; postMessage(reply: CompareReply, transfer?: Transferable[]): void }
scope.onmessage = e => {
  compareJob(e.data).then(output => scope.postMessage({ ok: true, output }, [output.bytes.buffer as ArrayBuffer]), err => scope.postMessage({ ok: false, message: err instanceof Error ? err.message : String(err) }))
}
