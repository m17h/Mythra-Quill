/** Minimal Vite client typings used by the chrome (import.meta.glob). */
interface ImportMeta {
  glob<T = unknown>(pattern: string, options: { eager: true; import?: string }): Record<string, T>
  glob<T = unknown>(pattern: string): Record<string, () => Promise<T>>
}

/** Vite asset/worker query imports used by the spelling engine. */
declare module '*?raw' { const text: string; export default text }
declare module '*?worker&inline' { const WorkerCtor: new () => Worker; export default WorkerCtor }
declare module 'nspell' {
  interface NSpell { correct(word: string): boolean; suggest(word: string): string[]; add(word: string, model?: string): NSpell; remove(word: string): NSpell; spell(word: string): { correct: boolean; forbidden: boolean; warn: boolean } }
  function nspell(aff: string | Uint8Array, dic?: string | Uint8Array): NSpell
  export default nspell
}
declare module '*?url' { const url: string; export default url }
declare module 'virtual:lucide-data' { const data: Record<string, [node: [tag: string, attrs: Record<string, string | number>][], aliases: string[]]>; export default data }
