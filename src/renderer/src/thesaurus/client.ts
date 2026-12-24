/** Looks words up in the bundled thesaurus. The data loads in a worker on first use. */
import type { ThesaurusEntry } from './lookup'

type Reply = { id: number; entry?: ThesaurusEntry; error?: string }
let starting: Promise<Worker> | null = null
let nextId = 1
const waiting = new Map<number, (r: Reply) => void>()

async function start(): Promise<Worker> {
  const [{ default: ThesaurusWorker }, { default: url }] = await Promise.all([import('./thesaurus.worker?worker&inline'), import('./wordnet.txt.gz?url')])
  const bytes = await (await fetch(new URL(url, document.baseURI))).arrayBuffer()
  const w = new ThesaurusWorker()
  w.onmessage = (e: MessageEvent<Reply>) => { waiting.get(e.data.id)?.(e.data); waiting.delete(e.data.id) }
  w.onerror = () => { for (const f of waiting.values()) f({ id: 0, error: 'The thesaurus stopped.' }); waiting.clear(); w.terminate(); starting = null }
  w.postMessage({ bytes }, [bytes])
  return w
}
export async function lookUp(word: string): Promise<ThesaurusEntry> {
  starting ??= start().catch(e => { starting = null; throw e })
  const w = await starting, id = nextId++
  return new Promise((resolve, reject) => {
    waiting.set(id, r => r.entry ? resolve(r.entry) : reject(new Error(r.error)))
    w.postMessage({ id, word })
  })
}
/** The synonyms worth offering in a menu: the most common meanings first, no repeats. */
export function menuSynonyms(entry: ThesaurusEntry, limit = 10): string[] {
  const out = new Set<string>()
  for (const m of entry.meanings) for (const s of m.synonyms.slice(0, 5)) if (out.size < limit) out.add(s)
  for (const m of entry.meanings) for (const s of m.related.slice(0, 3)) if (out.size < 6) out.add(s)
  out.delete(entry.word)
  return [...out]
}
