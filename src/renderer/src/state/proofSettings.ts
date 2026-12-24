/** AutoCorrect, proofing and Read Aloud preferences: defaults and safe loading (see settings.ts). */
import { DEFAULT_AUTOCORRECT, type AutoCorrectSettings } from '@core/proofing/autocorrect'

export interface ProofingSettings {
  spelling: boolean
  grammar: boolean
  style: boolean
  /** Grammar and style rules turned off with "Ignore this rule". */
  disabledRules: string[]
  /** Rules that are off unless chosen (see proofing/rules.ts). */
  optionalRules: string[]
  /** Skip words in capitals and words with numbers, as Word does. */
  ignoreUppercase: boolean
  /** Voice URI for Read Aloud; '' = the system's voice for the document language. */
  voice: string
  /** Read Aloud speed, 0.5 to 2. */
  rate: number
}
export interface WritingSettings { autoCorrect: AutoCorrectSettings; proofing: ProofingSettings }
export const DEFAULT_PROOFING: ProofingSettings = { spelling: true, grammar: true, style: true, disabledRules: [], optionalRules: [], ignoreUppercase: true, voice: '', rate: 1 }
export const DEFAULT_WRITING: WritingSettings = { autoCorrect: DEFAULT_AUTOCORRECT, proofing: DEFAULT_PROOFING }

const strings = (v: unknown): string[] => Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
function merge<T extends object>(defaults: T, value: unknown): T {
  const out = { ...defaults } as Record<string, unknown>, v = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
  for (const [key, d] of Object.entries(defaults)) if (key in v) {
    if (Array.isArray(d)) out[key] = strings(v[key])
    else if (typeof v[key] === typeof d) out[key] = v[key]
  }
  return out as T
}
/** Stored values over the defaults; anything damaged falls back. */
export function readWriting(stored: { autoCorrect?: unknown; proofing?: unknown }): WritingSettings {
  const entries = (stored.autoCorrect as { entries?: unknown } | undefined)?.entries
  const proofing = merge(DEFAULT_PROOFING, stored.proofing)
  return {
    autoCorrect: {
      ...merge(DEFAULT_AUTOCORRECT, stored.autoCorrect),
      entries: Array.isArray(entries) ? entries.filter(e => typeof e?.from === 'string' && e.from && typeof e?.to === 'string').map(e => ({ from: e.from, to: e.to, ...(Array.isArray(e.rich) ? { rich: e.rich } : {}) })) : []
    },
    proofing: { ...proofing, rate: Math.min(2, Math.max(0.5, proofing.rate || 1)) }
  }
}
