/** How grammar findings are grouped, and which Harper rules start switched off. DOM-free. */
import type { Dialect } from '@core/proofing/languages'

export type IssueCategory = 'spelling' | 'grammar' | 'style'
export interface GrammarSuggestion { kind: 'replace' | 'remove' | 'insertAfter'; text: string }
/** A finding from the grammar engine; offsets are into the text that was checked. */
export interface GrammarIssue { rule: string; category: IssueCategory; label: string; message: string; start: number; end: number; suggestions: GrammarSuggestion[] }

const STYLE = new Set(['Enhancement', 'Readability', 'Redundancy', 'Style', 'Regionalism', 'Formatting'])
export const categoryOf = (rule: string, kind: string): IssueCategory => rule === 'SpellCheck' ? 'spelling' : STYLE.has(kind) && rule !== 'AdjectiveDoubleDegree' ? 'style' : 'grammar'

/** Matters of taste that Word leaves off too; offered as choices in the options. */
export const OPTIONAL_RULES: { id: string; name: string; hint: string }[] = [
  { id: 'OxfordComma', name: 'Oxford comma', hint: 'Suggest a comma before the last item in a list.' },
  { id: 'NoFrenchSpaces', name: 'One space after a sentence', hint: 'Point out two spaces between sentences.' },
  { id: 'LongSentences', name: 'Long sentences', hint: 'Point out sentences over 40 words.' },
  { id: 'UseTitleCase', name: 'Title case', hint: 'Suggest capitals for headings.' },
  { id: 'SpelledNumbers', name: 'Spell out small numbers', hint: 'Suggest words for numbers below ten.' }
]
export interface GrammarConfig { dialect: Dialect; disabled: string[]; optional: string[] }
/** Rules to force off for a configuration. Hunspell does the spelling of US English; other Englishes use Harper's list. */
export function rulesOff(config: GrammarConfig): string[] {
  return [...OPTIONAL_RULES.map(r => r.id).filter(id => !config.optional.includes(id)), ...config.disabled, ...(config.dialect === 'American' ? ['SpellCheck'] : [])]
}

const NAMES: Record<string, string> = { AnA: 'A or an', ModalOf: '“Of” for “have”', AdjectiveDoubleDegree: 'Double comparatives', NounVerbConfusion: 'Confused nouns and verbs', Months: 'Names of months', Spaces: 'Extra spaces', CommaFixes: 'Commas', Dashes: 'Dashes', PronounContraction: 'Pronouns and contractions' }
/** Readable name for a rule id: "RepeatedWords" -> "Repeated words". */
export const ruleName = (rule: string): string => OPTIONAL_RULES.find(r => r.id === rule)?.name ?? NAMES[rule]
  ?? rule.replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2').replace(/ ([A-Z][a-z]+)/g, (_m, w: string) => ` ${w.toLowerCase()}`)

const normal = (s: string): string => s.toLowerCase().replace(/ae|oe/g, 'e').replace(/our/g, 'or').replace(/ogue\b/g, 'og').replace(/ence\b/g, 'ense').replace(/([iy])s(e|ed|es|er|ers|ing|ation|ations)\b/g, '$1z$2').replace(/re\b/g, 'er').replace(/res\b/g, 'ers').replace(/tred\b/g, 'tered').replace(/ll/g, 'l').replace(/mme\b/g, 'm')
/** True when two spellings differ only in the way US and UK English do ("colour" and "color"). */
export const isSpellingVariant = (a: string, b: string): boolean => a.toLowerCase() !== b.toLowerCase() && normal(a) === normal(b)
