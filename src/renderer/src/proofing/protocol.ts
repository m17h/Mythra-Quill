import type { GrammarConfig, GrammarIssue } from './rules'
export type GrammarRequest =
  | { type: 'init'; wasm: ArrayBuffer }
  | { type: 'lint'; id: number; texts: string[]; config: GrammarConfig }
  | { type: 'describe'; id: number }
export type GrammarResponse =
  | { type: 'ready'; ms: number }
  | { type: 'error'; id?: number; message: string }
  | { type: 'linted'; id: number; issues: GrammarIssue[][] }
  | { type: 'descriptions'; id: number; descriptions: Record<string, string> }
