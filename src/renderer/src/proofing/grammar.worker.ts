/// <reference lib="webworker" />
/**
 * Grammar checking off the UI thread with Harper (WebAssembly, runs entirely on this computer). The page
 * reads the .wasm file and hands over its bytes: an inline worker has no origin to load files from.
 */
import { Dialect, LocalLinter, SuggestionKind, createBinaryModuleFromUrl, type LintConfig } from 'harper.js'
import { categoryOf, rulesOff, type GrammarConfig, type GrammarIssue } from './rules'
import type { GrammarRequest, GrammarResponse } from './protocol'

const scope = self as unknown as DedicatedWorkerGlobalScope
const reply = (r: GrammarResponse): void => scope.postMessage(r)
const KINDS = { [SuggestionKind.Replace]: 'replace', [SuggestionKind.Remove]: 'remove', [SuggestionKind.InsertAfter]: 'insertAfter' } as const
let linter: LocalLinter | null = null
let defaults: LintConfig = {}
let current = ''

async function init(wasm: ArrayBuffer): Promise<void> {
  const started = performance.now()
  // Harper compiles whatever `fetch` returns for its binary; give it the bytes we were sent.
  scope.fetch = async () => new Response(wasm, { headers: { 'content-type': 'application/wasm' } })
  linter = new LocalLinter({ binary: createBinaryModuleFromUrl('https://harper.invalid/harper.wasm', 'slim'), dialect: Dialect.American })
  await linter.setup()
  defaults = await linter.getDefaultLintConfig()
  reply({ type: 'ready', ms: performance.now() - started })
}
async function configure(config: GrammarConfig): Promise<void> {
  const key = JSON.stringify(config)
  if (key === current || !linter) return
  await linter.setDialect(Dialect[config.dialect])
  await linter.setLintConfig({ ...defaults, ...Object.fromEntries(config.optional.map(id => [id, true])), ...Object.fromEntries(rulesOff(config).map(id => [id, false])) })
  current = key
}
async function lint(text: string): Promise<GrammarIssue[]> {
  const out: GrammarIssue[] = []
  for (const [rule, lints] of Object.entries(await linter!.organizedLints(text, { language: 'plaintext' }))) for (const l of lints) {
    const span = l.span(), suggestions = l.suggestions()
    out.push({
      rule, category: categoryOf(rule, l.lint_kind()), label: l.lint_kind_pretty(), message: l.message(), start: span.start, end: span.end,
      suggestions: suggestions.slice(0, 6).map(s => ({ kind: KINDS[s.kind()], text: s.get_replacement_text() }))
    })
    for (const s of suggestions) s.free()
    span.free(); l.free()
  }
  return out.sort((a, b) => a.start - b.start || a.end - b.end)
}
let queue: Promise<void> = Promise.resolve()
scope.onmessage = (e: MessageEvent<GrammarRequest>) => {
  const m = e.data
  queue = queue.then(async () => {
    if (m.type === 'init') return init(m.wasm)
    if (!linter) throw new Error('The grammar checker is not loaded.')
    if (m.type === 'describe') return reply({ type: 'descriptions', id: m.id, descriptions: await linter.getLintDescriptions() as Record<string, string> })
    await configure(m.config)
    const issues: GrammarIssue[][] = []
    for (const text of m.texts) issues.push(await lint(text))
    reply({ type: 'linted', id: m.id, issues })
  }).catch((error: unknown) => reply({ type: 'error', ...(m.type === 'init' ? {} : { id: m.id }), message: error instanceof Error ? error.message : String(error) }))
}
